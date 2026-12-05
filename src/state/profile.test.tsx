import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import Storage from "expo-sqlite/kv-store";
import { type JSX, type ReactNode } from "react";
import { createTestDatabase } from "../../tests/helpers/inMemorySqlite";
import {
  exportDatabaseBackup,
  restoreDatabaseBackup,
} from "../database/backup";
import {
  getAppSetting,
  PROFILE_AVATAR_COLOR_SETTING,
  setAppSetting,
} from "../database/repositories/appSettings";
import {
  getSelfOwner,
  updateSelfOwnerName,
} from "../database/repositories/owners";
import { avatarPalette } from "../theme/colors";
import { useDatabase } from "./database";
import { ProfileProvider, useProfile } from "./profile";

jest.mock("./database", () => ({
  useDatabase: jest.fn(),
}));

const mockUseDatabase = jest.mocked(useDatabase);
const LEGACY_PROFILE_KEY = "local_profile";

describe("ProfileProvider", () => {
  let db: SQLite.SQLiteDatabase;
  let queryClient: QueryClient;

  beforeEach(async () => {
    db = await createTestDatabase();
    mockUseDatabase.mockReturnValue(db);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  });

  afterEach(async () => {
    await db.closeAsync();
    queryClient.clear();
  });

  function wrapper({ children }: { children: ReactNode }): JSX.Element {
    return (
      <QueryClientProvider client={queryClient}>
        <ProfileProvider>{children}</ProfileProvider>
      </QueryClientProvider>
    );
  }

  async function renderLoadedProfile(): Promise<
    Awaited<ReturnType<typeof renderHook<ReturnType<typeof useProfile>, void>>>
  > {
    const rendered = await renderHook(() => useProfile(), { wrapper });
    await waitFor(() => {
      expect(rendered.result.current.isLoaded).toBe(true);
    });
    return rendered;
  }

  it("should persist name on the self owner and color in app_settings without touching the kv-store", async () => {
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    const setStoredSpy = jest.spyOn(Storage, "setItemAsync");
    const { result } = await renderLoadedProfile();

    expect(result.current.profile).toEqual({
      name: "Você",
      avatarColor: avatarPalette[0],
    });

    await act(async () => {
      await result.current.updateProfile({
        name: "  Maria Clara  ",
        avatarColor: avatarPalette[3],
      });
    });

    expect(result.current.profile).toEqual({
      name: "Maria Clara",
      avatarColor: avatarPalette[3],
    });
    expect((await getSelfOwner(db))?.name).toBe("Maria Clara");
    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBe(
      avatarPalette[3]
    );
    expect(invalidateSpy).toHaveBeenCalledTimes(7);

    await act(async () => {
      await result.current.updateProfile({ avatarColor: avatarPalette[5] });
    });

    expect(result.current.profile).toEqual({
      name: "Maria Clara",
      avatarColor: avatarPalette[5],
    });
    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBe(
      avatarPalette[5]
    );
    expect(invalidateSpy).toHaveBeenCalledTimes(7);

    await act(async () => {
      await result.current.updateProfile({ avatarColor: "#INVALID" });
    });

    expect(result.current.profile.avatarColor).toBe(avatarPalette[5]);

    await act(async () => {
      await result.current.updateProfile({ name: "Maria" });
    });

    expect(result.current.profile).toEqual({
      name: "Maria",
      avatarColor: avatarPalette[5],
    });
    expect((await getSelfOwner(db))?.name).toBe("Maria");

    expect(result.current.profile.avatarColor).toBe(avatarPalette[5]);
    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBe(
      avatarPalette[5]
    );

    await expect(result.current.updateProfile({ name: "   " })).rejects.toThrow(
      "O nome do perfil é obrigatório."
    );
    expect(setStoredSpy).not.toHaveBeenCalled();
    expect(await Storage.getItemAsync(LEGACY_PROFILE_KEY)).toBeNull();
  });

  it("should keep the displayed profile when saving to the database fails", async () => {
    const { result } = await renderLoadedProfile();
    jest
      .spyOn(db, "withExclusiveTransactionAsync")
      .mockRejectedValueOnce(new Error("database is locked"));

    await expect(
      result.current.updateProfile({
        name: "Maria",
        avatarColor: avatarPalette[2],
      })
    ).rejects.toThrow("database is locked");

    expect(result.current.profile).toEqual({
      name: "Você",
      avatarColor: avatarPalette[0],
    });
  });

  it("should load name from the self owner and color from app_settings", async () => {
    await updateSelfOwnerName(db, "Helena");
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, avatarPalette[4]);

    const { result } = await renderLoadedProfile();

    expect(result.current.profile).toEqual({
      name: "Helena",
      avatarColor: avatarPalette[4],
    });
  });

  it("should fall back to defaults when the stored color is invalid or the self owner is missing", async () => {
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, "#INVALID");
    await db.runAsync(
      "UPDATE owners SET deleted_at = '2026-01-01T00:00:00.000Z'"
    );

    const { result } = await renderLoadedProfile();

    expect(result.current.profile).toEqual({
      name: "Você",
      avatarColor: avatarPalette[0],
    });
  });

  it("should migrate the legacy kv-store profile into the encrypted database and remove it", async () => {
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    await Storage.setItemAsync(
      LEGACY_PROFILE_KEY,
      JSON.stringify({ name: "  Carlos  ", avatarColor: avatarPalette[2] })
    );

    const { result } = await renderLoadedProfile();

    expect(result.current.profile).toEqual({
      name: "Carlos",
      avatarColor: avatarPalette[2],
    });
    expect((await getSelfOwner(db))?.name).toBe("Carlos");
    expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBe(
      avatarPalette[2]
    );
    expect(await Storage.getItemAsync(LEGACY_PROFILE_KEY)).toBeNull();
    expect(invalidateSpy).toHaveBeenCalledTimes(7);
  });

  it("should not overwrite a customized self name or an existing color during migration", async () => {
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    await updateSelfOwnerName(db, "Helena");
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, avatarPalette[4]);
    await Storage.setItemAsync(
      LEGACY_PROFILE_KEY,
      JSON.stringify({ name: "Carlos", avatarColor: avatarPalette[2] })
    );

    const { result } = await renderLoadedProfile();

    expect(result.current.profile).toEqual({
      name: "Helena",
      avatarColor: avatarPalette[4],
    });
    expect(await Storage.getItemAsync(LEGACY_PROFILE_KEY)).toBeNull();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid JSON", "{invalid-json"],
    ["non-object JSON", JSON.stringify("not-an-object")],
    ["null JSON", "null"],
    [
      "blank name and invalid color",
      JSON.stringify({ name: "   ", avatarColor: "#INVALID" }),
    ],
    ["non-string name", JSON.stringify({ name: 42 })],
  ])(
    "should discard an unusable legacy profile (%s) without changing the database",
    async (_case, raw) => {
      await Storage.setItemAsync(LEGACY_PROFILE_KEY, raw);

      const { result } = await renderLoadedProfile();

      expect(result.current.profile).toEqual({
        name: "Você",
        avatarColor: avatarPalette[0],
      });
      expect(await getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING)).toBeNull();
      expect(await Storage.getItemAsync(LEGACY_PROFILE_KEY)).toBeNull();
    }
  );

  it("should keep the legacy profile when writing to the database fails and migrate it on the next load", async () => {
    const legacy = JSON.stringify({
      name: "Carlos",
      avatarColor: avatarPalette[2],
    });
    await Storage.setItemAsync(LEGACY_PROFILE_KEY, legacy);
    jest
      .spyOn(db, "withExclusiveTransactionAsync")
      .mockRejectedValueOnce(new Error("disk full"));

    const failed = await renderLoadedProfile();

    expect(failed.result.current.profile).toEqual({
      name: "Você",
      avatarColor: avatarPalette[0],
    });
    expect(await Storage.getItemAsync(LEGACY_PROFILE_KEY)).toBe(legacy);
    expect((await getSelfOwner(db))?.name).toBe("Você");

    await act(async () => {
      await failed.result.current.refreshProfile();
    });

    expect(failed.result.current.profile).toEqual({
      name: "Carlos",
      avatarColor: avatarPalette[2],
    });
    expect(await Storage.getItemAsync(LEGACY_PROFILE_KEY)).toBeNull();
  });

  it("should still show the database profile when the legacy migration keeps failing", async () => {
    const legacy = JSON.stringify({
      name: "Carlos",
      avatarColor: avatarPalette[2],
    });
    await updateSelfOwnerName(db, "Helena");
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, avatarPalette[4]);
    await Storage.setItemAsync(LEGACY_PROFILE_KEY, legacy);
    const transactionSpy = jest
      .spyOn(db, "withExclusiveTransactionAsync")
      .mockRejectedValue(new Error("disk full"));

    const { result } = await renderLoadedProfile();

    expect(result.current.profile).toEqual({
      name: "Helena",
      avatarColor: avatarPalette[4],
    });

    await act(async () => {
      await result.current.refreshProfile();
    });

    expect(result.current.profile).toEqual({
      name: "Helena",
      avatarColor: avatarPalette[4],
    });
    expect(transactionSpy).toHaveBeenCalledTimes(2);
    expect(await Storage.getItemAsync(LEGACY_PROFILE_KEY)).toBe(legacy);
    transactionSpy.mockRestore();
  });

  it("should skip the migration when the kv-store cannot be read", async () => {
    await updateSelfOwnerName(db, "Helena");
    jest
      .spyOn(Storage, "getItemAsync")
      .mockRejectedValueOnce(new Error("kv unavailable"));

    const { result } = await renderLoadedProfile();

    expect(result.current.profile).toEqual({
      name: "Helena",
      avatarColor: avatarPalette[0],
    });
  });

  it("should show the restored name and color after restoring a backup", async () => {
    await updateSelfOwnerName(db, "Backup Name");
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, avatarPalette[6]);
    const payload = await exportDatabaseBackup(db);
    expect(payload.data.app_settings).toEqual([
      expect.objectContaining({
        key: PROFILE_AVATAR_COLOR_SETTING,
        value: avatarPalette[6],
      }),
    ]);
    await updateSelfOwnerName(db, "Atual");
    await setAppSetting(db, PROFILE_AVATAR_COLOR_SETTING, avatarPalette[1]);

    const { result } = await renderLoadedProfile();
    expect(result.current.profile).toEqual({
      name: "Atual",
      avatarColor: avatarPalette[1],
    });

    await restoreDatabaseBackup(db, payload);
    await act(async () => {
      await result.current.refreshProfile();
    });

    expect(result.current.profile).toEqual({
      name: "Backup Name",
      avatarColor: avatarPalette[6],
    });
  });

  it("should fall back to the default profile when refreshing fails", async () => {
    const { result } = await renderLoadedProfile();
    await updateSelfOwnerName(db, "Helena Souza");

    await act(async () => {
      await result.current.refreshProfile();
    });

    expect(result.current.profile.name).toBe("Helena Souza");

    const dbSpy = jest
      .spyOn(db, "getFirstAsync")
      .mockRejectedValueOnce(new Error("refresh failed"));

    await act(async () => {
      await result.current.refreshProfile();
    });

    expect(result.current.profile).toEqual({
      name: "Você",
      avatarColor: avatarPalette[0],
    });
    dbSpy.mockRestore();
  });

  it("handles storage/db rejection and unmount cancellation", async () => {
    const dbSpy = jest
      .spyOn(db, "getFirstAsync")
      .mockRejectedValueOnce(new Error("db read failed"));

    const first = await renderLoadedProfile();
    expect(first.result.current.profile.name).toBe("Você");

    dbSpy.mockRestore();

    let resolveStorage!: (value: string | null) => void;
    const getSpy = jest.spyOn(Storage, "getItemAsync").mockReturnValueOnce(
      new Promise((resolve) => {
        resolveStorage = resolve;
      })
    );

    const second = await renderHook(() => useProfile(), { wrapper });
    await second.unmount();
    resolveStorage(null);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    let rejectDb!: (error: Error) => void;
    jest.spyOn(db, "getFirstAsync").mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectDb = reject;
      })
    );

    const third = await renderHook(() => useProfile(), { wrapper });
    await third.unmount();
    rejectDb(new Error("late error"));
    await Promise.resolve();

    getSpy.mockRestore();

    await expect(renderHook(() => useProfile())).rejects.toThrow(
      "useProfile precisa estar dentro de ProfileProvider"
    );
  });
});
