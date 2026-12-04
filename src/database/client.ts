import * as Crypto from "expo-crypto";
import { Directory, File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import { getStored, setStored } from "../shared/storage";
import { runMigrations } from "./migrations";
import { newestPlaintextBackup } from "./migrationRecovery";
import { seedDatabase } from "./seed";

export const DATABASE_NAME = "emdia.db";
export const DB_KEY_STORAGE_KEY = "emdia_sqlite_key_v1";
export const DB_ENCRYPTION_STATE_KEY = "emdia_sqlite_encrypted_v1";

const DB_RECOVERY_MARKER = "emdia_sqlite_recovery_v1";
const DB_RECOVERY_PREPARE = "emdia_sqlite_recovery_prepare_v1";

const HEX_KEY_REGEX = /^[0-9a-f]{64}$/i;
const SQLITE_SIDECAR_SUFFIXES = ["", "-wal", "-shm", "-journal"] as const;
// Auxiliares antes do principal: uma interrupção nunca deixa o arquivo
// principal sem seus auxiliares no destino.
const SIDECARS_FIRST_SUFFIXES = [...SQLITE_SIDECAR_SUFFIXES.slice(1), ""];
const PLAINTEXT_BACKUP_PREFIX = `${DATABASE_NAME}.plain-bak-`;
const PLAINTEXT_BACKUP_SUFFIX_REGEX = /^\d+(?:-wal|-shm|-journal)?$/;

// O app opera 100% local e em primeiro plano (sem tarefas/serviços em background),
// portanto a chave só precisa estar acessível com o aparelho desbloqueado e nunca
// deve ser incluída em backups do iCloud ou transferências de aparelho.
const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

interface DatabasePaths {
  dirUri: string;
  nativeDir: string;
}

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
let unreadableDatabaseNoticePending = false;

export function consumeUnreadableDatabaseNotice(): boolean {
  const pending = unreadableDatabaseNoticePending;
  unreadableDatabaseNoticePending = false;
  return pending;
}

export function formatPragmaKeySql(keyHex: string): string {
  if (!HEX_KEY_REGEX.test(keyHex)) {
    throw new Error("Chave de criptografia do banco inválida.");
  }
  return `PRAGMA key = "x'${keyHex}'";`;
}

async function ignoreFailure(operation: Promise<unknown>): Promise<void> {
  try {
    await operation;
  } catch {
    // Limpeza best-effort: a falha original é a que importa.
  }
}

function generateHexKey(): string {
  const bytes = Crypto.getRandomBytes(32);
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function getDatabasePaths(): DatabasePaths | null {
  const rawDir = SQLite.defaultDatabaseDirectory;
  if (!rawDir) {
    return null;
  }
  const cleanNativeDir = rawDir.startsWith("file://")
    ? rawDir.slice("file://".length).replace(/\/+$/, "")
    : rawDir.replace(/\/+$/, "");
  const dirUri = rawDir.startsWith("file://")
    ? rawDir.replace(/\/+$/, "")
    : `file://${cleanNativeDir}`;
  return { dirUri, nativeDir: cleanNativeDir };
}

function deleteDatabaseFiles(dirUri: string, baseName: string): void {
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    const file = new File(dirUri, `${baseName}${suffix}`);
    if (file.exists) {
      file.delete();
    }
  }
}

function moveDatabaseFiles(
  dirUri: string,
  fromBaseName: string,
  toBaseName: string
): void {
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    const source = new File(dirUri, `${fromBaseName}${suffix}`);
    if (source.exists) {
      source.moveSync(new File(dirUri, `${toBaseName}${suffix}`), {
        overwrite: true,
      });
    }
  }
}

function copyDatabaseFiles(
  dirUri: string,
  fromBaseName: string,
  toBaseName: string,
  overwrite: boolean
): void {
  for (const suffix of SIDECARS_FIRST_SUFFIXES) {
    const source = new File(dirUri, `${fromBaseName}${suffix}`);
    if (source.exists) {
      source.copySync(new File(dirUri, `${toBaseName}${suffix}`), {
        overwrite,
      });
    }
  }
}

