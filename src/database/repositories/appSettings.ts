import * as SQLite from "expo-sqlite";
import { DatabaseError } from "../errors";
import { nowIsoUtc } from "../utils";

export const PROFILE_AVATAR_COLOR_SETTING = "profile_avatar_color";

const APP_SETTING_KEYS = [PROFILE_AVATAR_COLOR_SETTING] as const;

export type AppSettingKey = (typeof APP_SETTING_KEYS)[number];

function assertAppSettingKey(key: AppSettingKey): AppSettingKey {
  if (!APP_SETTING_KEYS.includes(key)) {
    throw new DatabaseError("VALIDATION_ERROR", "Configuração desconhecida.");
  }
  return key;
}

export async function getAppSetting(
  db: SQLite.SQLiteDatabase,
  key: AppSettingKey
): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value
     FROM app_settings
     WHERE key = ? AND deleted_at IS NULL`,
    assertAppSettingKey(key)
  );
  return row?.value ?? null;
}

export async function setAppSetting(
  db: SQLite.SQLiteDatabase,
  key: AppSettingKey,
  value: string
): Promise<void> {
  const validKey = assertAppSettingKey(key);
  const timestamp = nowIsoUtc();
  await db.runAsync(
    `INSERT INTO app_settings (key, value, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, NULL)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at,
       deleted_at = NULL`,
    validKey,
    value,
    timestamp,
    timestamp
  );
}
