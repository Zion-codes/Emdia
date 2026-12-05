import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import Storage from "expo-sqlite/kv-store";
import {
  consumeUnreadableDatabaseNotice,
  resetLocalDatabase,
} from "../database/client";
import { LocalDataResetError } from "../database/errors";
import {
  SAFETY_BACKUP_DIRECTORY_NAME,
  SAFETY_BACKUP_KEY_STORAGE_KEY,
} from "./backupFiles";
import { resetLocalData } from "./resetLocalData";

jest.mock("../database/client", () => ({
  consumeUnreadableDatabaseNotice: jest.fn(() => true),
  resetLocalDatabase: jest.fn(async () => undefined),
}));

const mockResetLocalDatabase = jest.mocked(resetLocalDatabase);
const mockConsumeNotice = jest.mocked(consumeUnreadableDatabaseNotice);
const mockDeleteItem = jest.mocked(SecureStore.deleteItemAsync);

function safetyDirectory(): Directory {
  return new Directory(Paths.document, SAFETY_BACKUP_DIRECTORY_NAME);
}

function writeFile(directory: Directory, name: string, content: string): File {
  const file = new File(directory, name);
  file.create({ intermediates: true, overwrite: true });
  file.write(content);
  return file;
}

async function seedSafetyData(): Promise<File[]> {
  await SecureStore.setItemAsync(SAFETY_BACKUP_KEY_STORAGE_KEY, "a".repeat(64));
  return [
    writeFile(safetyDirectory(), "emdia-safety-20260101-000000.json.enc", "x"),
    writeFile(safetyDirectory(), "emdia-safety-20251201-000000.json", "y"),
    writeFile(safetyDirectory(), "other.txt", "z"),
  ];
}

function captureError(promise: Promise<void>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error
  );
}

describe("resetLocalData", () => {
  it("should delete the database, every safety backup, the safety key and the unreadable notice", async () => {
    const files = await seedSafetyData();
    const unrelated = writeFile(Paths.document, "keep.txt", "keep");

    await resetLocalData();

    expect(mockResetLocalDatabase).toHaveBeenCalledTimes(1);
    expect(mockConsumeNotice).toHaveBeenCalledTimes(1);
    expect(files.every((file) => !file.exists)).toBe(true);
    expect(safetyDirectory().exists).toBe(false);
    expect(unrelated.exists).toBe(true);
    await expect(
      SecureStore.getItemAsync(SAFETY_BACKUP_KEY_STORAGE_KEY)
    ).resolves.toBeNull();
  });

  it("should remove the legacy profile from the kv-store and keep other preferences", async () => {
    await Storage.setItemAsync("local_profile", '{"name":"Carlos"}');
    await Storage.setItemAsync("theme_preference", "dark");

    await resetLocalData();

    await expect(Storage.getItemAsync("local_profile")).resolves.toBeNull();
    await expect(Storage.getItemAsync("theme_preference")).resolves.toBe(
      "dark"
    );
  });

  it("should keep the legacy profile when the database reset fails", async () => {
    await Storage.setItemAsync("local_profile", '{"name":"Carlos"}');
    mockResetLocalDatabase.mockRejectedValueOnce(new Error("reset failed"));

    await captureError(resetLocalData());

    await expect(Storage.getItemAsync("local_profile")).resolves.toBe(
      '{"name":"Carlos"}'
    );
  });

  it("should succeed when there are no safety backups", async () => {
    await resetLocalData();

    expect(mockDeleteItem).toHaveBeenCalledWith(SAFETY_BACKUP_KEY_STORAGE_KEY);
  });

  it("should throw a typed error and keep safety backups when the database reset fails", async () => {
    const files = await seedSafetyData();
    const cause = new Error("reset failed");
    mockResetLocalDatabase.mockRejectedValueOnce(cause);

    const error = await captureError(resetLocalData());

    expect(error).toBeInstanceOf(LocalDataResetError);
    expect(error).toMatchObject({
      name: "LocalDataResetError",
      code: "DATABASE_RESET_FAILED",
      message: "Não foi possível apagar o banco de dados local.",
      cause,
    });
    expect(mockConsumeNotice).not.toHaveBeenCalled();
    expect(files.every((file) => file.exists)).toBe(true);
    await expect(
      SecureStore.getItemAsync(SAFETY_BACKUP_KEY_STORAGE_KEY)
    ).resolves.not.toBeNull();
  });

  it("should throw a typed error and keep the safety key when deleting safety backups fails", async () => {
    await seedSafetyData();
    const cause = new Error("delete failed");
    const deleteSpy = jest
      .spyOn(Directory.prototype, "delete")
      .mockImplementation(() => {
        throw cause;
      });

    const error = await captureError(resetLocalData());

    expect(error).toMatchObject({
      code: "SAFETY_BACKUPS_DELETE_FAILED",
      message: "Não foi possível apagar as cópias de segurança locais.",
      cause,
    });
    expect(mockResetLocalDatabase).toHaveBeenCalledTimes(1);
    expect(mockDeleteItem).not.toHaveBeenCalled();
    deleteSpy.mockRestore();
  });

  it("should throw a typed error when deleting the safety key fails", async () => {
    const files = await seedSafetyData();
    const cause = new Error("secure store failed");
    mockDeleteItem.mockRejectedValueOnce(cause);

    const error = await captureError(resetLocalData());

    expect(error).toMatchObject({
      code: "SAFETY_BACKUP_KEY_DELETE_FAILED",
      message: "Não foi possível apagar a chave das cópias de segurança.",
      cause,
    });
    expect(files.every((file) => !file.exists)).toBe(true);
  });
});
