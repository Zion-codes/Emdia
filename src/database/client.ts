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

const HEX_KEY_REGEX = /^[0-9a-f]{64}$/i;
const SQLITE_SIDECAR_SUFFIXES = ["", "-wal", "-shm", "-journal"] as const;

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
  for (const suffix of [...SQLITE_SIDECAR_SUFFIXES.slice(1), ""]) {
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
  const prefix = `${DATABASE_NAME}.plain-bak-`;
  return {
    backup: newestPlaintextBackup(DATABASE_NAME, names),
    hasArtifacts: names.some(
      (name) =>
        name.startsWith(prefix) &&
        /^\d+(?:-wal|-shm|-journal)?$/.test(name.slice(prefix.length))
    ),
  };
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
  paths: DatabasePaths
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
    const dbFileExists =
      paths !== null && new File(paths.dirUri, DATABASE_NAME).exists;

    const hasBackupArtifacts =
      paths !== null && findBackupArtifacts(paths.dirUri).hasArtifacts;
    if (hasBackupArtifacts && (validStoredKey === null || !dbFileExists)) {
      throw new Error("Há um backup de migração aguardando recuperação.");
    }

    if (validStoredKey !== null) {
      activeKeyHex = validStoredKey;
      try {
        db = await openEncryptedConnection(activeKeyHex);
      } catch (error) {
        if (paths === null || !dbFileExists) {
          throw error;
        }
        if (hasBackupArtifacts) throw error;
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
