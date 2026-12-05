import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { isDatabaseError } from "../errors";
import {
  type AppSettingKey,
  getAppSetting,
  PROFILE_AVATAR_COLOR_SETTING,
  setAppSetting,
} from "./appSettings";

describe("app settings repository", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("should return null when the setting does not exist", async () => {
    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBeNull();
  });

  it("should create and then update the setting value", async () => {
    jest.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, "#111111");
    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBe(
      "#111111"
    );

    jest.setSystemTime(new Date("2026-01-02T10:00:00.000Z"));
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, "#222222");

    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBe(
      "#222222"
    );
    expect(
      await db.getAllAsync(
        "SELECT key, value, created_at, updated_at, deleted_at FROM app_settings"
      )
    ).toEqual([
      {
        key: PROFILE_AVATAR_COLOR_SETTING,
        value: "#222222",
        created_at: "2026-01-01T10:00:00.000Z",
        updated_at: "2026-01-02T10:00:00.000Z",
        deleted_at: null,
      },
    ]);
  });

  it("should ignore soft-deleted settings and revive them on write", async () => {
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, "#111111");
    await db.runAsync(
      "UPDATE app_settings SET deleted_at = '2026-01-01T00:00:00.000Z'"
    );

    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBeNull();

    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, "#333333");

    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBe(
      "#333333"
    );
  });

  it("should reject unknown keys with a validation error", async () => {
    const unknownKey = "unknown_setting" as AppSettingKey;

    const readError = await getAppSetting(db, unknownKey).catch(
      (error: unknown) => error
    );
    const writeError = await setAppSetting(db, unknownKey, "value").catch(
      (error: unknown) => error
    );

    for (const error of [readError, writeError]) {
      expect(isDatabaseError(error)).toBe(true);
      expect(error).toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Configuração desconhecida.",
      });
    }
  });
});