function findBackupArtifacts(dirUri: string): {
  backup: string | null;
  hasArtifacts: boolean;
} {
  const directory = new Directory(dirUri);
  if (!directory.exists) return { backup: null, hasArtifacts: false };
  const names = directory.list().map((entry) => entry.name);
  return {
    backup: newestPlaintextBackup(DATABASE_NAME, names),
    hasArtifacts: names.some(isPlaintextBackupArtifact),
  };
}

function isPlaintextBackupArtifact(name: string): boolean {
  return (
    name.startsWith(PLAINTEXT_BACKUP_PREFIX) &&
    PLAINTEXT_BACKUP_SUFFIX_REGEX.test(
      name.slice(PLAINTEXT_BACKUP_PREFIX.length)
    )
  );
}

/**
 * Remove as cópias em texto puro depois que o banco cifrado foi verificado e
 * a chave persistida. Best-effort: uma falha aqui não invalida o banco já
 * aberto; os artefatos restantes não impedem as próximas aberturas.
 */
function deletePlaintextBackups(dirUri: string): void {
  try {
    for (const entry of new Directory(dirUri).list()) {
      if (entry instanceof File && isPlaintextBackupArtifact(entry.name)) {
        entry.delete();
      }
    }
  } catch {
    // Mantém o banco aberto; a limpeza é repetida na próxima abertura.
  }
}

function hasEncryptedTemporaryFiles(paths: DatabasePaths): boolean {
  return SQLITE_SIDECAR_SUFFIXES.some(
    (suffix) =>
      new File(paths.dirUri, `${DATABASE_NAME}.enc-tmp${suffix}`).exists
  );
}

/** Indica se o arquivo principal é um banco em texto puro com dados. */
async function isPopulatedPlaintextDatabase(): Promise<boolean> {
  const probe = await SQLite.openDatabaseAsync(DATABASE_NAME);
  try {
    const row = await probe.getFirstAsync<{ count: number }>(
      "SELECT count(*) AS count FROM sqlite_master;"
    );
    return (row?.count ?? 0) > 0;
  } catch {
    return false;
  } finally {
    await ignoreFailure(probe.closeAsync());
  }
}

/**
 * Preserva o banco principal de uma troca interrompida (cifrado com uma
 * chave que não chegou a ser gravada) para que o backup completo possa ser
 * restaurado. O nome deriva do backup, então uma nova tentativa é idempotente.
 */
function preserveInterruptedMain(dirUri: string, backup: string): void {
  const timestamp = backup.slice(PLAINTEXT_BACKUP_PREFIX.length);
  const target = `${DATABASE_NAME}.preserved-main-${timestamp}`;
  for (const suffix of SIDECARS_FIRST_SUFFIXES) {
    const source = new File(dirUri, `${DATABASE_NAME}${suffix}`);
    if (source.exists) {
      source.moveSync(new File(dirUri, `${target}${suffix}`), {
        overwrite: true,
      });
    }
  }
}

function quarantineUnreadableDatabase(dirUri: string): void {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  moveDatabaseFiles(
    dirUri,
    DATABASE_NAME,
    `${DATABASE_NAME}.unreadable-${timestamp}`
  );
  unreadableDatabaseNoticePending = true;
}

async function openEncryptedConnection(
  keyHex: string
): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  try {
    await db.execAsync(formatPragmaKeySql(keyHex));
    await db.getFirstAsync<{ count: number }>(
      "SELECT count(*) AS count FROM sqlite_master;"
    );
    return db;
  } catch (error) {
    await ignoreFailure(db.closeAsync());
    throw error;
  }
}

