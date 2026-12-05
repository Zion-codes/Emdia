import { bytesToHex, hexToBytes } from "@noble/ciphers/utils.js";
import * as Crypto from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import * as SQLite from "expo-sqlite";
import {
  exportDatabaseBackup,
  getUtf8ByteLength,
  MAX_BACKUP_FILE_SIZE_BYTES,
} from "../database/backup";
import {
  encryptBackupJson,
  encryptSafetyBackupJson,
  SAFETY_BACKUP_KEY_BYTES,
} from "../database/backupCrypto";
import { DatabaseError } from "../database/errors";

export const SAFETY_BACKUP_KEY_STORAGE_KEY = "emdia_safety_backup_key_v1";
export const SAFETY_BACKUP_DIRECTORY_NAME = "safety-backups";

const MAX_SAFETY_BACKUPS = 3;
const SAFETY_BACKUP_FILE_REGEX = /^emdia-safety-.*\.json\.enc$/;
const LEGACY_SAFETY_BACKUP_FILE_REGEX = /^emdia-safety-.*\.json$/;
const SAFETY_BACKUP_KEY_REGEX = /^[0-9a-f]{64}$/;

export interface ExportBackupFileResult {
  fileName: string;
  fileUri: string;
}

export interface PickedBackupFile {
  fileName: string;
  content: string;
}

export interface SafetyBackupFileResult {
  fileName: string;
  fileUri: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatTimestampForFileName(date: Date): string {
  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

function safeDeleteFile(file: File): void {
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    return;
  }
}

function isCacheUri(uri: string): boolean {
  const cacheBase = Paths.cache.uri.replace(/\/+$/, "");
  const safetyPrefix = `${cacheBase}/safety-backups/`;
  return uri.startsWith(`${cacheBase}/`) && !uri.startsWith(safetyPrefix);
}

function listSafetyBackupFiles(safetyDir: Directory, pattern: RegExp): File[] {
  return safetyDir
    .list()
    .filter(
      (entry): entry is File =>
        entry instanceof File && pattern.test(entry.name)
    );
}

function deleteLegacySafetyBackups(safetyDir: Directory): void {
  for (const legacy of listSafetyBackupFiles(
    safetyDir,
    LEGACY_SAFETY_BACKUP_FILE_REGEX
  )) {
    safeDeleteFile(legacy);
  }
}

export function purgeLegacySafetyBackups(): void {
  try {
    const safetyDir = new Directory(
      Paths.document,
      SAFETY_BACKUP_DIRECTORY_NAME
    );
    if (safetyDir.exists) {
      deleteLegacySafetyBackups(safetyDir);
    }
  } catch {
    console.warn("Não foi possível apagar as cópias de segurança antigas.");
  }
}

function pruneOldSafetyBackups(safetyDir: Directory): void {
  const safetyFiles = listSafetyBackupFiles(
    safetyDir,
    SAFETY_BACKUP_FILE_REGEX
  ).sort((a, b) => b.name.localeCompare(a.name));

  for (const obsolete of safetyFiles.slice(MAX_SAFETY_BACKUPS)) {
    safeDeleteFile(obsolete);
  }
}

async function getOrCreateSafetyBackupKey(): Promise<Uint8Array> {
  const stored = await SecureStore.getItemAsync(SAFETY_BACKUP_KEY_STORAGE_KEY);
  if (stored !== null && SAFETY_BACKUP_KEY_REGEX.test(stored)) {
    return hexToBytes(stored);
  }
  const key = Crypto.getRandomBytes(SAFETY_BACKUP_KEY_BYTES);
  await SecureStore.setItemAsync(
    SAFETY_BACKUP_KEY_STORAGE_KEY,
    bytesToHex(key)
  );
  return key;
}

async function encryptSafetyBackupContent(
  plaintextJson: string
): Promise<string> {
  const key = await getOrCreateSafetyBackupKey();
  try {
    return JSON.stringify(encryptSafetyBackupJson(plaintextJson, key));
  } finally {
    key.fill(0);
  }
}

export interface ExportBackupFileOptions {
  password?: string;
}

export async function exportBackupFile(
  db: SQLite.SQLiteDatabase,
  now: Date = new Date(),
  options?: ExportBackupFileOptions
): Promise<ExportBackupFileResult> {
  const payload = await exportDatabaseBackup(db);
  const plaintextJson = JSON.stringify(payload, null, 2);
  const serialized =
    options?.password !== undefined
      ? JSON.stringify(
          await encryptBackupJson(plaintextJson, options.password),
          null,
          2
        )
      : plaintextJson;
  const fileName = `emdia-backup-${formatTimestampForFileName(now)}.json`;
  const file = new File(Paths.cache, fileName);

  try {
    file.create({ intermediates: true, overwrite: true });
    file.write(serialized);

    const sharingAvailable = await Sharing.isAvailableAsync();
    if (!sharingAvailable) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "Compartilhamento de arquivos não está disponível neste dispositivo."
      );
    }

    await Sharing.shareAsync(file.uri, {
      mimeType: "application/json",
      dialogTitle: "Exportar backup do Em Dia",
      UTI: "public.json",
    });
  } finally {
    safeDeleteFile(file);
  }

  return {
    fileName,
    fileUri: file.uri,
  };
}

export async function pickBackupFile(): Promise<PickedBackupFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [
      "application/json",
      "text/json",
      "text/plain",
      "application/octet-stream",
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const file = new File(asset.uri);
  const shouldCleanCacheCopy = isCacheUri(file.uri);

  try {
    const fileSize = asset.size ?? file.size;
    const hasKnownFileSize =
      typeof fileSize === "number" && Number.isFinite(fileSize);

    if (hasKnownFileSize && fileSize > MAX_BACKUP_FILE_SIZE_BYTES) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "O arquivo de backup excede o tamanho máximo permitido de 20 MB."
      );
    }

    const content = await file.text();
    if (
      !hasKnownFileSize &&
      getUtf8ByteLength(content) > MAX_BACKUP_FILE_SIZE_BYTES
    ) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "O arquivo de backup excede o tamanho máximo permitido de 20 MB."
      );
    }

    return {
      fileName: asset.name,
      content,
    };
  } finally {
    if (shouldCleanCacheCopy) {
      safeDeleteFile(file);
    }
  }
}

export async function createSafetyBackupFile(
  db: SQLite.SQLiteDatabase,
  now: Date = new Date()
): Promise<SafetyBackupFileResult> {
  const payload = await exportDatabaseBackup(db);
  const content = await encryptSafetyBackupContent(JSON.stringify(payload));
  const safetyDir = new Directory(Paths.document, SAFETY_BACKUP_DIRECTORY_NAME);
  if (!safetyDir.exists) {
    safetyDir.create({ intermediates: true, idempotent: true });
  }

  const fileName = `emdia-safety-${formatTimestampForFileName(now)}.json.enc`;
  const file = new File(safetyDir, fileName);
  try {
    file.create({ intermediates: true, overwrite: true });
    file.write(content);
  } catch (error) {
    safeDeleteFile(file);
    throw error;
  }

  deleteLegacySafetyBackups(safetyDir);
  pruneOldSafetyBackups(safetyDir);

  return {
    fileName,
    fileUri: file.uri,
  };
}
