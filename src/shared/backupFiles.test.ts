import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { hexToBytes } from "@noble/ciphers/utils.js";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../tests/helpers/inMemorySqlite";
import {
  ENCRYPTED_BACKUP_FORMAT,
  MAX_BACKUP_FILE_SIZE_BYTES,
  parseEncryptedBackupEnvelope,
} from "../database";
import {
  decryptSafetyBackupJson,
  SAFETY_BACKUP_FORMAT,
  SAFETY_BACKUP_VERSION,
} from "../database/backupCrypto";
import { DatabaseError } from "../database/errors";
import {
  createSafetyBackupFile,
  exportBackupFile,
  pickBackupFile,
  purgeLegacySafetyBackups,
  SAFETY_BACKUP_KEY_STORAGE_KEY,
} from "./backupFiles";

const mockGetDocumentAsync = jest.mocked(DocumentPicker.getDocumentAsync);
const mockIsSharingAvailable = jest.mocked(Sharing.isAvailableAsync);
const mockShareAsync = jest.mocked(Sharing.shareAsync);

describe("backupFiles", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("exports backup file to cache, shares when available and cleans up temp file", async () => {
    mockIsSharingAvailable.mockResolvedValueOnce(true);
    let sharedContent = "";
    mockShareAsync.mockImplementationOnce(async (uri) => {
      sharedContent = await new File(uri).text();
    });

    const fixedDate = new Date(2026, 2, 15, 9, 5, 3);
    const result = await exportBackupFile(db, fixedDate);

    expect(result.fileName).toBe("emdia-backup-20260315-090503.json");
    expect(result.fileUri).toBe(
      "file:///cache/emdia-backup-20260315-090503.json"
    );
    expect(mockShareAsync).toHaveBeenCalledWith(result.fileUri, {
      mimeType: "application/json",
      dialogTitle: "Exportar backup do Em Dia",
      UTI: "public.json",
    });

    const parsed = JSON.parse(sharedContent) as { format: string };
    expect(parsed.format).toBe("emdia-backup");
    expect(new File(result.fileUri).exists).toBe(false);
  });

  it("exports password-encrypted backup file when password option is supplied", async () => {
    mockIsSharingAvailable.mockResolvedValueOnce(true);
    let sharedContent = "";
    mockShareAsync.mockImplementationOnce(async (uri) => {
      sharedContent = await new File(uri).text();
    });

    const fixedDate = new Date(2026, 2, 15, 9, 5, 10);
    const result = await exportBackupFile(db, fixedDate, {
      password: "senha-forte-backup",
    });

    expect(result.fileName).toBe("emdia-backup-20260315-090510.json");
    const envelope = parseEncryptedBackupEnvelope(sharedContent);
    expect(envelope?.format).toBe(ENCRYPTED_BACKUP_FORMAT);
    expect(new File(result.fileUri).exists).toBe(false);
  });

  it("throws ValidationError and cleans temp file when sharing is unavailable, and ignores cleanup delete errors", async () => {
    mockIsSharingAvailable.mockResolvedValueOnce(false);
    const fixedDate = new Date(2026, 2, 15, 9, 5, 4);

    await expect(exportBackupFile(db, fixedDate)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message:
        "Compartilhamento de arquivos não está disponível neste dispositivo.",
    });
    expect(mockShareAsync).not.toHaveBeenCalled();
    expect(
      new File(Paths.cache, "emdia-backup-20260315-090504.json").exists
    ).toBe(false);

    mockIsSharingAvailable.mockResolvedValueOnce(true);
    const deleteSpy = jest
      .spyOn(File.prototype, "delete")
      .mockImplementationOnce(() => {
        throw new Error("unlink failed");
      });

    await expect(exportBackupFile(db)).resolves.toMatchObject({
      fileName: expect.stringMatching(/^emdia-backup-.*\.json$/),
    });
    deleteSpy.mockRestore();

    const createSpy = jest
      .spyOn(File.prototype, "create")
      .mockImplementationOnce(() => {
        throw new Error("create failed");
      });
    await expect(
      exportBackupFile(db, new Date(2026, 10, 26, 23, 59, 59))
    ).rejects.toThrow("create failed");
    createSpy.mockRestore();
  });

  it("handles canceled/empty picker, reads and cleans cache copies, preserves non-cache and safety-backup URIs and enforces max size", async () => {
    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: true,
      assets: null,
    });
    expect(await pickBackupFile()).toBeNull();
    expect(mockGetDocumentAsync).toHaveBeenCalledWith({
      type: [
        "application/json",
        "text/json",
        "text/plain",
        "application/octet-stream",
      ],
      copyToCacheDirectory: true,
      multiple: false,
    });

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [],
    });
    expect(await pickBackupFile()).toBeNull();

    const cachedFile = new File(Paths.cache, "picked-backup.json");
    cachedFile.create({ intermediates: true, overwrite: true });
    cachedFile.write('{"app":"emdia"}');

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          name: "picked-backup.json",
          uri: cachedFile.uri,
          lastModified: 1,
        },
      ],
    });

    const pickedCache = await pickBackupFile();
    expect(pickedCache).toEqual({
      fileName: "picked-backup.json",
      content: '{"app":"emdia"}',
    });
    expect(cachedFile.exists).toBe(false);

    const safetyCachedFile = new File(
      new Directory(Paths.cache, "safety-backups"),
      "emdia-safety-20260501-081540.json"
    );
    safetyCachedFile.create({ intermediates: true, overwrite: true });
    safetyCachedFile.write('{"app":"emdia","safety":true}');

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          name: "emdia-safety-20260501-081540.json",
          uri: safetyCachedFile.uri,
          lastModified: 1,
        },
      ],
    });

    const pickedSafety = await pickBackupFile();
    expect(pickedSafety).toEqual({
      fileName: "emdia-safety-20260501-081540.json",
      content: '{"app":"emdia","safety":true}',
    });
    expect(safetyCachedFile.exists).toBe(true);

    const externalFile = new File("file:///external", "external-backup.json");
    externalFile.create({ intermediates: true, overwrite: true });
    externalFile.write('{"app":"emdia","external":true}');

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          name: "external-backup.json",
          uri: externalFile.uri,
          lastModified: 1,
        },
      ],
    });

    const pickedExternal = await pickBackupFile();
    expect(pickedExternal).toEqual({
      fileName: "external-backup.json",
      content: '{"app":"emdia","external":true}',
    });
    expect(externalFile.exists).toBe(true);

    const oversizedFile = new File(Paths.cache, "oversized.json");
    oversizedFile.create({ intermediates: true, overwrite: true });
    oversizedFile.write("{}");

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          name: "oversized.json",
          uri: oversizedFile.uri,
          size: MAX_BACKUP_FILE_SIZE_BYTES + 1,
          lastModified: 1,
        },
      ],
    });

    await expect(pickBackupFile()).rejects.toThrow(DatabaseError);
    expect(oversizedFile.exists).toBe(false);

    const oversizedByFileSize = new File(
      Paths.cache,
      "oversized-file-size.json"
    );
    oversizedByFileSize.create({ intermediates: true, overwrite: true });
    oversizedByFileSize.write("{}");
    const sizeSpy = jest
      .spyOn(File.prototype, "size", "get")
      .mockReturnValueOnce(MAX_BACKUP_FILE_SIZE_BYTES + 1);

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          name: "oversized-file-size.json",
          uri: oversizedByFileSize.uri,
          lastModified: 1,
        },
      ],
    });

    await expect(pickBackupFile()).rejects.toThrow(DatabaseError);
    expect(oversizedByFileSize.exists).toBe(false);
    sizeSpy.mockRestore();

    const unknownSizeFile = new File(
      Paths.cache,
      "unknown-size-multibyte.json"
    );
    unknownSizeFile.create({ intermediates: true, overwrite: true });
    unknownSizeFile.write("🚀".repeat(5 * 1024 * 1024 + 1));
    const unknownSizeSpy = jest
      .spyOn(File.prototype, "size", "get")
      .mockReturnValueOnce(undefined as unknown as number);

    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          name: "unknown-size-multibyte.json",
          uri: unknownSizeFile.uri,
          lastModified: 1,
        },
      ],
    });

    await expect(pickBackupFile()).rejects.toThrow(DatabaseError);
    expect(unknownSizeFile.exists).toBe(false);
    unknownSizeSpy.mockRestore();
  });

  async function readSafetyBackup(fileUri: string): Promise<string> {
    const keyHex = await SecureStore.getItemAsync(
      SAFETY_BACKUP_KEY_STORAGE_KEY
    );
    return decryptSafetyBackupJson(
      await new File(fileUri).text(),
      hexToBytes(keyHex!)
    );
  }

  function listSafetyDirectory(): string[] {
    return new Directory(Paths.document, "safety-backups")
      .list()
      .map((entry) => entry.name)
      .sort();
  }

  it("should write an encrypted safety backup that decrypts to the exported data", async () => {
    await db.runAsync(
      "UPDATE owners SET name = 'Maria Sigilosa' WHERE is_self = 1"
    );

    const result = await createSafetyBackupFile(
      db,
      new Date(2026, 4, 1, 8, 15, 40)
    );

    expect(result).toEqual({
      fileName: "emdia-safety-20260501-081540.json.enc",
      fileUri:
        "file:///documents/safety-backups/emdia-safety-20260501-081540.json.enc",
    });
    const raw = await new File(result.fileUri).text();
    expect(raw).not.toContain("Maria Sigilosa");
    expect(raw).not.toContain('"owners"');
    expect(JSON.parse(raw)).toMatchObject({
      format: SAFETY_BACKUP_FORMAT,
      version: SAFETY_BACKUP_VERSION,
    });
    const decrypted = JSON.parse(await readSafetyBackup(result.fileUri)) as {
      data: { owners: { name: string }[] };
    };
    expect(decrypted.data.owners.map((owner) => owner.name)).toContain(
      "Maria Sigilosa"
    );
  });

  it("should reuse the stored key and replace an invalid stored key", async () => {
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 10));
    const firstKey = await SecureStore.getItemAsync(
      SAFETY_BACKUP_KEY_STORAGE_KEY
    );
    expect(firstKey).toMatch(/^[0-9a-f]{64}$/);

    const second = await createSafetyBackupFile(
      db,
      new Date(2026, 4, 1, 8, 15, 20)
    );
    expect(await SecureStore.getItemAsync(SAFETY_BACKUP_KEY_STORAGE_KEY)).toBe(
      firstKey
    );
    await expect(readSafetyBackup(second.fileUri)).resolves.toContain(
      '"owners"'
    );

    await SecureStore.setItemAsync(SAFETY_BACKUP_KEY_STORAGE_KEY, "invalid");
    const third = await createSafetyBackupFile(
      db,
      new Date(2026, 4, 1, 8, 15, 30)
    );
    const replacedKey = await SecureStore.getItemAsync(
      SAFETY_BACKUP_KEY_STORAGE_KEY
    );
    expect(replacedKey).toMatch(/^[0-9a-f]{64}$/);
    expect(replacedKey).not.toBe(firstKey);
    await expect(readSafetyBackup(third.fileUri)).resolves.toContain(
      '"owners"'
    );
  });

  it("should delete legacy plaintext safety backups when creating a new one", async () => {
    const safetyDir = new Directory(Paths.document, "safety-backups");
    for (const name of [
      "emdia-safety-20250101-000000.json",
      "emdia-safety-20250102-000000.json",
    ]) {
      const legacy = new File(safetyDir, name);
      legacy.create();
      legacy.write('{"app":"emdia","data":{"owners":[]}}');
    }
    const unrelated = new File(safetyDir, "notes.txt");
    unrelated.create();
    unrelated.write("keep");

    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 40));

    expect(listSafetyDirectory()).toEqual([
      "emdia-safety-20260501-081540.json.enc",
      "notes.txt",
    ]);
  });

  it("should delete a partial encrypted safety backup when writing it fails", async () => {
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 10));
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 20));
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 30));
    const realCreate = File.prototype.create;
    const createSpy = jest
      .spyOn(File.prototype, "create")
      .mockImplementation(function (this: File, options) {
        realCreate.call(this, options);
        this.write = jest.fn(() => {
          throw new Error("disk full");
        }) as unknown as File["write"];
      });

    await expect(
      createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 40))
    ).rejects.toThrow("disk full");
    createSpy.mockRestore();

    expect(listSafetyDirectory()).toEqual([
      "emdia-safety-20260501-081510.json.enc",
      "emdia-safety-20260501-081520.json.enc",
      "emdia-safety-20260501-081530.json.enc",
    ]);
  });

  it("should purge legacy plaintext safety backups and keep encrypted ones", () => {
    const safetyDir = new Directory(Paths.document, "safety-backups");
    for (const name of [
      "emdia-safety-20240101-000000.json",
      "emdia-safety-20240101-000000.json.enc",
      "notes.txt",
    ]) {
      const file = new File(safetyDir, name);
      file.create();
      file.write("{}");
    }

    purgeLegacySafetyBackups();

    expect(listSafetyDirectory()).toEqual([
      "emdia-safety-20240101-000000.json.enc",
      "notes.txt",
    ]);
  });

  it("should do nothing when there is no safety backup directory", () => {
    purgeLegacySafetyBackups();

    expect(new Directory(Paths.document, "safety-backups").exists).toBe(false);
  });

  it("should warn without throwing when purging legacy safety backups fails", () => {
    const safetyDir = new Directory(Paths.document, "safety-backups");
    const legacy = new File(safetyDir, "emdia-safety-20240101-000000.json");
    legacy.create();
    legacy.write("{}");
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const existsSpy = jest
      .spyOn(Directory.prototype, "exists", "get")
      .mockImplementation(() => {
        throw new Error("io error");
      });

    expect(() => purgeLegacySafetyBackups()).not.toThrow();
    existsSpy.mockRestore();

    expect(warn).toHaveBeenCalledWith(
      "Não foi possível apagar as cópias de segurança antigas."
    );
    expect(legacy.exists).toBe(true);
    warn.mockRestore();
  });

  it("should keep only the 3 latest encrypted safety backups", async () => {
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 10));
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 20));
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 30));
    await createSafetyBackupFile(db, new Date(2026, 4, 1, 8, 15, 40));

    expect(listSafetyDirectory()).toEqual([
      "emdia-safety-20260501-081520.json.enc",
      "emdia-safety-20260501-081530.json.enc",
      "emdia-safety-20260501-081540.json.enc",
    ]);
  });

  it("should not write any safety backup when the export fails", async () => {
    const dbSpy = jest
      .spyOn(db, "getAllAsync")
      .mockRejectedValueOnce(new Error("disk full"));

    await expect(createSafetyBackupFile(db)).rejects.toThrow("disk full");
    expect(listSafetyDirectory()).toEqual([]);
    dbSpy.mockRestore();
  });

  it.each([
    ["reading", jest.mocked(SecureStore.getItemAsync)],
    ["saving", jest.mocked(SecureStore.setItemAsync)],
  ] as const)(
    "should not write any safety backup when SecureStore fails while %s the key",
    async (_case, secureStoreCall) => {
      const legacy = new File(
        new Directory(Paths.document, "safety-backups"),
        "emdia-safety-20250101-000000.json"
      );
      legacy.create();
      legacy.write("{}");
      secureStoreCall.mockRejectedValueOnce(new Error("keystore unavailable"));

      await expect(createSafetyBackupFile(db)).rejects.toThrow(
        "keystore unavailable"
      );
      expect(listSafetyDirectory()).toEqual([
        "emdia-safety-20250101-000000.json",
      ]);
    }
  );
});
