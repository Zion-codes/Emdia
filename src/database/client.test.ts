import * as Crypto from "expo-crypto";
import { Directory, File } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import {
  closeDatabase,
  consumeUnreadableDatabaseNotice,
  DATABASE_NAME,
  DB_ENCRYPTION_STATE_KEY,
  DB_KEY_STORAGE_KEY,
  formatPragmaKeySql,
  openDatabase,
  resetLocalDatabase,
} from "./client";
import {
  type DatabaseRecoveryErrorCode,
  isDatabaseRecoveryError,
} from "./errors";
import * as migrations from "./migrations";
import * as seed from "./seed";
import * as storage from "../shared/storage";

const VALID_TEST_KEY = "a".repeat(64);
const TEST_DB_DIR_URI = "file:///documents/SQLite";

function createMockDb(
  overrides: Partial<SQLite.SQLiteDatabase> = {}
): SQLite.SQLiteDatabase {
  const db = {
    execAsync: jest.fn().mockResolvedValue(undefined),
    getFirstAsync: jest.fn().mockResolvedValue({ count: 0 }),
    getAllAsync: jest.fn(async (sql: string) =>
      sql === "PRAGMA integrity_check;" ? [{ integrity_check: "ok" }] : []
    ),
    runAsync: jest.fn().mockResolvedValue({ changes: 0, lastInsertRowId: 0 }),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
      await task();
    }),
    withExclusiveTransactionAsync: jest.fn(
      async (task: (txn: SQLite.SQLiteDatabase) => Promise<void>) => {
        await task(db as unknown as SQLite.SQLiteDatabase);
      }
    ),
    closeAsync: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return db as unknown as SQLite.SQLiteDatabase;
}

const RECOVERY_PREPARE_KEY = "emdia_sqlite_recovery_prepare_v1";

function preparationRecord(
  backup: unknown,
  sidecars: unknown,
  hasTemporary: unknown
): string {
  return JSON.stringify({ backup, sidecars, hasTemporary });
}

async function expectRecoveryFailure(
  code: DatabaseRecoveryErrorCode,
  message: string
): Promise<void> {
  const error = await openDatabase().then(
    () => null,
    (failure: unknown) => failure
  );
  expect(isDatabaseRecoveryError(error)).toBe(true);
  expect(error).toMatchObject({
    code,
    message: expect.stringContaining(message),
  });
}

const DAY_MS = 86_400_000;
const PREVIOUS_KEY_PREFIX = "emdia_sqlite_previous_key_";

function unreadableName(time: number): string {
  return `${DATABASE_NAME}.unreadable-${new Date(time)
    .toISOString()
    .replace(/[:.]/g, "-")}`;
}

function listDiskNames(): string[] {
  return new Directory(TEST_DB_DIR_URI)
    .list()
    .map((entry) => entry.name)
    .sort();
}

function mockSuccessfulRecovery(onExport?: () => Promise<void>): void {
  const plainDb = createMockDb({
    getFirstAsync: jest
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ user_version: 0 }),
    runAsync: jest.fn(async () => {
      await onExport?.();
      seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
      return { changes: 0, lastInsertRowId: 0 };
    }),
  });
  jest
    .mocked(SQLite.openDatabaseAsync)
    .mockResolvedValueOnce(plainDb)
    .mockResolvedValueOnce(createMockDb());
}

function seedDiskDatabase(name: string, content = "sqlite-bytes"): File {
  const file = new File(TEST_DB_DIR_URI, name);
  file.create();
  file.write(content);
  return file;
}