function attachKeyedExclusiveTransactions(
  db: SQLite.SQLiteDatabase,
  keyHex: string
): void {
  const original = db.withExclusiveTransactionAsync.bind(db);
  let queue: Promise<void> = Promise.resolve();

  db.withExclusiveTransactionAsync = async (
    task: (txn: SQLite.SQLiteDatabase) => Promise<void>
  ): Promise<void> => {
    if (typeof db.databasePath !== "string" || db.databasePath === ":memory:") {
      return original(task);
    }

    const run = async (): Promise<void> => {
      const txnDb = await SQLite.openDatabaseAsync(DATABASE_NAME, {
        useNewConnection: true,
      });
      try {
        await txnDb.execAsync(formatPragmaKeySql(keyHex));
        await txnDb.execAsync(
          "PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;"
        );
        await txnDb.execAsync("BEGIN IMMEDIATE;");
        try {
          await task(txnDb);
          await txnDb.execAsync("COMMIT;");
        } catch (error) {
          await ignoreFailure(txnDb.execAsync("ROLLBACK;"));
          throw error;
        }
      } finally {
        await ignoreFailure(txnDb.closeAsync());
      }
    };

    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
}

async function createFreshEncryptedDatabase(
  paths: DatabasePaths | null
): Promise<{ db: SQLite.SQLiteDatabase; keyHex: string }> {
  const newKey = generateHexKey();
  await SecureStore.setItemAsync(
    DB_KEY_STORAGE_KEY,
    newKey,
    SECURE_STORE_OPTIONS
  );
  await setStored(DB_ENCRYPTION_STATE_KEY, "done");
  try {
    const db = await openEncryptedConnection(newKey);
    return { db, keyHex: newKey };
  } catch (error) {
    if (paths !== null && !new File(paths.dirUri, DATABASE_NAME).exists) {
      await ignoreFailure(
        SecureStore.deleteItemAsync(DB_KEY_STORAGE_KEY, SECURE_STORE_OPTIONS)
      );
    }
    throw error;
  }
}

async function migrateOrQuarantineExistingDatabase(
  paths: DatabasePaths,
  protectUnreadable = false
): Promise<{ db: SQLite.SQLiteDatabase; keyHex: string }> {
  let plainDb: SQLite.SQLiteDatabase | null =
    await SQLite.openDatabaseAsync(DATABASE_NAME);
  let isReadablePlaintext = false;

  try {
    await plainDb.getFirstAsync<{ count: number }>(
      "SELECT count(*) AS count FROM sqlite_master;"
    );
    isReadablePlaintext = true;
  } catch {
    isReadablePlaintext = false;
  }

  if (!isReadablePlaintext) {
    await ignoreFailure(plainDb.closeAsync());
    if (protectUnreadable) {
      throw new Error("O backup de migração não pôde ser aberto.");
    }
    quarantineUnreadableDatabase(paths.dirUri);
    return createFreshEncryptedDatabase(paths);
  }

  const newKey = generateHexKey();
  const tempEncName = `${DATABASE_NAME}.enc-tmp`;
  const backupName = `${DATABASE_NAME}.plain-bak-${Date.now()}`;
  deleteDatabaseFiles(paths.dirUri, tempEncName);

  try {
    await plainDb.execAsync("PRAGMA wal_checkpoint(TRUNCATE);");
    const versionRow = await plainDb.getFirstAsync<{ user_version: number }>(
      "PRAGMA user_version;"
    );
    const userVersion = versionRow?.user_version ?? 0;
    const tempNativePath = `${paths.nativeDir}/${tempEncName}`;

    await plainDb.runAsync(
      "ATTACH DATABASE ? AS enc KEY ?;",
      tempNativePath,
      `x'${newKey}'`
    );
    await plainDb.execAsync("SELECT sqlcipher_export('enc');");
    if (Number.isInteger(userVersion) && userVersion > 0) {
      await plainDb.execAsync(`PRAGMA enc.user_version = ${userVersion};`);
    }
    await plainDb.execAsync("DETACH DATABASE enc;");
    await plainDb.closeAsync();
    plainDb = null;

    copyDatabaseFiles(paths.dirUri, DATABASE_NAME, backupName, false);
    let encryptedDb: SQLite.SQLiteDatabase | null = null;

    try {
      deleteDatabaseFiles(paths.dirUri, DATABASE_NAME);
      moveDatabaseFiles(paths.dirUri, tempEncName, DATABASE_NAME);
      encryptedDb = await openEncryptedConnection(newKey);
      const integrity = await encryptedDb.getAllAsync<{
        integrity_check: string;
      }>("PRAGMA integrity_check;");
      if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
        throw new Error(
          "Falha na verificação de integridade do banco cifrado."
        );
      }
      await SecureStore.setItemAsync(
        DB_KEY_STORAGE_KEY,
        newKey,
        SECURE_STORE_OPTIONS
      );
      await setStored(DB_ENCRYPTION_STATE_KEY, "done");
    } catch (swapError) {
      if (encryptedDb !== null) {
        await ignoreFailure(encryptedDb.closeAsync());
      }
      deleteDatabaseFiles(paths.dirUri, DATABASE_NAME);
      copyDatabaseFiles(paths.dirUri, backupName, DATABASE_NAME, true);
      throw swapError;
    }

    deleteDatabaseFiles(paths.dirUri, backupName);
    return { db: encryptedDb, keyHex: newKey };
  } catch (error) {
    if (plainDb !== null) {
      await ignoreFailure(plainDb.closeAsync());
    }
    deleteDatabaseFiles(paths.dirUri, tempEncName);
    throw error;
  }
}

