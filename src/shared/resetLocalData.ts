import { Directory, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import {
  consumeUnreadableDatabaseNotice,
  resetLocalDatabase,
} from "../database/client";
import {
  LocalDataResetError,
  type LocalDataResetErrorCode,
} from "../database/errors";
import {
  SAFETY_BACKUP_DIRECTORY_NAME,
  SAFETY_BACKUP_KEY_STORAGE_KEY,
} from "./backupFiles";
import { LEGACY_PROFILE_STORAGE_KEY, removeStored } from "./storage";

async function runResetStep(
  code: LocalDataResetErrorCode,
  message: string,
  step: () => Promise<void>
): Promise<void> {
  try {
    await step();
  } catch (error) {
    throw new LocalDataResetError(code, message, error);
  }
}

async function deleteSafetyBackups(): Promise<void> {
  const safetyDir = new Directory(Paths.document, SAFETY_BACKUP_DIRECTORY_NAME);
  if (safetyDir.exists) {
    safetyDir.delete();
  }
}

export async function resetLocalData(): Promise<void> {
  await runResetStep(
    "DATABASE_RESET_FAILED",
    "Não foi possível apagar o banco de dados local.",
    resetLocalDatabase
  );
  consumeUnreadableDatabaseNotice();
  await removeStored(LEGACY_PROFILE_STORAGE_KEY);
  await runResetStep(
    "SAFETY_BACKUPS_DELETE_FAILED",
    "Não foi possível apagar as cópias de segurança locais.",
    deleteSafetyBackups
  );
  await runResetStep(
    "SAFETY_BACKUP_KEY_DELETE_FAILED",
    "Não foi possível apagar a chave das cópias de segurança.",
    () => SecureStore.deleteItemAsync(SAFETY_BACKUP_KEY_STORAGE_KEY)
  );
}