describe("database client", () => {
  const originalDefaultDir = SQLite.defaultDatabaseDirectory;

  beforeEach(() => {
    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: "/documents/SQLite",
      configurable: true,
    });
    consumeUnreadableDatabaseNotice();
    // tests/setup.ts rejects implicit SQLite use; these unit tests drive the
    // client against an explicit fake connection instead.
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockImplementation(async () => createMockDb());
  });

  afterEach(async () => {
    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: originalDefaultDir,
      configurable: true,
    });
    consumeUnreadableDatabaseNotice();
    jest.restoreAllMocks();
    await closeDatabase();
  });

  it("opens fresh database with new SecureStore key, PRAGMA key first, validation, pragmas, migrations, and seed as singleton", async () => {
    const runMigrationsSpy = jest.spyOn(migrations, "runMigrations");
    const seedDatabaseSpy = jest.spyOn(seed, "seedDatabase");
    const getRandomBytesSpy = jest
      .spyOn(Crypto, "getRandomBytes")
      .mockReturnValue(new Uint8Array(32).fill(0xab));

    const db1 = await openDatabase();
    const db2 = await openDatabase();

    expect(db1).toBe(db2);
    expect(getRandomBytesSpy).toHaveBeenCalledWith(32);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      DB_KEY_STORAGE_KEY,
      "ab".repeat(32)
    );
    expect(SQLite.openDatabaseAsync).toHaveBeenCalledTimes(1);
    expect(SQLite.openDatabaseAsync).toHaveBeenCalledWith(DATABASE_NAME);

    const execCalls = jest.mocked(db1.execAsync).mock.calls;
    expect(execCalls[0][0]).toBe(`PRAGMA key = "x'${"ab".repeat(32)}'";`);
    expect(db1.getFirstAsync).toHaveBeenCalledWith(
      "SELECT count(*) AS count FROM sqlite_master;"
    );
    expect(execCalls[1][0]).toBe(
      "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;"
    );
    expect(runMigrationsSpy).toHaveBeenCalledTimes(1);
    expect(runMigrationsSpy).toHaveBeenCalledWith(db1);
    expect(seedDatabaseSpy).toHaveBeenCalledTimes(1);
    expect(seedDatabaseSpy).toHaveBeenCalledWith(db1);
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it("opens existing encrypted database using stored key from SecureStore", async () => {
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    seedDiskDatabase(DATABASE_NAME);
    jest.mocked(SecureStore.setItemAsync).mockClear();

    const db = await openDatabase();

    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(jest.mocked(db.execAsync).mock.calls[0][0]).toBe(
      `PRAGMA key = "x'${VALID_TEST_KEY}'";`
    );
    expect(db.getFirstAsync).toHaveBeenCalledWith(
      "SELECT count(*) AS count FROM sqlite_master;"
    );
  });

  it("validates hex key format in formatPragmaKeySql", () => {
    expect(formatPragmaKeySql(VALID_TEST_KEY)).toBe(
      `PRAGMA key = "x'${VALID_TEST_KEY}'";`
    );
    expect(() => formatPragmaKeySql("not-a-valid-key")).toThrow(
      "Chave de criptografia do banco inválida."
    );
  });

  it("handles file:// defaultDatabaseDirectory and missing defaultDatabaseDirectory", async () => {
    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: "file:///documents/SQLite/",
      configurable: true,
    });
    const db1 = await openDatabase();
    expect(db1).toBeDefined();
    await closeDatabase();

    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: undefined,
      configurable: true,
    });
    const db2 = await openDatabase();
    expect(db2).toBeDefined();
  });

  it("delegates withExclusiveTransactionAsync when databasePath is absent and uses keyed exclusive connection when databasePath is present", async () => {
    const fileDb = createMockDb({ databasePath: "/documents/SQLite/emdia.db" });
    const txnDb = createMockDb();
    const openMock = jest.mocked(SQLite.openDatabaseAsync);
    openMock.mockResolvedValueOnce(fileDb).mockResolvedValueOnce(txnDb);

    jest.spyOn(migrations, "runMigrations").mockResolvedValue(6);
    jest.spyOn(seed, "seedDatabase").mockResolvedValue(undefined);
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);

    const db = await openDatabase();
    const visited: SQLite.SQLiteDatabase[] = [];
    await db.withExclusiveTransactionAsync(async (txn) => {
      visited.push(txn);
      await txn.runAsync("INSERT INTO categories VALUES (?)", "1");
    });

    expect(visited).toEqual([txnDb]);
    expect(openMock).toHaveBeenNthCalledWith(2, DATABASE_NAME, {
      useNewConnection: true,
    });
    expect(jest.mocked(txnDb.execAsync).mock.calls).toEqual([
      [`PRAGMA key = "x'${VALID_TEST_KEY}'";`],
      ["PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;"],
      ["BEGIN IMMEDIATE;"],
      ["COMMIT;"],
    ]);
    expect(txnDb.closeAsync).toHaveBeenCalledTimes(1);

    const failingTxnDb = createMockDb();
    openMock.mockResolvedValueOnce(failingTxnDb);
    await expect(
      db.withExclusiveTransactionAsync(async () => {
        throw new Error("tx failure");
      })
    ).rejects.toThrow("tx failure");

    expect(jest.mocked(failingTxnDb.execAsync).mock.calls).toEqual([
      [`PRAGMA key = "x'${VALID_TEST_KEY}'";`],
      ["PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;"],
      ["BEGIN IMMEDIATE;"],
      ["ROLLBACK;"],
    ]);
    expect(failingTxnDb.closeAsync).toHaveBeenCalledTimes(1);
  });

  it("migrates an existing plaintext database once using sqlcipher_export and removes old plaintext backup after validation", async () => {
    seedDiskDatabase(DATABASE_NAME, "plaintext-sqlite-content");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal-content");

    jest
      .spyOn(Crypto, "getRandomBytes")
      .mockReturnValue(new Uint8Array(32).fill(0x11));

    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 5 })
        .mockResolvedValueOnce({ user_version: 6 }),
      runAsync: jest.fn(async (sql: string) => {
        if (sql.startsWith("ATTACH DATABASE")) {
          seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "encrypted-sqlite");
        }
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    const encryptedDb = createMockDb();

    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(encryptedDb);

    const db = await openDatabase();

    expect(db).toBe(encryptedDb);
    expect(plainDb.runAsync).toHaveBeenCalledWith(
      "ATTACH DATABASE ? AS enc KEY ?;",
      `/documents/SQLite/${DATABASE_NAME}.enc-tmp`,
      `x'${"11".repeat(32)}'`
    );
    expect(plainDb.execAsync).toHaveBeenCalledWith(
      "PRAGMA wal_checkpoint(TRUNCATE);"
    );
    expect(plainDb.execAsync).toHaveBeenCalledWith(
      "SELECT sqlcipher_export('enc');"
    );
    expect(plainDb.execAsync).toHaveBeenCalledWith(
      "PRAGMA enc.user_version = 6;"
    );
    expect(plainDb.execAsync).toHaveBeenCalledWith("DETACH DATABASE enc;");
    expect(plainDb.closeAsync).toHaveBeenCalledTimes(1);
    expect(encryptedDb.execAsync).toHaveBeenCalledWith(
      `PRAGMA key = "x'${"11".repeat(32)}'";`
    );
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "encrypted-sqlite"
    );
    expect(new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.enc-tmp`).exists).toBe(
      false
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBe(
      "11".repeat(32)
    );
    expect(await storage.getStored(DB_ENCRYPTION_STATE_KEY)).toBe("done");
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it("refaz a migração quando o original em texto puro sobreviveu à troca", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "cópia parcial");
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-10`, "dados antigos");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário parcial");
    seedDiskDatabase(DATABASE_NAME, "banco existente");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "banco existente"
        );
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(
        createMockDb({
          getFirstAsync: jest.fn().mockResolvedValue({ count: 3 }),
        })
      )
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado novo"
    );
    expect(
      new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-20`).exists
    ).toBe(false);
    expect(
      new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-10`).exists
    ).toBe(false);
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).not.toBeNull();
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  const unkeyedMainProbes: [string, Partial<SQLite.SQLiteDatabase>][] = [
    [
      "ilegível",
      {
        getFirstAsync: jest
          .fn()
          .mockRejectedValue(
            new Error("Error code 26: file is not a database")
          ),
      },
    ],
    ["vazio", { getFirstAsync: jest.fn().mockResolvedValue({ count: 0 }) }],
    ["sem resposta", { getFirstAsync: jest.fn().mockResolvedValue(null) }],
  ];

  it.each(unkeyedMainProbes)(
    "restaura o backup quando o principal está %s e a chave não foi gravada",
    async (_state, probe) => {
      jest.setSystemTime(20 + DAY_MS);
      const backup = `${DATABASE_NAME}.plain-bak-20`;
      seedDiskDatabase(backup, "original");
      seedDiskDatabase(DATABASE_NAME, "cifrado sem chave");
      seedDiskDatabase(`${DATABASE_NAME}-journal`, "journal cifrado");
      const probeDb = createMockDb(probe);
      const plainDb = createMockDb({
        getFirstAsync: jest
          .fn()
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ user_version: 0 }),
        runAsync: jest.fn(async () => {
          expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
            "original"
          );
          expect(
            new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-journal`).exists
          ).toBe(false);
          seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "novo cifrado");
          return { changes: 0, lastInsertRowId: 0 };
        }),
      });
      jest
        .mocked(SQLite.openDatabaseAsync)
        .mockResolvedValueOnce(probeDb)
        .mockResolvedValueOnce(plainDb)
        .mockResolvedValueOnce(createMockDb());
      await openDatabase();
      expect(probeDb.closeAsync).toHaveBeenCalled();
      expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
        "novo cifrado"
      );
      expect(
        await new File(
          TEST_DB_DIR_URI,
          `${DATABASE_NAME}.preserved-main-20`
        ).text()
      ).toBe("cifrado sem chave");
      expect(
        await new File(
          TEST_DB_DIR_URI,
          `${DATABASE_NAME}.preserved-main-20-journal`
        ).text()
      ).toBe("journal cifrado");
      expect(new File(TEST_DB_DIR_URI, backup).exists).toBe(false);
      expect(
        await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
      ).toBeNull();
      expect(consumeUnreadableDatabaseNotice()).toBe(false);
    }
  );

  it("coloca em quarentena o principal ilegível sem chave quando só existe o temporário", async () => {
    seedDiskDatabase(DATABASE_NAME, "banco ilegível");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp-wal`, "wal temporário");
    const unreadableProbe = (): SQLite.SQLiteDatabase =>
      createMockDb({
        getFirstAsync: jest
          .fn()
          .mockRejectedValue(
            new Error("Error code 26: file is not a database")
          ),
      });
    const freshDb = createMockDb();
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(unreadableProbe())
      .mockResolvedValueOnce(unreadableProbe())
      .mockResolvedValueOnce(freshDb);

    const db = await openDatabase();

    expect(db).toBe(freshDb);
    expect(consumeUnreadableDatabaseNotice()).toBe(true);
    const names = new Directory(TEST_DB_DIR_URI)
      .list()
      .map((entry) => entry.name);
    expect(
      names.some((name) => name.startsWith(`${DATABASE_NAME}.enc-tmp`))
    ).toBe(false);
    const quarantined = names.find((name) =>
      /^emdia\.db\.unreadable-[^/]+$/.test(name)
    );
    expect(await new File(TEST_DB_DIR_URI, quarantined!).text()).toBe(
      "banco ilegível"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).not.toBeNull();
  });

  it("não altera arquivos sem chave quando o principal é ilegível e resta auxiliar de backup órfão", async () => {
    seedDiskDatabase(DATABASE_NAME, "banco ilegível");
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20-wal`, "wal do backup");
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(
      createMockDb({
        getFirstAsync: jest
          .fn()
          .mockRejectedValue(
            new Error("Error code 26: file is not a database")
          ),
      })
    );

    await expectRecoveryFailure("RECOVERY_PENDING", "backup de migração");

    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "banco ilegível"
    );
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.plain-bak-20-wal`
      ).text()
    ).toBe("wal do backup");
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it.each([
    "Error code 11: database disk image is malformed",
    "Error code 11: malformed database schema (x)",
  ])(
    "restaura o backup quando a sondagem do principal em texto puro falha com %s",
    async (message) => {
      jest.setSystemTime(20 + DAY_MS);
      const backup = `${DATABASE_NAME}.plain-bak-20`;
      seedDiskDatabase(backup, "original completo");
      seedDiskDatabase(DATABASE_NAME, "original trunc");
      const probeDb = createMockDb({
        getFirstAsync: jest.fn().mockRejectedValue(new Error(message)),
      });
      const plainDb = createMockDb({
        getFirstAsync: jest
          .fn()
          .mockResolvedValueOnce({ count: 1 })
          .mockResolvedValueOnce({ user_version: 0 }),
        runAsync: jest.fn(async () => {
          expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
            "original completo"
          );
          seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "novo cifrado");
          return { changes: 0, lastInsertRowId: 0 };
        }),
      });
      jest
        .mocked(SQLite.openDatabaseAsync)
        .mockResolvedValueOnce(probeDb)
        .mockResolvedValueOnce(plainDb)
        .mockResolvedValueOnce(createMockDb());

      await openDatabase();

      expect(probeDb.closeAsync).toHaveBeenCalledTimes(1);
      expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
        "novo cifrado"
      );
      expect(
        await new File(
          TEST_DB_DIR_URI,
          `${DATABASE_NAME}.preserved-main-20`
        ).text()
      ).toBe("original trunc");
      expect(
        new Directory(TEST_DB_DIR_URI)
          .list()
          .some((entry) => entry.name.includes(".plain-bak-"))
      ).toBe(false);
      expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).not.toBeNull();
      expect(
        await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
      ).toBeNull();
      expect(consumeUnreadableDatabaseNotice()).toBe(false);
    }
  );

  it.each([
    "Error code 5: database is locked",
    "Error code 5: database is busy",
    "Error code 10: disk I/O error",
    "Error code 14: unable to open database file",
  ])(
    "não move arquivos quando a sondagem do principal falha com %s",
    async (message) => {
      const backup = `${DATABASE_NAME}.plain-bak-20`;
      seedDiskDatabase(backup, "original");
      seedDiskDatabase(DATABASE_NAME, "texto puro");
      const probeDb = createMockDb({
        getFirstAsync: jest.fn().mockRejectedValue(new Error(message)),
      });
      jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(probeDb);

      await expect(openDatabase()).rejects.toThrow(message);

      expect(probeDb.closeAsync).toHaveBeenCalledTimes(1);
      expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
        "texto puro"
      );
      expect(await new File(TEST_DB_DIR_URI, backup).text()).toBe("original");
      expect(
        new Directory(TEST_DB_DIR_URI)
          .list()
          .some((entry) => entry.name.includes(".preserved-main-"))
      ).toBe(false);
      expect(consumeUnreadableDatabaseNotice()).toBe(false);
    }
  );

  it("restaura o backup quando a migração consta concluída mas a chave não foi gravada", async () => {
    jest.setSystemTime(20 + DAY_MS);
    await storage.setStored(DB_ENCRYPTION_STATE_KEY, "done");
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(DATABASE_NAME, "cifrado sem chave");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário cifrado");
    const probeDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockRejectedValue(new Error("Error code 26: file is not a database")),
    });
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "original"
        );
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20`
          ).text()
        ).toBe("temporário cifrado");
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "novo cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(probeDb)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());

    await openDatabase();

    expect(plainDb.runAsync).toHaveBeenCalled();
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "novo cifrado"
    );
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.preserved-main-20`
      ).text()
    ).toBe("cifrado sem chave");
    expect(
      new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.preserved-enc-20`).exists
    ).toBe(false);
    expect(new File(TEST_DB_DIR_URI, backup).exists).toBe(false);
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).not.toBeNull();
    expect(
      await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
    ).toBeNull();
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it("refaz a migração quando consta concluída mas o principal ainda é texto puro", async () => {
    await storage.setStored(DB_ENCRYPTION_STATE_KEY, "done");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário parcial");
    seedDiskDatabase(DATABASE_NAME, "banco em texto puro");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(
        createMockDb({
          getFirstAsync: jest.fn().mockResolvedValue({ count: 2 }),
        })
      )
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());

    await openDatabase();

    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado novo"
    );
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  const leftoversWithoutBackup: [string, string[]][] = [
    [
      "só temporários",
      [`${DATABASE_NAME}.enc-tmp`, `${DATABASE_NAME}.enc-tmp-wal`],
    ],
    [
      "temporário e auxiliar de backup órfão",
      [`${DATABASE_NAME}.enc-tmp`, `${DATABASE_NAME}.plain-bak-20-wal`],
    ],
    ["auxiliar de backup órfão", [`${DATABASE_NAME}.plain-bak-20-wal`]],
  ];

  it.each(leftoversWithoutBackup)(
    "coloca em quarentena o banco concluído sem chave e sem backup completo: %s",
    async (_case, leftovers) => {
      await storage.setStored(DB_ENCRYPTION_STATE_KEY, "done");
      seedDiskDatabase(DATABASE_NAME, "cifrado sem chave");
      for (const name of leftovers) seedDiskDatabase(name, "resto");
      const probeDb = createMockDb({
        getFirstAsync: jest
          .fn()
          .mockRejectedValue(
            new Error("Error code 26: file is not a database")
          ),
      });
      const freshDb = createMockDb();
      jest
        .mocked(SQLite.openDatabaseAsync)
        .mockResolvedValueOnce(probeDb)
        .mockResolvedValueOnce(freshDb);

      const db = await openDatabase();

      expect(db).toBe(freshDb);
      expect(consumeUnreadableDatabaseNotice()).toBe(true);
      const names = new Directory(TEST_DB_DIR_URI)
        .list()
        .map((entry) => entry.name);
      expect(
        names.some((name) => name.startsWith(`${DATABASE_NAME}.enc-tmp`))
      ).toBe(false);
      const quarantined = names.find((name) =>
        /^emdia\.db\.unreadable-[^/]+$/.test(name)
      );
      expect(await new File(TEST_DB_DIR_URI, quarantined!).text()).toBe(
        "cifrado sem chave"
      );
      expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).not.toBeNull();
    }
  );

  it("mantém o banco aberto se a limpeza dos backups falhar", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    const realDelete = File.prototype.delete;
    jest.spyOn(File.prototype, "delete").mockImplementation(function (
      this: File
    ) {
      if (this.name === backup) throw new Error("exclusão falhou");
      realDelete.call(this);
    });
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await expect(openDatabase()).resolves.toBeDefined();
    expect(await new File(TEST_DB_DIR_URI, backup).text()).toBe("original");
    expect(
      await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
    ).toBeNull();

    jest.mocked(File.prototype.delete).mockRestore();
    await closeDatabase();
    await openDatabase();
    expect(new File(TEST_DB_DIR_URI, backup).exists).toBe(false);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado"
    );
  });

  it("recupera o backup mais recente quando não há banco nem arquivos temporários", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-10`, "dados antigos");
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "dados recentes");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "dados recentes"
        );
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "banco cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(
      new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-10`).exists
    ).toBe(false);
    expect(
      new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-20`).exists
    ).toBe(false);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "banco cifrado"
    );
    expect(
      await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
    ).toBeNull();
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it("repete a restauração depois de interrupção com banco e temporário parciais", async () => {
    const backupName = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backupName, "dados recuperáveis");
    seedDiskDatabase(DATABASE_NAME, "arquivo parcial");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal parcial");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário parcial");
    await SecureStore.setItemAsync("emdia_sqlite_recovery_v1", backupName);
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "dados recuperáveis"
        );
        expect(new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).exists).toBe(
          false
        );
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado correto");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(new File(TEST_DB_DIR_URI, backupName).exists).toBe(false);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado correto"
    );
  });

  it("não modifica arquivos quando falha a gravação do marcador de recuperação", async () => {
    const backupName = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backupName, "dados recuperáveis");
    jest
      .mocked(SecureStore.setItemAsync)
      .mockRejectedValueOnce(new Error("SecureStore indisponível"));
    await expect(openDatabase()).rejects.toThrow("SecureStore indisponível");
    expect(await new File(TEST_DB_DIR_URI, backupName).text()).toBe(
      "dados recuperáveis"
    );
    expect(new File(TEST_DB_DIR_URI, DATABASE_NAME).exists).toBe(false);
  });

  it("preserva o backup se a leitura do banco recuperado falhar", async () => {
    const backupName = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backupName, "backup ilegível");
    const unreadable = new Error("Error code 26: file is not a database");
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(
      createMockDb({
        getFirstAsync: jest.fn().mockRejectedValueOnce(unreadable),
      })
    );
    const error = await openDatabase().then(
      () => null,
      (failure: unknown) => failure
    );
    expect(isDatabaseRecoveryError(error)).toBe(true);
    expect(error).toMatchObject({
      code: "BACKUP_UNREADABLE",
      message: "O backup de migração não pôde ser aberto.",
      cause: unreadable,
    });
    expect(await new File(TEST_DB_DIR_URI, backupName).text()).toBe(
      "backup ilegível"
    );
    expect(await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")).toBe(
      backupName
    );
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it("mantém backup e marcador quando a leitura do banco recuperado falha por erro transitório", async () => {
    const backupName = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backupName, "dados recuperáveis");
    const recoveredDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockRejectedValueOnce(new Error("Error code 5: database is locked")),
    });
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(recoveredDb);

    const error = await openDatabase().then(
      () => null,
      (failure: unknown) => failure
    );

    expect(isDatabaseRecoveryError(error)).toBe(false);
    expect(error).toEqual(new Error("Error code 5: database is locked"));
    expect(recoveredDb.closeAsync).toHaveBeenCalledTimes(1);
    expect(await new File(TEST_DB_DIR_URI, backupName).text()).toBe(
      "dados recuperáveis"
    );
    expect(await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")).toBe(
      backupName
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it("não coloca em quarentena o banco sem chave quando a leitura falha por erro transitório", async () => {
    seedDiskDatabase(DATABASE_NAME, "texto puro");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal em texto puro");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockRejectedValueOnce(new Error("Error code 10: disk I/O error")),
    });
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(plainDb);

    await expect(openDatabase()).rejects.toThrow(
      "Error code 10: disk I/O error"
    );

    expect(plainDb.closeAsync).toHaveBeenCalledTimes(1);
    expect(
      new Directory(TEST_DB_DIR_URI)
        .list()
        .map((entry) => entry.name)
        .sort()
    ).toEqual([DATABASE_NAME, `${DATABASE_NAME}-wal`]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "texto puro"
    );
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "wal em texto puro"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();
    expect(await storage.getStored(DB_ENCRYPTION_STATE_KEY)).toBeNull();
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it.each([
    "Error code 11: database disk image is malformed",
    "Error code 11: malformed database schema (x)",
  ])(
    "coloca em quarentena o banco sem chave quando a leitura falha com %s",
    async (message) => {
      seedDiskDatabase(DATABASE_NAME, "banco corrompido");
      const corruptDb = createMockDb({
        getFirstAsync: jest.fn().mockRejectedValueOnce(new Error(message)),
      });
      const freshDb = createMockDb();
      jest
        .mocked(SQLite.openDatabaseAsync)
        .mockResolvedValueOnce(corruptDb)
        .mockResolvedValueOnce(freshDb);

      const db = await openDatabase();

      expect(db).toBe(freshDb);
      expect(corruptDb.closeAsync).toHaveBeenCalledTimes(1);
      const quarantined = new Directory(TEST_DB_DIR_URI)
        .list()
        .map((entry) => entry.name)
        .find((name) => /^emdia\.db\.unreadable-[^/]+$/.test(name));
      expect(await new File(TEST_DB_DIR_URI, quarantined!).text()).toBe(
        "banco corrompido"
      );
      expect(consumeUnreadableDatabaseNotice()).toBe(true);
    }
  );

  it("guarda a chave anterior antes de iniciar a recuperação", async () => {
    const backupName = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backupName, "original");
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(
          await SecureStore.getItemAsync("emdia_sqlite_previous_key_20")
        ).toBe(VALID_TEST_KEY);
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(plainDb.runAsync).toHaveBeenCalled();
    expect(
      await SecureStore.getItemAsync("emdia_sqlite_previous_key_20")
    ).toBeNull();
  });

  it("reutiliza a mesma chave já preservada ao repetir a tentativa", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    await SecureStore.setItemAsync(
      "emdia_sqlite_previous_key_20",
      VALID_TEST_KEY
    );
    jest
      .mocked(SecureStore.setItemAsync)
      .mockRejectedValueOnce(new Error("marcador indisponível"));
    await expect(openDatabase()).rejects.toThrow("marcador indisponível");
    expect(await SecureStore.getItemAsync("emdia_sqlite_previous_key_20")).toBe(
      VALID_TEST_KEY
    );
  });

  it("não sobrescreve uma chave de recuperação anterior", async () => {
    const backupName = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backupName, "original");
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    await SecureStore.setItemAsync(
      "emdia_sqlite_previous_key_20",
      "b".repeat(64)
    );
    await expectRecoveryFailure(
      "RECOVERY_KEY_CONFLICT",
      "Já existe uma chave de recuperação diferente."
    );
    expect(await SecureStore.getItemAsync("emdia_sqlite_previous_key_20")).toBe(
      "b".repeat(64)
    );
    expect(await new File(TEST_DB_DIR_URI, backupName).text()).toBe("original");
  });

  it.each(["../outro", `${DATABASE_NAME}.plain-bak-20`])(
    "recusa marcador inválido ou sem backup: %s",
    async (marker) => {
      await SecureStore.setItemAsync("emdia_sqlite_recovery_v1", marker);
      seedDiskDatabase(DATABASE_NAME, "arquivo existente");
      await expectRecoveryFailure(
        "BACKUP_UNAVAILABLE",
        "Backup de recuperação indisponível."
      );
      expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
        "arquivo existente"
      );
    }
  );

  it("mantém o marcador e fecha a conexão quando SecureStore falha ao concluir", async () => {
    const backupName = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backupName, "original");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    const encryptedDb = createMockDb();
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(encryptedDb);
    jest
      .mocked(SecureStore.deleteItemAsync)
      .mockRejectedValueOnce(new Error("SecureStore indisponível"));
    await expect(openDatabase()).rejects.toThrow("SecureStore indisponível");
    expect(encryptedDb.closeAsync).toHaveBeenCalled();
    expect(await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")).toBe(
      backupName
    );
    expect(await new File(TEST_DB_DIR_URI, backupName).text()).toBe("original");
  });

  it("não abre outro banco quando há recuperação pendente sem diretório", async () => {
    await SecureStore.setItemAsync(
      "emdia_sqlite_recovery_v1",
      `${DATABASE_NAME}.plain-bak-20`
    );
    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: undefined,
      configurable: true,
    });
    await expectRecoveryFailure(
      "DIRECTORY_UNAVAILABLE",
      "Diretório do banco indisponível durante a recuperação."
    );
    expect(SQLite.openDatabaseAsync).not.toHaveBeenCalled();
  });

  it("repete o arquivamento após falha ao copiar temporário", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário íntegro");
    const copySpy = jest
      .spyOn(File.prototype, "copySync")
      .mockImplementationOnce(() => {
        throw new Error("cópia interrompida");
      });
    await expect(openDatabase()).rejects.toThrow("cópia interrompida");
    expect(
      JSON.parse(
        (await SecureStore.getItemAsync(RECOVERY_PREPARE_KEY)) as string
      )
    ).toEqual({ backup, sidecars: [], hasTemporary: true });
    expect(
      await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.enc-tmp`).text()
    ).toBe("temporário íntegro");
    copySpy.mockRestore();
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "original"
        );
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20`
          ).text()
        ).toBe("temporário íntegro");
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(plainDb.runAsync).toHaveBeenCalled();
    expect(listDiskNames()).toEqual([DATABASE_NAME]);
  });

  it("retoma o arquivamento do temporário interrompido", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário íntegro");
    seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-20`, "cópia parcial");
    await SecureStore.setItemAsync(
      RECOVERY_PREPARE_KEY,
      preparationRecord(backup, [], true)
    );
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20`
          ).text()
        ).toBe("temporário íntegro");
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "original"
        );
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(new File(TEST_DB_DIR_URI, backup).exists).toBe(false);
  });

  const inconsistentPreparations: [
    string,
    boolean,
    DatabaseRecoveryErrorCode,
    string,
  ][] = [
    [
      "../inválido",
      false,
      "PREPARATION_INVALID",
      "Preparação de recuperação inválida.",
    ],
    [
      `${DATABASE_NAME}.plain-bak-20`,
      false,
      "TEMPORARY_FILE_UNAVAILABLE",
      "Arquivo temporário de recuperação indisponível.",
    ],
    [
      `${DATABASE_NAME}.plain-bak-20`,
      true,
      "PREPARATION_CONFLICT",
      "Banco alterado durante a preparação da recuperação.",
    ],
  ];

  it.each(inconsistentPreparations)(
    "preserva dados com preparação inconsistente: %s",
    async (backup, active, code, message) => {
      seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
      if (active) seedDiskDatabase(DATABASE_NAME, "banco existente");
      await SecureStore.setItemAsync(
        RECOVERY_PREPARE_KEY,
        preparationRecord(backup, [], true)
      );
      await expectRecoveryFailure(code, message);
      expect(
        await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-20`).text()
      ).toBe("original");
    }
  );

  it("não substitui cópia temporária preservada anterior", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário");
    seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-20`, "arquivo anterior");
    await expectRecoveryFailure(
      "ARCHIVE_CONFLICT",
      "Arquivo temporário preservado já existe."
    );
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.preserved-enc-20`
      ).text()
    ).toBe("arquivo anterior");
  });

  it("não inicia sem diretório durante preparação", async () => {
    await SecureStore.setItemAsync(
      RECOVERY_PREPARE_KEY,
      preparationRecord(`${DATABASE_NAME}.plain-bak-20`, [], true)
    );
    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: undefined,
      configurable: true,
    });
    await expectRecoveryFailure(
      "DIRECTORY_UNAVAILABLE",
      "Diretório do banco indisponível durante a recuperação."
    );
  });

  it("preserva o banco temporário ao recuperar o original", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "dados anteriores");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "dados temporários");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp-wal`, "wal temporário");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20`
          ).text()
        ).toBe("dados temporários");
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20-wal`
          ).text()
        ).toBe("wal temporário");
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(plainDb.runAsync).toHaveBeenCalled();
    expect(listDiskNames()).toEqual([DATABASE_NAME]);
    expect(await SecureStore.getItemAsync(RECOVERY_PREPARE_KEY)).toBeNull();
  });

  it("recupera o banco e o WAL divididos entre nomes após interrupção", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "banco original");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "registros no wal");
    seedDiskDatabase(`${DATABASE_NAME}-shm`, "estado shm");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado temporário");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "banco original"
        );
        expect(
          await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()
        ).toBe("registros no wal");
        expect(
          await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-shm`).text()
        ).toBe("estado shm");
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20`
          ).text()
        ).toBe("cifrado temporário");
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "novo cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(new File(TEST_DB_DIR_URI, `${backup}-wal`).exists).toBe(false);
    expect(new File(TEST_DB_DIR_URI, `${backup}-shm`).exists).toBe(false);
  });

  it("repete a cópia do WAL após interrupção sem perder dados", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal íntegro");
    const copySpy = jest
      .spyOn(File.prototype, "copySync")
      .mockImplementationOnce(() => {
        throw new Error("cópia interrompida");
      });
    await expect(openDatabase()).rejects.toThrow("cópia interrompida");
    expect(
      JSON.parse(
        (await SecureStore.getItemAsync(RECOVERY_PREPARE_KEY)) as string
      )
    ).toEqual({ backup, sidecars: ["-wal"], hasTemporary: false });
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "wal íntegro"
    );
    copySpy.mockRestore();
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(
          await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()
        ).toBe("wal íntegro");
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(new File(TEST_DB_DIR_URI, `${backup}-wal`).exists).toBe(false);
  });

  const invalidPreparation: [DatabaseRecoveryErrorCode, string] = [
    "PREPARATION_INVALID",
    "Preparação de recuperação inválida.",
  ];
  const plainBackup = `${DATABASE_NAME}.plain-bak-20`;
  const inconsistentSidecarPreparations: [
    string,
    string,
    [DatabaseRecoveryErrorCode, string],
  ][] = [
    ["JSON inválido", "aux|", invalidPreparation],
    ["registro nulo", "null", invalidPreparation],
    ["registro numérico", "1", invalidPreparation],
    ["backup ausente", JSON.stringify({ sidecars: [] }), invalidPreparation],
    [
      "auxiliares fora de lista",
      preparationRecord(plainBackup, "-wal", false),
      invalidPreparation,
    ],
    [
      "sufixo desconhecido",
      preparationRecord(plainBackup, ["-wal", "-foo"], false),
      invalidPreparation,
    ],
    [
      "temporário sem booleano",
      preparationRecord(plainBackup, ["-wal"], "x"),
      invalidPreparation,
    ],
    [
      "backup fora do padrão",
      preparationRecord(`${plainBackup}-wal`, ["-wal"], false),
      invalidPreparation,
    ],
    [
      "temporário ausente",
      preparationRecord(plainBackup, ["-wal"], true),
      [
        "TEMPORARY_FILE_UNAVAILABLE",
        "Arquivo temporário de recuperação indisponível.",
      ],
    ],
    [
      "auxiliar registrado ausente",
      preparationRecord(plainBackup, ["-wal", "-shm"], false),
      [
        "SIDECARS_UNAVAILABLE",
        "Arquivos auxiliares de recuperação indisponíveis.",
      ],
    ],
    [
      "auxiliar não registrado",
      preparationRecord(plainBackup, ["-shm"], false),
      [
        "PREPARATION_CONFLICT",
        "Banco alterado durante a preparação da recuperação.",
      ],
    ],
  ];

  it.each(inconsistentSidecarPreparations)(
    "preserva WAL quando o registro de preparação é inconsistente: %s",
    async (_case, record, [code, message]) => {
      seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
      seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal íntegro");
      await SecureStore.setItemAsync(RECOVERY_PREPARE_KEY, record);
      await expectRecoveryFailure(code, message);
      expect(
        await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()
      ).toBe("wal íntegro");
    }
  );

  it("não mistura WAL novo com preparação antiga de temporário", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal íntegro");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário");
    await SecureStore.setItemAsync(
      RECOVERY_PREPARE_KEY,
      preparationRecord(backup, [], true)
    );
    await expectRecoveryFailure(
      "PREPARATION_CONFLICT",
      "Banco alterado durante a preparação da recuperação."
    );
  });

  it("não mistura temporário novo com preparação registrada sem temporário", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal íntegro");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário novo");
    await SecureStore.setItemAsync(
      RECOVERY_PREPARE_KEY,
      preparationRecord(backup, ["-wal"], false)
    );
    await expectRecoveryFailure(
      "PREPARATION_CONFLICT",
      "Banco alterado durante a preparação da recuperação."
    );
    expect(
      await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.enc-tmp`).text()
    ).toBe("temporário novo");
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "wal íntegro"
    );
  });

  it("retoma preparação com WAL e temporário após interrupção", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal íntegro");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário íntegro");
    await SecureStore.setItemAsync(
      RECOVERY_PREPARE_KEY,
      preparationRecord(backup, ["-wal"], true)
    );
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(
          await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()
        ).toBe("wal íntegro");
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20`
          ).text()
        ).toBe("temporário íntegro");
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "novo cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(plainDb.runAsync).toHaveBeenCalled();
    expect(listDiskNames()).toEqual([DATABASE_NAME]);
  });

  it("preserva versões conflitantes de WAL", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${backup}-wal`, "wal do backup");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "outro wal");
    await expectRecoveryFailure(
      "BACKUP_SIDECAR_CONFLICT",
      "Arquivos auxiliares conflitantes no backup."
    );
    expect(await new File(TEST_DB_DIR_URI, `${backup}-wal`).text()).toBe(
      "wal do backup"
    );
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "outro wal"
    );
  });

  it("trata como conflito o WAL sem MD5 disponível", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${backup}-wal`, "mesmo wal");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "mesmo wal");
    const infoSpy = jest
      .spyOn(File.prototype, "info")
      .mockReturnValue({ exists: true });
    await expectRecoveryFailure(
      "BACKUP_SIDECAR_CONFLICT",
      "Arquivos auxiliares conflitantes no backup."
    );
    expect(infoSpy).toHaveBeenCalledWith({ md5: true });
    expect(await new File(TEST_DB_DIR_URI, `${backup}-wal`).text()).toBe(
      "mesmo wal"
    );
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "mesmo wal"
    );
    expect(await SecureStore.getItemAsync(RECOVERY_PREPARE_KEY)).toBeNull();
  });

  it("não cria banco se existe apenas WAL órfão", async () => {
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal órfão");
    await expectRecoveryFailure(
      "RECOVERY_PENDING",
      "Há um backup de migração aguardando recuperação."
    );
    expect(SQLite.openDatabaseAsync).not.toHaveBeenCalled();
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "wal órfão"
    );
  });

  it("preserva arquivos auxiliares órfãos de uma troca interrompida", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20-wal`, "dados no WAL");
    await expectRecoveryFailure(
      "RECOVERY_PENDING",
      "Há um backup de migração aguardando recuperação."
    );
    expect(SQLite.openDatabaseAsync).not.toHaveBeenCalled();
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.plain-bak-20-wal`
      ).text()
    ).toBe("dados no WAL");
  });

  it("não cria banco vazio se só existe o arquivo temporário", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "dados temporários");
    await expectRecoveryFailure(
      "RECOVERY_PENDING",
      "Há um backup de migração aguardando recuperação."
    );
    expect(SQLite.openDatabaseAsync).not.toHaveBeenCalled();
    expect(
      await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.enc-tmp`).text()
    ).toBe("dados temporários");
  });

  const pendingLeftoversWithStoredKey: [string, string][] = [
    ["backup recuperável", `${DATABASE_NAME}.plain-bak-20`],
    ["temporário restante", `${DATABASE_NAME}.enc-tmp`],
  ];

  it.each(pendingLeftoversWithStoredKey)(
    "não coloca em quarentena um banco ilegível com chave quando há %s",
    async (_case, leftover) => {
      seedDiskDatabase(leftover, "dados anteriores");
      seedDiskDatabase(DATABASE_NAME, "dados cifrados");
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      const failure = new Error("abertura falhou");
      jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(
        createMockDb({
          getFirstAsync: jest.fn().mockRejectedValueOnce(failure),
        })
      );

      const error = await openDatabase().then(
        () => null,
        (rejection: unknown) => rejection
      );

      expect(isDatabaseRecoveryError(error)).toBe(true);
      expect(error).toMatchObject({
        code: "RECOVERY_PENDING",
        message: expect.stringContaining("chave gravada"),
        cause: failure,
      });
      expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
        "dados cifrados"
      );
      expect(await new File(TEST_DB_DIR_URI, leftover).text()).toBe(
        "dados anteriores"
      );
      expect(consumeUnreadableDatabaseNotice()).toBe(false);
    }
  );

  it("remove temporário e backups restantes ao abrir com a chave gravada", async () => {
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    seedDiskDatabase(DATABASE_NAME, "cifrado");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário antigo");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp-wal`, "wal temporário");
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");

    await openDatabase();

    expect(
      new Directory(TEST_DB_DIR_URI).list().map((entry) => entry.name)
    ).toEqual([DATABASE_NAME]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado"
    );
  });

  it("continua apagando os outros backups quando a exclusão de um falha", async () => {
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    seedDiskDatabase(DATABASE_NAME, "cifrado");
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-10`, "antigo");
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "recente");
    const realDelete = File.prototype.delete;
    jest.spyOn(File.prototype, "delete").mockImplementation(function (
      this: File
    ) {
      if (this.name === `${DATABASE_NAME}.plain-bak-10`) {
        throw new Error("exclusão falhou");
      }
      realDelete.call(this);
    });

    await expect(openDatabase()).resolves.toBeDefined();

    expect(
      await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-10`).text()
    ).toBe("antigo");
    expect(
      new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-20`).exists
    ).toBe(false);
  });

  it("abre o banco quando a listagem para limpeza dos backups falha", async () => {
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    seedDiskDatabase(DATABASE_NAME, "cifrado");
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
    const fileSystem =
      jest.requireMock<typeof import("expo-file-system")>("expo-file-system");
    const RealDirectory = Directory;
    let created = 0;
    jest
      .spyOn(fileSystem, "Directory")
      .mockImplementation(
        (...args: ConstructorParameters<typeof Directory>) => {
          const directory = new RealDirectory(...args);
          created += 1;
          if (created > 1) {
            directory.list = () => {
              throw new Error("listagem falhou");
            };
          }
          return directory;
        }
      );

    await expect(openDatabase()).resolves.toBeDefined();

    expect(
      await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-20`).text()
    ).toBe("original");
  });

  const orphanMarkers: [string, boolean, boolean, string | null][] = [
    ["só marcador", true, false, null],
    ["só preparação", false, true, null],
    ["marcador e preparação", true, true, null],
    ["marcador e preparação com chave válida", true, true, VALID_TEST_KEY],
  ];

  it.each(orphanMarkers)(
    "descarta marcadores órfãos com diretório vazio: %s",
    async (_case, hasMarker, hasPreparation, storedKey) => {
      const backup = `${DATABASE_NAME}.plain-bak-20`;
      if (hasMarker) {
        await SecureStore.setItemAsync("emdia_sqlite_recovery_v1", backup);
      }
      if (hasPreparation) {
        await SecureStore.setItemAsync(
          RECOVERY_PREPARE_KEY,
          preparationRecord(backup, ["-wal"], true)
        );
      }
      if (storedKey !== null) {
        await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, storedKey);
      }

      const db = await openDatabase();

      expect(db).toBeDefined();
      expect(
        await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
      ).toBeNull();
      expect(await SecureStore.getItemAsync(RECOVERY_PREPARE_KEY)).toBeNull();
      const key = await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY);
      expect(key).not.toBeNull();
      expect(jest.mocked(db.execAsync).mock.calls[0][0]).toBe(
        `PRAGMA key = "x'${key}'";`
      );
      if (storedKey !== null) expect(key).toBe(storedKey);
      expect(consumeUnreadableDatabaseNotice()).toBe(false);
    }
  );

  it("mantém o marcador quando ainda existe arquivo de recuperação", async () => {
    await SecureStore.setItemAsync(
      "emdia_sqlite_recovery_v1",
      `${DATABASE_NAME}.plain-bak-20`
    );
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-30-wal`, "wal do backup");

    await expectRecoveryFailure(
      "BACKUP_UNAVAILABLE",
      "Backup de recuperação indisponível."
    );

    expect(await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")).toBe(
      `${DATABASE_NAME}.plain-bak-20`
    );
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.plain-bak-30-wal`
      ).text()
    ).toBe("wal do backup");
  });

  it("não substitui um backup que surgiu antes da troca", async () => {
    seedDiskDatabase(DATABASE_NAME, "original");
    const backupName = `${DATABASE_NAME}.plain-bak-${Date.now()}`;
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado");
        seedDiskDatabase(backupName, "backup anterior");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(plainDb);

    await expect(openDatabase()).rejects.toThrow("Destination exists");
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "original"
    );
    expect(await new File(TEST_DB_DIR_URI, backupName).text()).toBe(
      "backup anterior"
    );
  });

  function plaintextSourceDb(encryptedContent: string): SQLite.SQLiteDatabase {
    return createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, encryptedContent);
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
  }

  function directoryNames(): string[] {
    return new Directory(TEST_DB_DIR_URI)
      .list()
      .map((entry) => entry.name)
      .sort();
  }

  it("não acumula backups após falhas repetidas de integridade", async () => {
    seedDiskDatabase(DATABASE_NAME, "dados originais");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      jest
        .mocked(SQLite.openDatabaseAsync)
        .mockResolvedValueOnce(plaintextSourceDb("cifrado corrompido"))
        .mockResolvedValueOnce(
          createMockDb({
            getAllAsync: jest
              .fn()
              .mockResolvedValue([{ integrity_check: "erro" }]),
          })
        );
      await expectRecoveryFailure(
        "INTEGRITY_CHECK_FAILED",
        "Falha na verificação de integridade do banco cifrado."
      );
    }

    expect(directoryNames()).toEqual([DATABASE_NAME]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "dados originais"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();
  });

  it("remove o backup parcial quando a cópia de segurança falha", async () => {
    seedDiskDatabase(DATABASE_NAME, "dados originais");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal original");
    const realCopy = File.prototype.copySync;
    jest.spyOn(File.prototype, "copySync").mockImplementation(function (
      this: File,
      ...args: Parameters<File["copySync"]>
    ) {
      if (/^emdia\.db\.plain-bak-\d+$/.test(args[0].name)) {
        throw new Error("cópia interrompida");
      }
      realCopy.apply(this, args);
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plaintextSourceDb("cifrado"));

    await expect(openDatabase()).rejects.toThrow("cópia interrompida");

    expect(directoryNames()).toEqual([DATABASE_NAME, `${DATABASE_NAME}-wal`]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "dados originais"
    );
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "wal original"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();
  });

  it("mantém o backup quando a restauração após falha da troca não conclui", async () => {
    seedDiskDatabase(DATABASE_NAME, "dados originais");
    const backup = `${DATABASE_NAME}.plain-bak-1000`;
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(1000);
    const realCopy = File.prototype.copySync;
    const copySpy = jest
      .spyOn(File.prototype, "copySync")
      .mockImplementation(function (
        this: File,
        ...args: Parameters<File["copySync"]>
      ) {
        if (this.name === backup && args[0].name === DATABASE_NAME) {
          throw new Error("restauração interrompida");
        }
        realCopy.apply(this, args);
      });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plaintextSourceDb("cifrado corrompido"))
      .mockResolvedValueOnce(
        createMockDb({
          getAllAsync: jest
            .fn()
            .mockResolvedValue([{ integrity_check: "erro" }]),
        })
      );

    await expect(openDatabase()).rejects.toThrow("restauração interrompida");

    expect(directoryNames()).toEqual([backup]);
    expect(await new File(TEST_DB_DIR_URI, backup).text()).toBe(
      "dados originais"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();

    copySpy.mockRestore();
    dateSpy.mockReturnValue(2000);
    const recoveredDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "dados originais"
        );
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(recoveredDb)
      .mockResolvedValueOnce(createMockDb());

    await openDatabase();

    expect(directoryNames()).toEqual([DATABASE_NAME]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado novo"
    );
    expect(
      await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
    ).toBeNull();
  });

  it("retoma a migração sem conflito após interrupção entre apagar o WAL e o principal", async () => {
    seedDiskDatabase(DATABASE_NAME, "texto puro");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal checkpointed");
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(1000);
    const realDelete = File.prototype.delete;
    let mainDeletions = 0;
    let interrupted = false;
    const deleteSpy = jest
      .spyOn(File.prototype, "delete")
      .mockImplementation(function (this: File) {
        if (interrupted) throw new Error("processo encerrado");
        if (
          this.name === DATABASE_NAME ||
          this.name === `${DATABASE_NAME}-wal`
        ) {
          mainDeletions += 1;
          if (mainDeletions === 2) {
            interrupted = true;
            throw new Error("processo encerrado");
          }
        }
        realDelete.call(this);
      });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plaintextSourceDb("cifrado parcial"));

    await expect(openDatabase()).rejects.toThrow("processo encerrado");

    expect(directoryNames()).toEqual([
      DATABASE_NAME,
      `${DATABASE_NAME}.enc-tmp`,
      `${DATABASE_NAME}.plain-bak-1000`,
      `${DATABASE_NAME}.plain-bak-1000-wal`,
    ]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "texto puro"
    );

    deleteSpy.mockRestore();
    dateSpy.mockReturnValue(2000);
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(
        createMockDb({
          getFirstAsync: jest.fn().mockResolvedValue({ count: 1 }),
        })
      )
      .mockResolvedValueOnce(plaintextSourceDb("cifrado novo"))
      .mockResolvedValueOnce(createMockDb());

    await openDatabase();

    expect(directoryNames()).toEqual([DATABASE_NAME]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado novo"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).not.toBeNull();
  });

  it("recupera sem conflito após interrupção entre copiar o WAL e o principal na restauração", async () => {
    seedDiskDatabase(DATABASE_NAME, "dados originais");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal original");
    const backup = `${DATABASE_NAME}.plain-bak-1000`;
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(1000);
    const realCopy = File.prototype.copySync;
    const copySpy = jest
      .spyOn(File.prototype, "copySync")
      .mockImplementation(function (
        this: File,
        ...args: Parameters<File["copySync"]>
      ) {
        if (this.name === backup && args[0].name === DATABASE_NAME) {
          throw new Error("processo encerrado");
        }
        realCopy.apply(this, args);
      });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plaintextSourceDb("cifrado corrompido"))
      .mockResolvedValueOnce(
        createMockDb({
          getAllAsync: jest
            .fn()
            .mockResolvedValue([{ integrity_check: "erro" }]),
        })
      );

    await expect(openDatabase()).rejects.toThrow("processo encerrado");

    expect(directoryNames()).toEqual([
      `${DATABASE_NAME}-wal`,
      backup,
      `${backup}-wal`,
    ]);
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "wal original"
    );

    copySpy.mockRestore();
    dateSpy.mockReturnValue(2000);
    const recoveredDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "dados originais"
        );
        expect(
          await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()
        ).toBe("wal original");
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(recoveredDb)
      .mockResolvedValueOnce(createMockDb());

    await openDatabase();

    expect(directoryNames()).toEqual([DATABASE_NAME]);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "cifrado novo"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).not.toBeNull();
    expect(
      await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
    ).toBeNull();
    expect(await SecureStore.getItemAsync(RECOVERY_PREPARE_KEY)).toBeNull();
  });

  it("preserva o original quando a integridade do banco cifrado falha", async () => {
    seedDiskDatabase(DATABASE_NAME, "dados originais");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(
          `${DATABASE_NAME}.enc-tmp`,
          "dados cifrados corrompidos"
        );
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    const encryptedDb = createMockDb({
      getAllAsync: jest.fn().mockResolvedValue([{ integrity_check: "erro" }]),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(encryptedDb);

    await expectRecoveryFailure(
      "INTEGRITY_CHECK_FAILED",
      "Falha na verificação de integridade do banco cifrado."
    );
    expect(encryptedDb.closeAsync).toHaveBeenCalled();
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "dados originais"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();
  });

  it("handles plaintext migration when PRAGMA user_version returns null", async () => {
    seedDiskDatabase(DATABASE_NAME, "plaintext-v0");
    jest
      .spyOn(Crypto, "getRandomBytes")
      .mockReturnValue(new Uint8Array(32).fill(0x22));

    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValueOnce(null),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "encrypted-v0");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    const encryptedDb = createMockDb();

    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(encryptedDb);

    await openDatabase();
    expect(plainDb.execAsync).not.toHaveBeenCalledWith(
      expect.stringContaining("PRAGMA enc.user_version")
    );
  });

  it("preserves original plaintext database intact if migration fails before swap or during validation/swap", async () => {
    seedDiskDatabase(DATABASE_NAME, "original-plaintext-1");

    const failingExportDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 4 }),
      execAsync: jest.fn(async (sql: string) => {
        if (sql.includes("sqlcipher_export")) {
          throw new Error("export failed");
        }
      }),
    });

    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(failingExportDb);

    await expect(openDatabase()).rejects.toThrow("export failed");
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "original-plaintext-1"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();
    expect(await storage.getStored(DB_ENCRYPTION_STATE_KEY)).toBeNull();

    // Fail during post-swap validation -> restores original plaintext file
    const plainDb2 = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 4 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "corrupt-enc");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    const badEncryptedDb = createMockDb({
      getFirstAsync: jest.fn().mockRejectedValueOnce(new Error("bad key")),
    });

    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb2)
      .mockResolvedValueOnce(badEncryptedDb);

    await expect(openDatabase()).rejects.toThrow("bad key");
    expect(badEncryptedDb.closeAsync).toHaveBeenCalledTimes(1);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "original-plaintext-1"
    );
    expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBeNull();

    expect(
      new Directory(TEST_DB_DIR_URI).list().map((entry) => entry.name)
    ).toEqual([DATABASE_NAME]);

    // Retry succeeds cleanly
    const plainDb3 = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 4 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "enc-ok");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb3)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "enc-ok"
    );
    expect(
      new Directory(TEST_DB_DIR_URI).list().map((entry) => entry.name)
    ).toEqual([DATABASE_NAME]);
  });
  it("quarantines unreadable encrypted database when key is missing (with or without migration marker) without deleting it and opens a clean DB without looping", async () => {
    // Case 1: migration marker set (e.g. restore to a new device) and key missing
    await storage.setStored(DB_ENCRYPTION_STATE_KEY, "done");
    seedDiskDatabase(DATABASE_NAME, "old-encrypted-db");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "old-encrypted-wal");

    const db1 = await openDatabase();
    expect(db1).toBeDefined();
    expect(consumeUnreadableDatabaseNotice()).toBe(true);
    expect(consumeUnreadableDatabaseNotice()).toBe(false);

    const filesAfterFirst = new Directory(TEST_DB_DIR_URI)
      .list()
      .map((entry) => entry.name);
    const quarantinedMain = filesAfterFirst.find((name) =>
      /^emdia\.db\.unreadable-[^/]+$/.test(name)
    );
    const quarantinedWal = filesAfterFirst.find((name) =>
      /^emdia\.db\.unreadable-[^/]+-wal$/.test(name)
    );
    expect(quarantinedMain).toBeDefined();
    expect(quarantinedWal).toBeDefined();
    expect(await new File(TEST_DB_DIR_URI, quarantinedMain!).text()).toBe(
      "old-encrypted-db"
    );

    // Reopening does not quarantine again or loop
    await closeDatabase();
    seedDiskDatabase(DATABASE_NAME, "new-encrypted-db");
    await openDatabase();
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

  it("quarantines unreadable encrypted database when migration marker is absent and plaintext probe fails", async () => {
    seedDiskDatabase(DATABASE_NAME, "encrypted-without-marker");
    const unreadablePlainProbe = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockRejectedValueOnce(
          new Error("Error code 26: file is not a database")
        ),
    });
    const freshDb = createMockDb();

    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(unreadablePlainProbe)
      .mockResolvedValueOnce(freshDb);

    const db = await openDatabase();
    expect(db).toBe(freshDb);
    expect(unreadablePlainProbe.closeAsync).toHaveBeenCalledTimes(1);
    expect(consumeUnreadableDatabaseNotice()).toBe(true);
  });

  it("quarantines existing database when stored key fails decryption", async () => {
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    seedDiskDatabase(DATABASE_NAME, "wrong-key-encrypted");

    const failedDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockRejectedValueOnce(
          new Error("Error code 26: file is not a database")
        ),
    });
    const freshDb = createMockDb();

    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(failedDb)
      .mockResolvedValueOnce(freshDb);

    const db = await openDatabase();
    expect(db).toBe(freshDb);
    expect(failedDb.closeAsync).toHaveBeenCalledTimes(1);
    expect(consumeUnreadableDatabaseNotice()).toBe(true);
  });

  it("closes open database and allows reopening", async () => {
    const db1 = await openDatabase();
    await closeDatabase();

    expect(db1.closeAsync).toHaveBeenCalledTimes(1);

    await closeDatabase();
    const db2 = await openDatabase();

    expect(SQLite.openDatabaseAsync).toHaveBeenCalledTimes(2);
    expect(db2).not.toBe(db1);
  });

  it("restores the original plaintext database when persisting the key fails after the swap", async () => {
    seedDiskDatabase(DATABASE_NAME, "original-plaintext-2");
    const plainDb = createMockDb({
      getFirstAsync: jest
        .fn()
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ user_version: 0 }),
      runAsync: jest.fn(async () => {
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "enc");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    const encryptedDb = createMockDb();
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(encryptedDb);
    jest
      .mocked(SecureStore.setItemAsync)
      .mockRejectedValueOnce(new Error("secure store unavailable"));

    await expect(openDatabase()).rejects.toThrow("secure store unavailable");
    expect(encryptedDb.closeAsync).toHaveBeenCalledTimes(1);
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "original-plaintext-2"
    );
  });

  it("does not touch files when the directory is unknown and a fresh open fails", async () => {
    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: undefined,
      configurable: true,
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockRejectedValueOnce(new Error("open failed"));
    await expect(openDatabase()).rejects.toThrow("open failed");
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it("ignores cleanup failures while rolling back", async () => {
    const failingClose = jest.fn().mockRejectedValue(new Error("close failed"));
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(
      createMockDb({
        execAsync: jest.fn().mockRejectedValue(new Error("pragma failed")),
        closeAsync: failingClose,
      })
    );
    await expect(openDatabase()).rejects.toThrow("pragma failed");
    expect(failingClose).toHaveBeenCalled();
  });

  it("resets singleton and rolls back fresh key when openDatabaseAsync fails", async () => {
    const openMock = jest.mocked(SQLite.openDatabaseAsync);
    openMock.mockRejectedValueOnce(new Error("open failed"));

    await expect(openDatabase()).rejects.toThrow("open failed");
    expect(SecureStore.deleteItemAsync).toHaveBeenCalled();

    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    openMock.mockRejectedValueOnce(new Error("open with stored key failed"));
    await expect(openDatabase()).rejects.toThrow("open with stored key failed");

    const db = await openDatabase();
    expect(db).toBeDefined();
  });

  it("closes database and resets singleton when migration or seed fails", async () => {
    const mockDb = createMockDb({
      getFirstAsync: jest.fn().mockResolvedValue({ user_version: 0 }),
      closeAsync: jest.fn().mockRejectedValue(new Error("close failed")),
    });

    const openMock = jest.mocked(SQLite.openDatabaseAsync);
    openMock.mockResolvedValueOnce(mockDb);

    jest
      .spyOn(migrations, "runMigrations")
      .mockRejectedValueOnce(new Error("migration failed"));

    await expect(openDatabase()).rejects.toThrow("migration failed");
    expect(mockDb.closeAsync).toHaveBeenCalledTimes(1);

    const db = await openDatabase();
    expect(db).not.toBe(mockDb);
  });

  describe("retenção de artefatos da migração", () => {
    it("apaga cópias cifradas preservadas e a chave anterior da recuperação concluída", async () => {
      const backup = `${DATABASE_NAME}.plain-bak-20`;
      seedDiskDatabase(backup, "original");
      seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário");
      seedDiskDatabase(`${DATABASE_NAME}.enc-tmp-wal`, "wal temporário");
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-10`, "cópia antiga");
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-10-wal`, "wal antigo");
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      await SecureStore.setItemAsync(
        `${PREVIOUS_KEY_PREFIX}10`,
        "c".repeat(64)
      );
      let checkedDuringRecovery = false;
      mockSuccessfulRecovery(async () => {
        expect(await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}20`)).toBe(
          VALID_TEST_KEY
        );
        expect(
          await new File(
            TEST_DB_DIR_URI,
            `${DATABASE_NAME}.preserved-enc-20`
          ).text()
        ).toBe("temporário");
        checkedDuringRecovery = true;
      });

      await openDatabase();

      expect(checkedDuringRecovery).toBe(true);
      expect(listDiskNames()).toEqual([DATABASE_NAME]);
      expect(
        await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}20`)
      ).toBeNull();
      expect(
        await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}10`)
      ).toBeNull();
      expect(
        await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
      ).toBeNull();
    });

    it("apaga as chaves anteriores de todas as cópias cifradas apagadas após recuperar", async () => {
      seedDiskDatabase(`${DATABASE_NAME}.plain-bak-222`, "original");
      seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário");
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-111`, "cópia antiga");
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      await SecureStore.setItemAsync(
        `${PREVIOUS_KEY_PREFIX}111`,
        "c".repeat(64)
      );
      await SecureStore.setItemAsync(
        `${PREVIOUS_KEY_PREFIX}333`,
        "d".repeat(64)
      );
      mockSuccessfulRecovery();

      await openDatabase();

      expect(listDiskNames()).toEqual([DATABASE_NAME]);
      expect(
        await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}111`)
      ).toBeNull();
      expect(
        await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}222`)
      ).toBeNull();
      expect(await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}333`)).toBe(
        "d".repeat(64)
      );
    });

    it("apaga cópias cifradas preservadas e suas chaves ao abrir sem marcador de recuperação", async () => {
      const now = Date.parse("2026-05-01T12:00:00.000Z");
      jest.setSystemTime(now);
      const preservedMain = `${DATABASE_NAME}.preserved-main-${now - DAY_MS}`;
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      seedDiskDatabase(DATABASE_NAME);
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-111`);
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-111-wal`);
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-abc`);
      seedDiskDatabase(preservedMain);
      await SecureStore.setItemAsync(
        `${PREVIOUS_KEY_PREFIX}111`,
        "c".repeat(64)
      );
      await SecureStore.setItemAsync(
        `${PREVIOUS_KEY_PREFIX}333`,
        "d".repeat(64)
      );

      await openDatabase();

      expect(listDiskNames()).toEqual([DATABASE_NAME, preservedMain]);
      expect(
        await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}111`)
      ).toBeNull();
      expect(await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}333`)).toBe(
        "d".repeat(64)
      );
    });

    it("mantém a chave anterior quando a cópia cifrada preservada não pode ser apagada ao abrir", async () => {
      const failing = `${DATABASE_NAME}.preserved-enc-111`;
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      seedDiskDatabase(DATABASE_NAME);
      seedDiskDatabase(failing);
      await SecureStore.setItemAsync(
        `${PREVIOUS_KEY_PREFIX}111`,
        "c".repeat(64)
      );
      const realDelete = File.prototype.delete;
      jest.spyOn(File.prototype, "delete").mockImplementation(function (
        this: File
      ) {
        if (this.name === failing) {
          throw new Error("exclusão falhou");
        }
        realDelete.call(this);
      });

      await expect(openDatabase()).resolves.toBeDefined();

      expect(listDiskNames()).toEqual([DATABASE_NAME, failing]);
      expect(await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}111`)).toBe(
        "c".repeat(64)
      );
    });

    it.each([
      [
        "há marcador de recuperação",
        async (): Promise<number> => {
          await SecureStore.setItemAsync("emdia_sqlite_recovery_v1", "x");
          return 0;
        },
      ],
      [
        "a leitura do marcador falha",
        async (): Promise<number> => {
          jest
            .mocked(SecureStore.getItemAsync)
            .mockRejectedValueOnce(new Error("SecureStore indisponível"));
          return 0;
        },
      ],
    ])(
      "mantém cópias cifradas preservadas e chaves ao abrir quando %s",
      async (_case, arrange) => {
        await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
        seedDiskDatabase(DATABASE_NAME);
        seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-111`);
        await SecureStore.setItemAsync(
          `${PREVIOUS_KEY_PREFIX}111`,
          "c".repeat(64)
        );
        jest.spyOn(migrations, "runMigrations").mockImplementationOnce(arrange);

        await expect(openDatabase()).resolves.toBeDefined();

        expect(listDiskNames()).toEqual([
          DATABASE_NAME,
          `${DATABASE_NAME}.preserved-enc-111`,
        ]);
        expect(
          await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}111`)
        ).toBe("c".repeat(64));
      }
    );

    it("mantém o banco aberto quando a limpeza pós-recuperação falha", async () => {
      seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-10`, "cópia antiga");
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      const deleteSecure = jest.mocked(SecureStore.deleteItemAsync);
      deleteSecure
        .mockImplementationOnce(deleteSecure.getMockImplementation()!)
        .mockRejectedValueOnce(new Error("SecureStore indisponível"));
      const realDelete = File.prototype.delete;
      jest.spyOn(File.prototype, "delete").mockImplementation(function (
        this: File
      ) {
        if (this.name === `${DATABASE_NAME}.preserved-enc-10`) {
          throw new Error("exclusão falhou");
        }
        realDelete.call(this);
      });
      mockSuccessfulRecovery();

      await expect(openDatabase()).resolves.toBeDefined();

      expect(listDiskNames()).toEqual([
        DATABASE_NAME,
        `${DATABASE_NAME}.preserved-enc-10`,
      ]);
      expect(await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}20`)).toBe(
        VALID_TEST_KEY
      );
      expect(
        await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")
      ).toBeNull();
    });

    it("mantém cópias e chave anterior quando o marcador não pode ser removido", async () => {
      seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
      seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-10`, "cópia antiga");
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      jest
        .mocked(SecureStore.deleteItemAsync)
        .mockRejectedValueOnce(new Error("SecureStore indisponível"));
      mockSuccessfulRecovery();

      await expect(openDatabase()).rejects.toThrow("SecureStore indisponível");

      expect(
        await new File(
          TEST_DB_DIR_URI,
          `${DATABASE_NAME}.preserved-enc-10`
        ).text()
      ).toBe("cópia antiga");
      expect(await SecureStore.getItemAsync(`${PREVIOUS_KEY_PREFIX}20`)).toBe(
        VALID_TEST_KEY
      );
    });

    it("apaga artefatos ilegíveis e preservados com mais de 30 dias ao abrir", async () => {
      const now = Date.parse("2026-05-01T12:00:00.000Z");
      jest.setSystemTime(now);
      const old = now - 31 * DAY_MS;
      const boundary = now - 30 * DAY_MS;
      const recent = now - DAY_MS;
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      const kept = [
        DATABASE_NAME,
        unreadableName(boundary),
        unreadableName(recent),
        `${unreadableName(recent)}-wal`,
        `${DATABASE_NAME}.unreadable-garbage`,
        `${DATABASE_NAME}.unreadable-2026-13-01T00-00-00-000Z`,
        `${DATABASE_NAME}.unreadable-2026-02-31T00-00-00-000Z`,
        `${DATABASE_NAME}.preserved-main-${boundary}`,
        `${DATABASE_NAME}.preserved-main-${recent}`,
        `${DATABASE_NAME}.preserved-main-${"9".repeat(20)}`,
        `${DATABASE_NAME}.preserved-main-abc`,
        `${DATABASE_NAME}.preserved-main-${now + DAY_MS}`,
      ];
      const expired = [
        unreadableName(old),
        `${unreadableName(old)}-wal`,
        `${unreadableName(old)}-shm`,
        `${DATABASE_NAME}.preserved-main-${old}`,
        `${DATABASE_NAME}.preserved-main-${old}-journal`,
      ];
      for (const name of [...kept, ...expired]) {
        seedDiskDatabase(name);
      }

      await openDatabase();

      expect(listDiskNames()).toEqual([...kept].sort());
    });

    it("mantém artefatos antigos quando a abertura falha", async () => {
      const now = Date.parse("2026-05-01T12:00:00.000Z");
      jest.setSystemTime(now);
      const expired = unreadableName(now - 31 * DAY_MS);
      seedDiskDatabase(expired, "ilegível");
      jest
        .spyOn(migrations, "runMigrations")
        .mockRejectedValueOnce(new Error("migration failed"));

      await expect(openDatabase()).rejects.toThrow("migration failed");

      expect(await new File(TEST_DB_DIR_URI, expired).text()).toBe("ilegível");
    });

    it("continua apagando artefatos antigos quando a exclusão de um falha", async () => {
      const now = Date.parse("2026-05-01T12:00:00.000Z");
      jest.setSystemTime(now);
      const old = now - 31 * DAY_MS;
      const failing = `${DATABASE_NAME}.preserved-main-${old}`;
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      seedDiskDatabase(DATABASE_NAME);
      seedDiskDatabase(failing);
      seedDiskDatabase(unreadableName(old));
      const realDelete = File.prototype.delete;
      jest.spyOn(File.prototype, "delete").mockImplementation(function (
        this: File
      ) {
        if (this.name === failing) {
          throw new Error("exclusão falhou");
        }
        realDelete.call(this);
      });

      await expect(openDatabase()).resolves.toBeDefined();

      expect(listDiskNames()).toEqual([DATABASE_NAME, failing]);
    });
  });

  describe("abertura com a chave gravada", () => {
    it.each([
      "Error code 5: database is locked",
      "Error code 10: disk I/O error",
    ])(
      "não coloca em quarentena um banco válido quando a abertura falha com %s",
      async (message) => {
        await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
        seedDiskDatabase(DATABASE_NAME, "cifrado válido");
        seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal válido");
        const failedDb = createMockDb({
          getFirstAsync: jest.fn().mockRejectedValueOnce(new Error(message)),
        });
        jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(failedDb);

        await expect(openDatabase()).rejects.toThrow(message);

        expect(failedDb.closeAsync).toHaveBeenCalledTimes(1);
        expect(listDiskNames()).toEqual([
          DATABASE_NAME,
          `${DATABASE_NAME}-wal`,
        ]);
        expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
          "cifrado válido"
        );
        expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBe(
          VALID_TEST_KEY
        );
        expect(consumeUnreadableDatabaseNotice()).toBe(false);
      }
    );

    it("coloca em quarentena o banco ilegível com a chave gravada", async () => {
      await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
      seedDiskDatabase(DATABASE_NAME, "cifrado com outra chave");
      const failedDb = createMockDb({
        getFirstAsync: jest
          .fn()
          .mockRejectedValueOnce(
            new Error("Error code 26: file is not a database")
          ),
      });
      jest
        .mocked(SQLite.openDatabaseAsync)
        .mockResolvedValueOnce(failedDb)
        .mockResolvedValueOnce(createMockDb());

      await openDatabase();

      const quarantined = listDiskNames().filter((name) =>
        name.startsWith(`${DATABASE_NAME}.unreadable-`)
      );
      expect(quarantined).toHaveLength(1);
      expect(await new File(TEST_DB_DIR_URI, quarantined[0]).text()).toBe(
        "cifrado com outra chave"
      );
      expect(consumeUnreadableDatabaseNotice()).toBe(true);
    });
  });

  describe("resetLocalDatabase", () => {
    const keyedArtifacts = [
      `${DATABASE_NAME}.plain-bak-20`,
      `${DATABASE_NAME}.plain-bak-20-wal`,
      `${DATABASE_NAME}.preserved-main-30`,
      `${DATABASE_NAME}.preserved-main-30-shm`,
      `${DATABASE_NAME}.preserved-enc-40`,
      `${DATABASE_NAME}.preserved-enc-40-journal`,
    ];
    const localFiles = [
      DATABASE_NAME,
      `${DATABASE_NAME}-wal`,
      `${DATABASE_NAME}-shm`,
      `${DATABASE_NAME}-journal`,
      `${DATABASE_NAME}.enc-tmp`,
      `${DATABASE_NAME}.enc-tmp-wal`,
      `${DATABASE_NAME}.unreadable-2026-01-01T00-00-00-000Z`,
      `${DATABASE_NAME}.plain-bak-abc`,
      ...keyedArtifacts,
    ];
    const unrelatedFiles = ["ExpoSQLiteStorage", "outro.db"];
    const resetSecureKeys = [
      DB_KEY_STORAGE_KEY,
      "emdia_sqlite_recovery_v1",
      RECOVERY_PREPARE_KEY,
      `${PREVIOUS_KEY_PREFIX}20`,
      `${PREVIOUS_KEY_PREFIX}30`,
      `${PREVIOUS_KEY_PREFIX}40`,
    ];
    const keptSecureKeys = [
      `${PREVIOUS_KEY_PREFIX}99`,
      "emdia_safety_backup_key_v1",
    ];

    async function seedLocalData(): Promise<void> {
      for (const name of [...localFiles, ...unrelatedFiles]) {
        seedDiskDatabase(name);
      }
      for (const key of [...resetSecureKeys, ...keptSecureKeys]) {
        await SecureStore.setItemAsync(key, "valor");
      }
      await storage.setStored(DB_ENCRYPTION_STATE_KEY, "done");
      await storage.setStored("appearance", "dark");
    }

    async function expectSecureKeys(
      keys: string[],
      present: boolean
    ): Promise<void> {
      for (const key of keys) {
        expect(await SecureStore.getItemAsync(key)).toBe(
          present ? "valor" : null
        );
      }
    }

    it("apaga arquivos e chaves do banco, fecha o singleton e permite criar um banco novo", async () => {
      const firstDb = await openDatabase();
      await seedLocalData();

      await resetLocalDatabase();

      expect(firstDb.closeAsync).toHaveBeenCalledTimes(1);
      expect(listDiskNames()).toEqual([...unrelatedFiles].sort());
      await expectSecureKeys(resetSecureKeys, false);
      await expectSecureKeys(keptSecureKeys, true);
      expect(await storage.getStored(DB_ENCRYPTION_STATE_KEY)).toBe("done");
      expect(await storage.getStored("appearance")).toBe("dark");

      const secondDb = await openDatabase();

      expect(secondDb).not.toBe(firstDb);
      expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toMatch(
        /^[0-9a-f]{64}$/
      );
      expect(consumeUnreadableDatabaseNotice()).toBe(false);
    });

    it("conclui a redefinição sem banco aberto e ignora falhas ao fechar", async () => {
      await resetLocalDatabase();

      jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(
        createMockDb({
          closeAsync: jest.fn().mockRejectedValue(new Error("close failed")),
        })
      );
      await openDatabase();
      await seedLocalData();

      await expect(resetLocalDatabase()).resolves.toBeUndefined();

      expect(listDiskNames()).toEqual([...unrelatedFiles].sort());
      await expectSecureKeys(resetSecureKeys, false);
    });

    it("aguarda a abertura em andamento antes de apagar os arquivos", async () => {
      let rejectOpen!: (error: Error) => void;
      const openStarted = new Promise<void>((resolveStarted) => {
        jest.mocked(SQLite.openDatabaseAsync).mockImplementationOnce(() => {
          resolveStarted();
          return new Promise((_, reject) => {
            rejectOpen = reject;
          });
        });
      });
      const opening = openDatabase();
      await openStarted;
      await seedLocalData();

      const resetting = resetLocalDatabase();
      rejectOpen(new Error("open failed"));

      await expect(opening).rejects.toThrow("open failed");
      await expect(resetting).resolves.toBeUndefined();
      expect(listDiskNames()).toEqual([...unrelatedFiles].sort());
    });

    it("apaga apenas as chaves quando o diretório do banco é desconhecido", async () => {
      await seedLocalData();
      Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
        value: undefined,
        configurable: true,
      });

      await resetLocalDatabase();

      await expectSecureKeys(
        [DB_KEY_STORAGE_KEY, "emdia_sqlite_recovery_v1", RECOVERY_PREPARE_KEY],
        false
      );
      await expectSecureKeys([`${PREVIOUS_KEY_PREFIX}20`], true);
      expect(listDiskNames()).toEqual(
        [...localFiles, ...unrelatedFiles].sort()
      );
    });

    it("tenta apagar tudo e informa a falha quando um arquivo ou chave não é removido", async () => {
      await seedLocalData();
      const realDelete = File.prototype.delete;
      const fileFailure = new Error("exclusão falhou");
      jest.spyOn(File.prototype, "delete").mockImplementation(function (
        this: File
      ) {
        if (this.name === DATABASE_NAME) {
          throw fileFailure;
        }
        realDelete.call(this);
      });
      jest
        .mocked(SecureStore.deleteItemAsync)
        .mockRejectedValueOnce(new Error("SecureStore indisponível"));

      const error = await resetLocalDatabase().then(
        () => null,
        (failure: unknown) => failure
      );

      expect(isDatabaseRecoveryError(error)).toBe(true);
      expect(error).toMatchObject({
        code: "RESET_FAILED",
        message: "Não foi possível apagar todos os dados locais.",
        cause: fileFailure,
      });
      expect(listDiskNames()).toEqual(
        [DATABASE_NAME, ...unrelatedFiles].sort()
      );
      expect(await SecureStore.getItemAsync(DB_KEY_STORAGE_KEY)).toBe("valor");
      await expectSecureKeys(resetSecureKeys.slice(1), false);
    });

    it("informa a falha quando o diretório não pode ser listado", async () => {
      await seedLocalData();
      const listFailure = new Error("listagem falhou");
      const fileSystem =
        jest.requireMock<typeof import("expo-file-system")>("expo-file-system");
      const RealDirectory = Directory;
      jest
        .spyOn(fileSystem, "Directory")
        .mockImplementation(
          (...args: ConstructorParameters<typeof Directory>) => {
            const directory = new RealDirectory(...args);
            directory.list = () => {
              throw listFailure;
            };
            return directory;
          }
        );

      const error = await resetLocalDatabase().then(
        () => null,
        (failure: unknown) => failure
      );

      expect(error).toMatchObject({ code: "RESET_FAILED", cause: listFailure });
      await expectSecureKeys(
        [DB_KEY_STORAGE_KEY, "emdia_sqlite_recovery_v1", RECOVERY_PREPARE_KEY],
        false
      );
      await expectSecureKeys([`${PREVIOUS_KEY_PREFIX}20`], true);
    });
  });
});
