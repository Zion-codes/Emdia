import * as Crypto from "expo-crypto";
import { Directory, File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import { getStored, setStored } from "../shared/storage";
import { DatabaseRecoveryError } from "./errors";
import { runMigrations } from "./migrations";
import { newestPlaintextBackup } from "./migrationRecovery";
import { seedDatabase } from "./seed";

export const DATABASE_NAME = "emdia.db";
export const DB_KEY_STORAGE_KEY = "emdia_sqlite_key_v1";
export const DB_ENCRYPTION_STATE_KEY = "emdia_sqlite_encrypted_v1";

const DB_RECOVERY_MARKER = "emdia_sqlite_recovery_v1";
const DB_RECOVERY_PREPARE = "emdia_sqlite_recovery_prepare_v1";
const DB_PREVIOUS_KEY_PREFIX = "emdia_sqlite_previous_key_";

const HEX_KEY_REGEX = /^[0-9a-f]{64}$/i;
const SQLITE_SIDECAR_SUFFIXES = ["", "-wal", "-shm", "-journal"] as const;
const SQLITE_AUXILIARY_SUFFIXES = ["-wal", "-shm", "-journal"] as const;
const SIDECARS_FIRST_SUFFIXES = [...SQLITE_AUXILIARY_SUFFIXES, ""];
const ENCRYPTED_TEMPORARY_NAME = `${DATABASE_NAME}.enc-tmp`;
const PLAINTEXT_BACKUP_PREFIX = `${DATABASE_NAME}.plain-bak-`;
const PLAINTEXT_BACKUP_SUFFIX_REGEX = /^\d+(?:-wal|-shm|-journal)?$/;
const UNREADABLE_DATABASE_ERROR_REGEX = /file is not a database|malformed/i;
const UNREADABLE_PREFIX = `${DATABASE_NAME}.unreadable-`;
const PRESERVED_MAIN_PREFIX = `${DATABASE_NAME}.preserved-main-`;
const PRESERVED_ENCRYPTED_PREFIX = `${DATABASE_NAME}.preserved-enc-`;
const KEYED_ARTIFACT_PREFIXES = [
  PLAINTEXT_BACKUP_PREFIX,
  PRESERVED_MAIN_PREFIX,
  PRESERVED_ENCRYPTED_PREFIX,
] as const;
const EPOCH_TIMESTAMP_REGEX = /^(\d+)(?:-wal|-shm|-journal)?$/;
const UNREADABLE_TIMESTAMP_REGEX =
  /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:-wal|-shm|-journal)?$/;
const ARTIFACT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type AuxiliarySuffix = (typeof SQLITE_AUXILIARY_SUFFIXES)[number];

interface DatabasePaths {
  dirUri: string;
  nativeDir: string;
}

interface DatabaseHandle {
  db: SQLite.SQLiteDatabase;
  keyHex: string;
}

interface BackupArtifacts {
  backup: string | null;
  hasArtifacts: boolean;
}

interface InterruptedFiles {
  hasMain: boolean;
  sidecars: AuxiliarySuffix[];
  hasTemporary: boolean;
}

interface RecoveryPreparation {
  backup: string;
  sidecars: AuxiliarySuffix[];
  hasTemporary: boolean;
}

interface PreparedRecovery {
  preparation: RecoveryPreparation;
  recorded: boolean;
}

interface DirectoryLeftovers {
  dbFileExists: boolean;
  hasPendingArtifacts: boolean;
}

type PlaintextOpenResult =
  | { kind: "readable"; db: SQLite.SQLiteDatabase }
  | { kind: "unreadable"; error: unknown };

type InterruptedSwap =
  | { kind: "none" }
  | { kind: "plaintext-main" }
  | { kind: "unkeyed-main"; backup: string }
  | { kind: "unkeyed-main-without-backup" };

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
    return;
  }
}