/**
 * Retoma a restauração quando o banco principal e seus auxiliares estão
 * ausentes. O marcador fica no SecureStore até a migração terminar, para
 * que uma interrupção durante qualquer cópia seja repetida na próxima abertura.
 */
async function recoverMissingDatabase(
  paths: DatabasePaths,
  backup: string | null,
  storedKey: string | null
): Promise<{ db: SQLite.SQLiteDatabase; keyHex: string } | null> {
  let marker = await SecureStore.getItemAsync(
    DB_RECOVERY_MARKER,
    SECURE_STORE_OPTIONS
  );
  let preparing = await SecureStore.getItemAsync(
    DB_RECOVERY_PREPARE,
    SECURE_STORE_OPTIONS
  );
  if (marker === null) {
    const hasMain = new File(paths.dirUri, DATABASE_NAME).exists;
    const sidecars = SQLITE_SIDECAR_SUFFIXES.slice(1).filter(
      (suffix) => new File(paths.dirUri, `${DATABASE_NAME}${suffix}`).exists
    );
    const hasTemporaryFile = hasEncryptedTemporaryFiles(paths);
    let recordedSidecars: readonly string[] = [];
    if (preparing !== null) {
      if (hasMain)
        throw new Error("Banco alterado durante a preparação da recuperação.");
      if (preparing.startsWith("aux|")) {
        const parts = preparing.split("|");
        backup = parts[3] ?? null;
        recordedSidecars = parts[1].split(",");
        if (
          parts.length !== 4 ||
          (parts[2] !== "1" && parts[2] !== "0") ||
          (parts[2] === "1") !== hasTemporaryFile ||
          recordedSidecars.length !== sidecars.length ||
          recordedSidecars.some((suffix, index) => suffix !== sidecars[index])
        ) {
          throw new Error("Arquivos auxiliares de recuperação indisponíveis.");
        }
      } else {
        if (sidecars.length > 0)
          throw new Error(
            "Banco alterado durante a preparação da recuperação."
          );
        backup = preparing;
      }
    }
    if (backup === null || hasMain) return null;
    if (
      newestPlaintextBackup(DATABASE_NAME, [backup]) !== backup ||
      !new File(paths.dirUri, backup).exists
    ) {
      throw new Error("Backup de recuperação indisponível.");
    }
    if (
      preparing !== null &&
      !preparing.startsWith("aux|") &&
      !hasTemporaryFile
    ) {
      throw new Error("Arquivo temporário de recuperação indisponível.");
    }
    const timestamp = backup.slice(PLAINTEXT_BACKUP_PREFIX.length);
    const archive = `${DATABASE_NAME}.preserved-enc-${timestamp}`;
    if (preparing === null) {
      if (
        sidecars.some(
          (suffix) => new File(paths.dirUri, `${backup}${suffix}`).exists
        )
      ) {
        throw new Error("Arquivos auxiliares conflitantes no backup.");
      }
      if (
        hasTemporaryFile &&
        SQLITE_SIDECAR_SUFFIXES.some(
          (suffix) => new File(paths.dirUri, `${archive}${suffix}`).exists
        )
      ) {
        throw new Error("Arquivo temporário preservado já existe.");
      }
    }
    if (storedKey !== null) {
      const previousKeyName = `emdia_sqlite_previous_key_${timestamp}`;
      const previousKey = await SecureStore.getItemAsync(
        previousKeyName,
        SECURE_STORE_OPTIONS
      );
      if (previousKey !== null && previousKey !== storedKey) {
        throw new Error("Já existe uma chave de recuperação diferente.");
      }
      if (previousKey === null) {
        await SecureStore.setItemAsync(
          previousKeyName,
          storedKey,
          SECURE_STORE_OPTIONS
        );
      }
    }
    if (preparing === null && (hasTemporaryFile || sidecars.length > 0)) {
      preparing =
        sidecars.length > 0
          ? `aux|${sidecars.join(",")}|${hasTemporaryFile ? "1" : "0"}|${backup}`
          : backup;
      await SecureStore.setItemAsync(
        DB_RECOVERY_PREPARE,
        preparing,
        SECURE_STORE_OPTIONS
      );
      recordedSidecars = sidecars;
    }
    for (const suffix of recordedSidecars) {
      new File(paths.dirUri, `${DATABASE_NAME}${suffix}`).copySync(
        new File(paths.dirUri, `${backup}${suffix}`),
        { overwrite: true }
      );
    }
    if (hasTemporaryFile) {
      copyDatabaseFiles(
        paths.dirUri,
        `${DATABASE_NAME}.enc-tmp`,
        archive,
        true
      );
    }
    marker = backup;
    await SecureStore.setItemAsync(
      DB_RECOVERY_MARKER,
      marker,
      SECURE_STORE_OPTIONS
    );
  }

  if (
    newestPlaintextBackup(DATABASE_NAME, [marker]) !== marker ||
    !new File(paths.dirUri, marker).exists
  ) {
    throw new Error("Backup de recuperação indisponível.");
  }
  if (preparing !== null) {
    await SecureStore.deleteItemAsync(
      DB_RECOVERY_PREPARE,
      SECURE_STORE_OPTIONS
    );
  }
  deleteDatabaseFiles(paths.dirUri, DATABASE_NAME);
  copyDatabaseFiles(paths.dirUri, marker, DATABASE_NAME, true);
  const recovered = await migrateOrQuarantineExistingDatabase(paths, true);
  try {
    await SecureStore.deleteItemAsync(DB_RECOVERY_MARKER, SECURE_STORE_OPTIONS);
  } catch (error) {
    await ignoreFailure(recovered.db.closeAsync());
    throw error;
  }
  return recovered;
}