function ignoreSyncFailure(operation: () => void): void {
  try {
    operation();
  } catch {
    return;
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
  for (const suffix of SIDECARS_FIRST_SUFFIXES) {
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

function createPlaintextBackup(dirUri: string, backupName: string): void {
  const created: File[] = [];
  try {
    for (const suffix of SIDECARS_FIRST_SUFFIXES) {
      const source = new File(dirUri, `${DATABASE_NAME}${suffix}`);
      if (!source.exists) continue;
      const target = new File(dirUri, `${backupName}${suffix}`);
      if (!target.exists) created.push(target);
      source.copySync(target, { overwrite: false });
    }
  } catch (error) {
    for (const file of created) {
      ignoreSyncFailure(() => file.delete());
    }
    throw error;
  }
}

function databaseFileExists(paths: DatabasePaths, name: string): boolean {
  return new File(paths.dirUri, name).exists;
}

function listDirectoryNames(dirUri: string): string[] {
  const directory = new Directory(dirUri);
  if (!directory.exists) return [];
  return directory.list().map((entry) => entry.name);
}

function findBackupArtifacts(dirUri: string): BackupArtifacts {
  const names = listDirectoryNames(dirUri);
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

function isPlaintextBackupName(name: string): boolean {
  return newestPlaintextBackup(DATABASE_NAME, [name]) === name;
}

function backupTimestamp(backup: string): string {
  return backup.slice(PLAINTEXT_BACKUP_PREFIX.length);
}

function archivedTemporaryName(backup: string): string {
  return `${PRESERVED_ENCRYPTED_PREFIX}${backupTimestamp(backup)}`;
}

function previousKeyName(timestamp: string): string {
  return `${DB_PREVIOUS_KEY_PREFIX}${timestamp}`;
}

function parseEpochTimestamp(suffix: string): number | null {
  const match = EPOCH_TIMESTAMP_REGEX.exec(suffix);
  if (match === null) return null;
  const time = Number(match[1]);
  return Number.isSafeInteger(time) ? time : null;
}

function parseUnreadableTimestamp(suffix: string): number | null {
  const match = UNREADABLE_TIMESTAMP_REGEX.exec(suffix);
  if (match === null) return null;
  const iso = `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`;
  const time = Date.parse(iso);
  if (Number.isNaN(time) || new Date(time).toISOString() !== iso) return null;
  return time;
}

function expirableArtifactTimestamp(name: string): number | null {
  if (name.startsWith(UNREADABLE_PREFIX)) {
    return parseUnreadableTimestamp(name.slice(UNREADABLE_PREFIX.length));
  }
  if (name.startsWith(PRESERVED_MAIN_PREFIX)) {
    return parseEpochTimestamp(name.slice(PRESERVED_MAIN_PREFIX.length));
  }
  return null;
}

function isExpiredArtifact(name: string, now: number): boolean {
  const timestamp = expirableArtifactTimestamp(name);
  return timestamp !== null && now - timestamp > ARTIFACT_RETENTION_MS;
}

function keyedArtifactTimestamp(name: string): string | null {
  const prefix = KEYED_ARTIFACT_PREFIXES.find((candidate) =>
    name.startsWith(candidate)
  );
  if (prefix === undefined) return null;
  return EPOCH_TIMESTAMP_REGEX.exec(name.slice(prefix.length))?.[1] ?? null;
}

function isEncryptedTemporaryArtifact(name: string): boolean {
  return SQLITE_SIDECAR_SUFFIXES.some(
    (suffix) => name === `${ENCRYPTED_TEMPORARY_NAME}${suffix}`
  );
}

function isMigrationLeftover(name: string): boolean {
  return isPlaintextBackupArtifact(name) || isEncryptedTemporaryArtifact(name);
}

function deleteLeftoverFiles(
  dirUri: string,
  isLeftover: (name: string) => boolean
): string[] {
  const deleted: string[] = [];
  ignoreSyncFailure(() => {
    for (const entry of new Directory(dirUri).list()) {
      if (entry instanceof File && isLeftover(entry.name)) {
        ignoreSyncFailure(() => {
          entry.delete();
          deleted.push(entry.name);
        });
      }
    }
  });
  return deleted;
}

function deletePlaintextBackups(dirUri: string): void {
  deleteLeftoverFiles(dirUri, isPlaintextBackupArtifact);
}

async function discardPreservedEncryptedArtifacts(
  dirUri: string,
  recoveredTimestamps: string[]
): Promise<void> {
  const deleted = deleteLeftoverFiles(dirUri, (name) =>
    name.startsWith(PRESERVED_ENCRYPTED_PREFIX)
  );
  const timestamps = new Set([
    ...deleted
      .map(keyedArtifactTimestamp)
      .filter((timestamp): timestamp is string => timestamp !== null),
    ...recoveredTimestamps,
  ]);
  for (const timestamp of timestamps) {
    await ignoreFailure(
      SecureStore.deleteItemAsync(previousKeyName(timestamp))
    );
  }
}

async function isRecoveryPossiblyPending(): Promise<boolean> {
  try {
    return await hasPendingRecovery();
  } catch {
    return true;
  }
}

async function deleteArtifactsAfterOpen(): Promise<void> {
  const paths = getDatabasePaths();
  if (paths === null) return;
  const now = Date.now();
  deleteLeftoverFiles(paths.dirUri, (name) => isExpiredArtifact(name, now));
  if (await isRecoveryPossiblyPending()) return;
  await discardPreservedEncryptedArtifacts(paths.dirUri, []);
}

function hasRecoveryFiles(paths: DatabasePaths): boolean {
  return (
    SQLITE_SIDECAR_SUFFIXES.some((suffix) =>
      databaseFileExists(paths, `${DATABASE_NAME}${suffix}`)
    ) ||
    hasEncryptedTemporaryFiles(paths) ||
    listDirectoryNames(paths.dirUri).some((name) =>
      name.startsWith(PLAINTEXT_BACKUP_PREFIX)
    )
  );
}

function hasEncryptedTemporaryFiles(paths: DatabasePaths): boolean {
  return SQLITE_SIDECAR_SUFFIXES.some((suffix) =>
    databaseFileExists(paths, `${ENCRYPTED_TEMPORARY_NAME}${suffix}`)
  );
}

function existingMainSidecars(paths: DatabasePaths): AuxiliarySuffix[] {
  return SQLITE_AUXILIARY_SUFFIXES.filter((suffix) =>
    databaseFileExists(paths, `${DATABASE_NAME}${suffix}`)
  );
}

async function isPopulatedPlaintextDatabase(): Promise<boolean> {
  const probe = await SQLite.openDatabaseAsync(DATABASE_NAME);
  try {
    const row = await probe.getFirstAsync<{ count: number }>(
      "SELECT count(*) AS count FROM sqlite_master;"
    );
    return (row?.count ?? 0) > 0;
  } catch (error) {
    if (isUnreadableDatabaseError(error)) return false;
    throw error;
  } finally {
    await ignoreFailure(probe.closeAsync());
  }
}

function isUnreadableDatabaseError(error: unknown): boolean {
  return (
    error instanceof Error &&
    UNREADABLE_DATABASE_ERROR_REGEX.test(error.message)
  );
}

function preserveInterruptedMain(dirUri: string, backup: string): void {
  const target = `${PRESERVED_MAIN_PREFIX}${backupTimestamp(backup)}`;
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
): Promise<DatabaseHandle> {
  const newKey = generateHexKey();
  await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, newKey);
  await setStored(DB_ENCRYPTION_STATE_KEY, "done");
  try {
    const db = await openEncryptedConnection(newKey);
    return { db, keyHex: newKey };
  } catch (error) {
    if (paths !== null && !new File(paths.dirUri, DATABASE_NAME).exists) {
      await ignoreFailure(SecureStore.deleteItemAsync(DB_KEY_STORAGE_KEY));
    }
    throw error;
  }
}

async function startFreshAfterQuarantine(
  paths: DatabasePaths
): Promise<DatabaseHandle> {
  quarantineUnreadableDatabase(paths.dirUri);
  return createFreshEncryptedDatabase(paths);
}

async function openReadablePlaintextDatabase(): Promise<PlaintextOpenResult> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  try {
    await db.getFirstAsync<{ count: number }>(
      "SELECT count(*) AS count FROM sqlite_master;"
    );
    return { kind: "readable", db };
  } catch (error) {
    await ignoreFailure(db.closeAsync());
    if (isUnreadableDatabaseError(error)) return { kind: "unreadable", error };
    throw error;
  }
}

async function migrateOrQuarantineExistingDatabase(
  paths: DatabasePaths
): Promise<DatabaseHandle> {
  const opened = await openReadablePlaintextDatabase();
  if (opened.kind === "unreadable") {
    return startFreshAfterQuarantine(paths);
  }
  return encryptPlaintextDatabase(paths, opened.db);
}

async function migrateRecoveredDatabase(
  paths: DatabasePaths
): Promise<DatabaseHandle> {
  const opened = await openReadablePlaintextDatabase();
  if (opened.kind === "unreadable") {
    throw new DatabaseRecoveryError(
      "BACKUP_UNREADABLE",
      "O backup de migração não pôde ser aberto.",
      opened.error
    );
  }
  return encryptPlaintextDatabase(paths, opened.db);
}

async function encryptPlaintextDatabase(
  paths: DatabasePaths,
  readablePlainDb: SQLite.SQLiteDatabase
): Promise<DatabaseHandle> {
  let plainDb: SQLite.SQLiteDatabase | null = readablePlainDb;
  const newKey = generateHexKey();
  const backupName = `${PLAINTEXT_BACKUP_PREFIX}${Date.now()}`;
  deleteDatabaseFiles(paths.dirUri, ENCRYPTED_TEMPORARY_NAME);

  try {
    await plainDb.execAsync("PRAGMA wal_checkpoint(TRUNCATE);");
    const versionRow = await plainDb.getFirstAsync<{ user_version: number }>(
      "PRAGMA user_version;"
    );
    const userVersion = versionRow?.user_version ?? 0;
    const tempNativePath = `${paths.nativeDir}/${ENCRYPTED_TEMPORARY_NAME}`;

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

    createPlaintextBackup(paths.dirUri, backupName);
    let encryptedDb: SQLite.SQLiteDatabase | null = null;

    try {
      deleteDatabaseFiles(paths.dirUri, DATABASE_NAME);
      moveDatabaseFiles(paths.dirUri, ENCRYPTED_TEMPORARY_NAME, DATABASE_NAME);
      encryptedDb = await openEncryptedConnection(newKey);
      const integrity = await encryptedDb.getAllAsync<{
        integrity_check: string;
      }>("PRAGMA integrity_check;");
      if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
        throw new DatabaseRecoveryError(
          "INTEGRITY_CHECK_FAILED",
          "Falha na verificação de integridade do banco cifrado."
        );
      }
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, newKey);
      await setStored(DB_ENCRYPTION_STATE_KEY, "done");
    } catch (swapError) {
      if (encryptedDb !== null) {
        await ignoreFailure(encryptedDb.closeAsync());
      }
      deleteDatabaseFiles(paths.dirUri, DATABASE_NAME);
      copyDatabaseFiles(paths.dirUri, backupName, DATABASE_NAME, true);
      ignoreSyncFailure(() => deleteDatabaseFiles(paths.dirUri, backupName));
      throw swapError;
    }

    deleteDatabaseFiles(paths.dirUri, backupName);
    return { db: encryptedDb, keyHex: newKey };
  } catch (error) {
    if (plainDb !== null) {
      await ignoreFailure(plainDb.closeAsync());
    }
    deleteDatabaseFiles(paths.dirUri, ENCRYPTED_TEMPORARY_NAME);
    throw error;
  }
}

async function readSecureValue(key: string): Promise<string | null> {
  return SecureStore.getItemAsync(key);
}

async function hasPendingRecovery(): Promise<boolean> {
  return (
    (await readSecureValue(DB_RECOVERY_MARKER)) !== null ||
    (await readSecureValue(DB_RECOVERY_PREPARE)) !== null
  );
}

async function clearOrphanRecoveryMarkers(paths: DatabasePaths): Promise<void> {
  if (!(await hasPendingRecovery()) || hasRecoveryFiles(paths)) return;
  await SecureStore.deleteItemAsync(DB_RECOVERY_PREPARE);
  await SecureStore.deleteItemAsync(DB_RECOVERY_MARKER);
}

function isAuxiliarySuffix(value: unknown): value is AuxiliarySuffix {
  return SQLITE_AUXILIARY_SUFFIXES.some((suffix) => suffix === value);
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isRecoveryPreparation(value: unknown): value is RecoveryPreparation {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<
    Record<keyof RecoveryPreparation, unknown>
  >;
  return (
    typeof candidate.backup === "string" &&
    isPlaintextBackupName(candidate.backup) &&
    Array.isArray(candidate.sidecars) &&
    candidate.sidecars.every(isAuxiliarySuffix) &&
    typeof candidate.hasTemporary === "boolean"
  );
}

function parseRecoveryPreparation(raw: string): RecoveryPreparation {
  const value = parseJson(raw);
  if (!isRecoveryPreparation(value)) {
    throw new DatabaseRecoveryError(
      "PREPARATION_INVALID",
      "Preparação de recuperação inválida."
    );
  }
  return value;
}

function preparationConflict(): DatabaseRecoveryError {
  return new DatabaseRecoveryError(
    "PREPARATION_CONFLICT",
    "Banco alterado durante a preparação da recuperação."
  );
}

function inspectInterruptedFiles(paths: DatabasePaths): InterruptedFiles {
  return {
    hasMain: databaseFileExists(paths, DATABASE_NAME),
    sidecars: existingMainSidecars(paths),
    hasTemporary: hasEncryptedTemporaryFiles(paths),
  };
}

function assertBackupAvailable(paths: DatabasePaths, backup: string): void {
  if (!isPlaintextBackupName(backup) || !databaseFileExists(paths, backup)) {
    throw new DatabaseRecoveryError(
      "BACKUP_UNAVAILABLE",
      "Backup de recuperação indisponível."
    );
  }
}

function assertPreparationMatchesFiles(
  preparation: RecoveryPreparation,
  files: InterruptedFiles
): void {
  if (
    files.sidecars.some((suffix) => !preparation.sidecars.includes(suffix)) ||
    (files.hasTemporary && !preparation.hasTemporary)
  ) {
    throw preparationConflict();
  }
  if (preparation.sidecars.some((suffix) => !files.sidecars.includes(suffix))) {
    throw new DatabaseRecoveryError(
      "SIDECARS_UNAVAILABLE",
      "Arquivos auxiliares de recuperação indisponíveis."
    );
  }
  if (preparation.hasTemporary && !files.hasTemporary) {
    throw new DatabaseRecoveryError(
      "TEMPORARY_FILE_UNAVAILABLE",
      "Arquivo temporário de recuperação indisponível."
    );
  }
}

function hasSameContent(
  paths: DatabasePaths,
  firstName: string,
  secondName: string
): boolean {
  const first = new File(paths.dirUri, firstName).info({ md5: true }).md5;
  const second = new File(paths.dirUri, secondName).info({ md5: true }).md5;
  return first !== undefined && first === second;
}

function isConflictingSidecar(
  paths: DatabasePaths,
  backup: string,
  suffix: AuxiliarySuffix
): boolean {
  return (
    databaseFileExists(paths, `${backup}${suffix}`) &&
    !hasSameContent(paths, `${DATABASE_NAME}${suffix}`, `${backup}${suffix}`)
  );
}

function assertNoArchiveConflicts(
  paths: DatabasePaths,
  backup: string,
  files: InterruptedFiles
): void {
  if (
    files.sidecars.some((suffix) => isConflictingSidecar(paths, backup, suffix))
  ) {
    throw new DatabaseRecoveryError(
      "BACKUP_SIDECAR_CONFLICT",
      "Arquivos auxiliares conflitantes no backup."
    );
  }
  const archive = archivedTemporaryName(backup);
  if (
    files.hasTemporary &&
    SQLITE_SIDECAR_SUFFIXES.some((suffix) =>
      databaseFileExists(paths, `${archive}${suffix}`)
    )
  ) {
    throw new DatabaseRecoveryError(
      "ARCHIVE_CONFLICT",
      "Arquivo temporário preservado já existe."
    );
  }
}

async function preserveRecoveryKey(
  backup: string,
  storedKey: string | null
): Promise<void> {
  if (storedKey === null) return;
  const keyName = previousKeyName(backupTimestamp(backup));
  const previousKey = await readSecureValue(keyName);
  if (previousKey === storedKey) return;
  if (previousKey !== null) {
    throw new DatabaseRecoveryError(
      "RECOVERY_KEY_CONFLICT",
      "Já existe uma chave de recuperação diferente."
    );
  }
  await SecureStore.setItemAsync(keyName, storedKey);
}

async function resumePreparation(
  paths: DatabasePaths,
  files: InterruptedFiles,
  storedPreparation: string,
  storedKey: string | null
): Promise<PreparedRecovery> {
  if (files.hasMain) throw preparationConflict();
  const preparation = parseRecoveryPreparation(storedPreparation);
  assertBackupAvailable(paths, preparation.backup);
  assertPreparationMatchesFiles(preparation, files);
  await preserveRecoveryKey(preparation.backup, storedKey);
  return { preparation, recorded: true };
}

async function startPreparation(
  paths: DatabasePaths,
  files: InterruptedFiles,
  backup: string,
  storedKey: string | null
): Promise<PreparedRecovery> {
  assertBackupAvailable(paths, backup);
  assertNoArchiveConflicts(paths, backup, files);
  await preserveRecoveryKey(backup, storedKey);
  const preparation: RecoveryPreparation = {
    backup,
    sidecars: files.sidecars,
    hasTemporary: files.hasTemporary,
  };
  const recorded = files.hasTemporary || files.sidecars.length > 0;
  if (recorded) {
    await SecureStore.setItemAsync(
      DB_RECOVERY_PREPARE,
      JSON.stringify(preparation)
    );
  }
  return { preparation, recorded };
}

async function prepareRecovery(
  paths: DatabasePaths,
  latestBackup: string | null,
  storedKey: string | null,
  storedPreparation: string | null
): Promise<PreparedRecovery | null> {
  const files = inspectInterruptedFiles(paths);
  if (storedPreparation !== null) {
    return resumePreparation(paths, files, storedPreparation, storedKey);
  }
  if (latestBackup === null || files.hasMain) return null;
  return startPreparation(paths, files, latestBackup, storedKey);
}

function archiveInterruptedFiles(
  paths: DatabasePaths,
  preparation: RecoveryPreparation
): void {
  for (const suffix of preparation.sidecars) {
    new File(paths.dirUri, `${DATABASE_NAME}${suffix}`).copySync(
      new File(paths.dirUri, `${preparation.backup}${suffix}`),
      { overwrite: true }
    );
  }
  if (preparation.hasTemporary) {
    copyDatabaseFiles(
      paths.dirUri,
      ENCRYPTED_TEMPORARY_NAME,
      archivedTemporaryName(preparation.backup),
      true
    );
  }
}

async function restoreBackup(
  paths: DatabasePaths,
  backup: string,
  hasPreparation: boolean
): Promise<void> {
  assertBackupAvailable(paths, backup);
  if (hasPreparation) {
    await SecureStore.deleteItemAsync(DB_RECOVERY_PREPARE);
  }
  deleteDatabaseFiles(paths.dirUri, DATABASE_NAME);
  copyDatabaseFiles(paths.dirUri, backup, DATABASE_NAME, true);
}

async function clearRecoveryMarker(recovered: DatabaseHandle): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(DB_RECOVERY_MARKER);
  } catch (error) {
    await ignoreFailure(recovered.db.closeAsync());
    throw error;
  }
}