async function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  let db: SQLite.SQLiteDatabase | null = null;
  let activeKeyHex = "";

  try {
    const storedKey = await SecureStore.getItemAsync(
      DB_KEY_STORAGE_KEY,
      SECURE_STORE_OPTIONS
    );
    const validStoredKey =
      storedKey !== null && HEX_KEY_REGEX.test(storedKey) ? storedKey : null;
    const paths = getDatabasePaths();
    if (
      paths === null &&
      ((await SecureStore.getItemAsync(
        DB_RECOVERY_MARKER,
        SECURE_STORE_OPTIONS
      )) !== null ||
        (await SecureStore.getItemAsync(
          DB_RECOVERY_PREPARE,
          SECURE_STORE_OPTIONS
        )) !== null)
    ) {
      throw new Error("Diretório do banco indisponível durante a recuperação.");
    }
    let dbFileExists =
      paths !== null && new File(paths.dirUri, DATABASE_NAME).exists;

    const artifacts = paths !== null ? findBackupArtifacts(paths.dirUri) : null;
    let resumeMigration = false;
    if (
      paths !== null &&
      dbFileExists &&
      validStoredKey === null &&
      (artifacts?.hasArtifacts === true || hasEncryptedTemporaryFiles(paths)) &&
      (await getStored(DB_ENCRYPTION_STATE_KEY)) !== "done" &&
      (await SecureStore.getItemAsync(
        DB_RECOVERY_MARKER,
        SECURE_STORE_OPTIONS
      )) === null &&
      (await SecureStore.getItemAsync(
        DB_RECOVERY_PREPARE,
        SECURE_STORE_OPTIONS
      )) === null
    ) {
      // Troca interrompida: o principal ainda é o original em texto puro
      // (refaz a migração) ou já é o cifrado sem chave gravada (restaura o
      // backup, que foi copiado por completo antes de o original sair).
      if (await isPopulatedPlaintextDatabase()) {
        resumeMigration = true;
      } else if (artifacts?.backup != null) {
        preserveInterruptedMain(paths.dirUri, artifacts.backup);
        dbFileExists = false;
      }
    }
    const recovered =
      paths !== null
        ? await recoverMissingDatabase(
            paths,
            artifacts?.backup ?? null,
            validStoredKey
          )
        : null;
    const hasBackupArtifacts = artifacts?.hasArtifacts ?? false;
    const hasTemporaryFiles =
      paths !== null && hasEncryptedTemporaryFiles(paths);
    const hasOrphanSidecars =
      paths !== null &&
      !dbFileExists &&
      SQLITE_SIDECAR_SUFFIXES.slice(1).some(
        (suffix) => new File(paths.dirUri, `${DATABASE_NAME}${suffix}`).exists
      );
    if (recovered !== null && paths !== null) {
      db = recovered.db;
      activeKeyHex = recovered.keyHex;
      deletePlaintextBackups(paths.dirUri);
    } else if (resumeMigration && paths !== null) {
      const migrated = await migrateOrQuarantineExistingDatabase(paths);
      db = migrated.db;
      activeKeyHex = migrated.keyHex;
      deletePlaintextBackups(paths.dirUri);
    } else if (
      ((hasBackupArtifacts || hasTemporaryFiles) &&
        (validStoredKey === null || !dbFileExists)) ||
      hasOrphanSidecars
    ) {
      throw new Error("Há um backup de migração aguardando recuperação.");
    } else if (validStoredKey !== null) {
      activeKeyHex = validStoredKey;
      try {
        db = await openEncryptedConnection(activeKeyHex);
        // O banco abriu com a chave gravada: as cópias em texto puro que
        // restaram de uma limpeza anterior não são mais necessárias.
        if (paths !== null && hasBackupArtifacts) {
          deletePlaintextBackups(paths.dirUri);
        }
      } catch (error) {
        if (paths === null || !dbFileExists) {
          throw error;
        }
        if (hasBackupArtifacts || hasTemporaryFiles) throw error;
        quarantineUnreadableDatabase(paths.dirUri);
        await setStored(DB_ENCRYPTION_STATE_KEY, "done");
        db = await openEncryptedConnection(activeKeyHex);
      }
    } else if (paths !== null && dbFileExists) {
      const migrationState = await getStored(DB_ENCRYPTION_STATE_KEY);
      if (migrationState === "done") {
        quarantineUnreadableDatabase(paths.dirUri);
        const created = await createFreshEncryptedDatabase(paths);
        db = created.db;
        activeKeyHex = created.keyHex;
      } else {
        const migrated = await migrateOrQuarantineExistingDatabase(paths);
        db = migrated.db;
        activeKeyHex = migrated.keyHex;
      }
    } else {
      const created = await createFreshEncryptedDatabase(paths);
      db = created.db;
      activeKeyHex = created.keyHex;
    }

    await db.execAsync(
      "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;"
    );
    attachKeyedExclusiveTransactions(db, activeKeyHex);
    await runMigrations(db);
    await seedDatabase(db);
    return db;
  } catch (error) {
    if (db !== null) {
      await ignoreFailure(db.closeAsync());
    }
    databasePromise = null;
    throw error;
  }
}

export function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = initializeDatabase();
  }

  return databasePromise;
}

export async function closeDatabase(): Promise<void> {
  if (!databasePromise) {
    return;
  }

  const current = databasePromise;
  databasePromise = null;
  const db = await current;
  await db.closeAsync();
}