async function completeRecovery(
  paths: DatabasePaths,
  backup: string,
  hasPreparation: boolean
): Promise<DatabaseHandle> {
  await restoreBackup(paths, backup, hasPreparation);
  const recovered = await migrateRecoveredDatabase(paths);
  await clearRecoveryMarker(recovered);
  deletePlaintextBackups(paths.dirUri);
  await discardPreservedEncryptedArtifacts(paths.dirUri, [
    backupTimestamp(backup),
  ]);
  return recovered;
}

async function recoverMissingDatabase(
  paths: DatabasePaths,
  latestBackup: string | null,
  storedKey: string | null
): Promise<DatabaseHandle | null> {
  const marker = await readSecureValue(DB_RECOVERY_MARKER);
  const storedPreparation = await readSecureValue(DB_RECOVERY_PREPARE);
  if (marker !== null) {
    return completeRecovery(paths, marker, storedPreparation !== null);
  }
  const prepared = await prepareRecovery(
    paths,
    latestBackup,
    storedKey,
    storedPreparation
  );
  if (prepared === null) return null;
  archiveInterruptedFiles(paths, prepared.preparation);
  await SecureStore.setItemAsync(
    DB_RECOVERY_MARKER,
    prepared.preparation.backup
  );
  return completeRecovery(
    paths,
    prepared.preparation.backup,
    prepared.recorded
  );
}

async function inspectInterruptedSwap(
  paths: DatabasePaths,
  artifacts: BackupArtifacts,
  validStoredKey: string | null
): Promise<InterruptedSwap> {
  if (
    validStoredKey !== null ||
    !databaseFileExists(paths, DATABASE_NAME) ||
    (!artifacts.hasArtifacts && !hasEncryptedTemporaryFiles(paths)) ||
    (await hasPendingRecovery())
  ) {
    return { kind: "none" };
  }
  if (await isPopulatedPlaintextDatabase()) {
    return { kind: "plaintext-main" };
  }
  if (artifacts.backup !== null) {
    return { kind: "unkeyed-main", backup: artifacts.backup };
  }
  if (
    !artifacts.hasArtifacts ||
    (await getStored(DB_ENCRYPTION_STATE_KEY)) === "done"
  ) {
    return { kind: "unkeyed-main-without-backup" };
  }
  return { kind: "none" };
}

async function resumeInterruptedMigration(
  paths: DatabasePaths
): Promise<DatabaseHandle> {
  const migrated = await migrateOrQuarantineExistingDatabase(paths);
  deletePlaintextBackups(paths.dirUri);
  return migrated;
}

async function discardUnkeyedSwap(
  paths: DatabasePaths
): Promise<DatabaseHandle> {
  deleteDatabaseFiles(paths.dirUri, ENCRYPTED_TEMPORARY_NAME);
  return openUnkeyedDatabase(paths);
}

async function openWithStoredKey(
  paths: DatabasePaths,
  keyHex: string,
  leftovers: DirectoryLeftovers
): Promise<DatabaseHandle> {
  try {
    const db = await openEncryptedConnection(keyHex);
    if (leftovers.hasPendingArtifacts) {
      deleteLeftoverFiles(paths.dirUri, isMigrationLeftover);
    }
    return { db, keyHex };
  } catch (error) {
    if (!leftovers.dbFileExists) {
      throw error;
    }
    if (leftovers.hasPendingArtifacts) {
      throw new DatabaseRecoveryError(
        "RECOVERY_PENDING",
        "O banco não abriu com a chave gravada e há um backup de migração aguardando recuperação.",
        error
      );
    }
    if (!isUnreadableDatabaseError(error)) {
      throw error;
    }
    quarantineUnreadableDatabase(paths.dirUri);
    await setStored(DB_ENCRYPTION_STATE_KEY, "done");
    return { db: await openEncryptedConnection(keyHex), keyHex };
  }
}

async function openUnkeyedDatabase(
  paths: DatabasePaths
): Promise<DatabaseHandle> {
  if ((await getStored(DB_ENCRYPTION_STATE_KEY)) === "done") {
    return startFreshAfterQuarantine(paths);
  }
  return migrateOrQuarantineExistingDatabase(paths);
}

async function openWithoutRecovery(
  paths: DatabasePaths,
  hasBackupArtifacts: boolean,
  validStoredKey: string | null
): Promise<DatabaseHandle> {
  const dbFileExists = databaseFileExists(paths, DATABASE_NAME);
  const hasPendingArtifacts =
    hasBackupArtifacts || hasEncryptedTemporaryFiles(paths);
  const hasOrphanSidecars =
    !dbFileExists && existingMainSidecars(paths).length > 0;
  if (
    (hasPendingArtifacts && (validStoredKey === null || !dbFileExists)) ||
    hasOrphanSidecars
  ) {
    throw new DatabaseRecoveryError(
      "RECOVERY_PENDING",
      "Há um backup de migração aguardando recuperação."
    );
  }
  if (validStoredKey !== null) {
    return openWithStoredKey(paths, validStoredKey, {
      dbFileExists,
      hasPendingArtifacts,
    });
  }
  if (dbFileExists) {
    return openUnkeyedDatabase(paths);
  }
  return createFreshEncryptedDatabase(paths);
}

async function openInDirectory(
  paths: DatabasePaths,
  validStoredKey: string | null
): Promise<DatabaseHandle> {
  await clearOrphanRecoveryMarkers(paths);
  const artifacts = findBackupArtifacts(paths.dirUri);
  const swap = await inspectInterruptedSwap(paths, artifacts, validStoredKey);
  if (swap.kind === "plaintext-main") {
    return resumeInterruptedMigration(paths);
  }
  if (swap.kind === "unkeyed-main-without-backup") {
    return discardUnkeyedSwap(paths);
  }
  if (swap.kind === "unkeyed-main") {
    preserveInterruptedMain(paths.dirUri, swap.backup);
  }
  const recovered = await recoverMissingDatabase(
    paths,
    artifacts.backup,
    validStoredKey
  );
  if (recovered !== null) {
    return recovered;
  }
  return openWithoutRecovery(paths, artifacts.hasArtifacts, validStoredKey);
}

async function openWithoutDirectory(
  validStoredKey: string | null
): Promise<DatabaseHandle> {
  if (await hasPendingRecovery()) {
    throw new DatabaseRecoveryError(
      "DIRECTORY_UNAVAILABLE",
      "Diretório do banco indisponível durante a recuperação."
    );
  }
  if (validStoredKey === null) {
    return createFreshEncryptedDatabase(null);
  }
  return {
    db: await openEncryptedConnection(validStoredKey),
    keyHex: validStoredKey,
  };
}

async function openEncryptedDatabase(): Promise<DatabaseHandle> {
  const storedKey = await readSecureValue(DB_KEY_STORAGE_KEY);
  const validStoredKey =
    storedKey !== null && HEX_KEY_REGEX.test(storedKey) ? storedKey : null;
  const paths = getDatabasePaths();
  if (paths === null) {
    return openWithoutDirectory(validStoredKey);
  }
  return openInDirectory(paths, validStoredKey);
}

async function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  let db: SQLite.SQLiteDatabase | null = null;

  try {
    const opened = await openEncryptedDatabase();
    db = opened.db;
    await db.execAsync(
      "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;"
    );
    attachKeyedExclusiveTransactions(db, opened.keyHex);
    await runMigrations(db);
    await seedDatabase(db);
    await deleteArtifactsAfterOpen();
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

async function closeCurrentDatabase(): Promise<void> {
  const current = databasePromise;
  databasePromise = null;
  if (current === null) return;
  await ignoreFailure(current.then((db) => db.closeAsync()));
}

function recordFailure(operation: () => void, failures: unknown[]): void {
  try {
    operation();
  } catch (error) {
    failures.push(error);
  }
}

async function recordAsyncFailure(
  operation: Promise<void>,
  failures: unknown[]
): Promise<void> {
  try {
    await operation;
  } catch (error) {
    failures.push(error);
  }
}

function deleteLocalDatabaseFiles(
  dirUri: string,
  failures: unknown[]
): string[] {
  const timestamps = new Set<string>();
  recordFailure(() => {
    const directory = new Directory(dirUri);
    if (!directory.exists) return;
    for (const entry of directory.list()) {
      if (!(entry instanceof File) || !entry.name.startsWith(DATABASE_NAME)) {
        continue;
      }
      const timestamp = keyedArtifactTimestamp(entry.name);
      if (timestamp !== null) timestamps.add(timestamp);
      recordFailure(() => entry.delete(), failures);
    }
  }, failures);
  return [...timestamps];
}

export async function resetLocalDatabase(): Promise<void> {
  await closeCurrentDatabase();
  const failures: unknown[] = [];
  const paths = getDatabasePaths();
  const timestamps =
    paths === null ? [] : deleteLocalDatabaseFiles(paths.dirUri, failures);
  const secureKeys = [
    DB_KEY_STORAGE_KEY,
    DB_RECOVERY_MARKER,
    DB_RECOVERY_PREPARE,
    ...timestamps.map(previousKeyName),
  ];
  for (const key of secureKeys) {
    await recordAsyncFailure(SecureStore.deleteItemAsync(key), failures);
  }
  if (failures.length > 0) {
    throw new DatabaseRecoveryError(
      "RESET_FAILED",
      "Não foi possível apagar todos os dados locais.",
      failures[0]
    );
  }
}
