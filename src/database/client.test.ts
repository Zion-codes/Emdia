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
} from "./client";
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
      "ab".repeat(32),
      { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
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

  it.each([
    [
      "ilegível",
      { getFirstAsync: jest.fn().mockRejectedValue(new Error("cifrado")) },
    ],
    ["vazio", { getFirstAsync: jest.fn().mockResolvedValue({ count: 0 }) }],
    ["sem resposta", { getFirstAsync: jest.fn().mockResolvedValue(null) }],
  ])(
    "restaura o backup quando o principal está %s e a chave não foi gravada",
    async (_state, probe) => {
      const backup = `${DATABASE_NAME}.plain-bak-20`;
      seedDiskDatabase(backup, "original");
      seedDiskDatabase(DATABASE_NAME, "cifrado sem chave");
      seedDiskDatabase(`${DATABASE_NAME}-journal`, "journal cifrado");
      const probeDb = createMockDb(probe as Partial<SQLite.SQLiteDatabase>);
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

  it("não altera arquivos se o principal é ilegível e só existe o temporário", async () => {
    seedDiskDatabase(DATABASE_NAME, "banco ilegível");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário");
    await expect(openDatabase()).rejects.toThrow("backup de migração");
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "banco ilegível"
    );
    expect(
      await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.enc-tmp`).text()
    ).toBe("temporário");
  });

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

    // A próxima abertura com a chave gravada conclui a limpeza.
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
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(
      createMockDb({
        getFirstAsync: jest
          .fn()
          .mockRejectedValueOnce(new Error("banco inválido")),
      })
    );
    await expect(openDatabase()).rejects.toThrow(
      "backup de migração não pôde ser aberto"
    );
    expect(await new File(TEST_DB_DIR_URI, backupName).text()).toBe(
      "backup ilegível"
    );
    expect(await SecureStore.getItemAsync("emdia_sqlite_recovery_v1")).toBe(
      backupName
    );
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
  });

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
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(await SecureStore.getItemAsync("emdia_sqlite_previous_key_20")).toBe(
      VALID_TEST_KEY
    );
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
    await expect(openDatabase()).rejects.toThrow(
      "chave de recuperação diferente"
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
      await expect(openDatabase()).rejects.toThrow(
        "Backup de recuperação indisponível"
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
    await expect(openDatabase()).rejects.toThrow(
      "Diretório do banco indisponível"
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
      await SecureStore.getItemAsync("emdia_sqlite_recovery_prepare_v1")
    ).toBe(backup);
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
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "cifrado novo");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.preserved-enc-20`
      ).text()
    ).toBe("temporário íntegro");
    expect(new File(TEST_DB_DIR_URI, backup).exists).toBe(false);
  });

  it("retoma o arquivamento do temporário interrompido", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário íntegro");
    seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-20`, "cópia parcial");
    await SecureStore.setItemAsync("emdia_sqlite_recovery_prepare_v1", backup);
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

  it.each([
    ["../inválido", false, "Backup de recuperação indisponível"],
    [
      `${DATABASE_NAME}.plain-bak-20`,
      false,
      "Arquivo temporário de recuperação indisponível",
    ],
    [
      `${DATABASE_NAME}.plain-bak-20`,
      true,
      "Banco alterado durante a preparação",
    ],
  ])(
    "preserva dados com preparação inconsistente: %s",
    async (marker, active, message) => {
      seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
      if (active) seedDiskDatabase(DATABASE_NAME, "banco existente");
      await SecureStore.setItemAsync(
        "emdia_sqlite_recovery_prepare_v1",
        marker as string
      );
      await expect(openDatabase()).rejects.toThrow(message as string);
      expect(
        await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-20`).text()
      ).toBe("original");
    }
  );

  it("não substitui cópia temporária preservada anterior", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário");
    seedDiskDatabase(`${DATABASE_NAME}.preserved-enc-20`, "arquivo anterior");
    await expect(openDatabase()).rejects.toThrow(
      "temporário preservado já existe"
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
      "emdia_sqlite_recovery_prepare_v1",
      `${DATABASE_NAME}.plain-bak-20`
    );
    Object.defineProperty(SQLite, "defaultDatabaseDirectory", {
      value: undefined,
      configurable: true,
    });
    await expect(openDatabase()).rejects.toThrow(
      "Diretório do banco indisponível"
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
    expect(
      new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.plain-bak-20`).exists
    ).toBe(false);
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.preserved-enc-20`
      ).text()
    ).toBe("dados temporários");
    expect(
      await SecureStore.getItemAsync("emdia_sqlite_recovery_prepare_v1")
    ).toBeNull();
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
      await SecureStore.getItemAsync("emdia_sqlite_recovery_prepare_v1")
    ).toBe(`aux|-wal|0|${backup}`);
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

  it.each([
    "aux|",
    "aux|-wal|x|emdia.db.plain-bak-20",
    "aux|-wal|1|emdia.db.plain-bak-20",
    "aux|-wal,-shm|0|emdia.db.plain-bak-20",
    "aux|-shm|0|emdia.db.plain-bak-20",
  ])(
    "preserva WAL quando o marcador auxiliar é inconsistente: %s",
    async (marker) => {
      seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "original");
      seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal íntegro");
      await SecureStore.setItemAsync(
        "emdia_sqlite_recovery_prepare_v1",
        marker
      );
      await expect(openDatabase()).rejects.toThrow(
        "auxiliares de recuperação indisponíveis"
      );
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
    await SecureStore.setItemAsync("emdia_sqlite_recovery_prepare_v1", backup);
    await expect(openDatabase()).rejects.toThrow(
      "Banco alterado durante a preparação"
    );
  });

  it("retoma preparação com WAL e temporário após interrupção", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal íntegro");
    seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "temporário íntegro");
    await SecureStore.setItemAsync(
      "emdia_sqlite_recovery_prepare_v1",
      `aux|-wal|1|${backup}`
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
        seedDiskDatabase(`${DATABASE_NAME}.enc-tmp`, "novo cifrado");
        return { changes: 0, lastInsertRowId: 0 };
      }),
    });
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(plainDb)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(
      await new File(
        TEST_DB_DIR_URI,
        `${DATABASE_NAME}.preserved-enc-20`
      ).text()
    ).toBe("temporário íntegro");
  });

  it("preserva versões conflitantes de WAL", async () => {
    const backup = `${DATABASE_NAME}.plain-bak-20`;
    seedDiskDatabase(backup, "original");
    seedDiskDatabase(`${backup}-wal`, "wal do backup");
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "outro wal");
    await expect(openDatabase()).rejects.toThrow("auxiliares conflitantes");
    expect(await new File(TEST_DB_DIR_URI, `${backup}-wal`).text()).toBe(
      "wal do backup"
    );
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "outro wal"
    );
  });

  it("não cria banco se existe apenas WAL órfão", async () => {
    seedDiskDatabase(`${DATABASE_NAME}-wal`, "wal órfão");
    await expect(openDatabase()).rejects.toThrow("backup de migração");
    expect(SQLite.openDatabaseAsync).not.toHaveBeenCalled();
    expect(await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}-wal`).text()).toBe(
      "wal órfão"
    );
  });

  it("preserva arquivos auxiliares órfãos de uma troca interrompida", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20-wal`, "dados no WAL");
    await expect(openDatabase()).rejects.toThrow("backup de migração");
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
    await expect(openDatabase()).rejects.toThrow("backup de migração");
    expect(SQLite.openDatabaseAsync).not.toHaveBeenCalled();
    expect(
      await new File(TEST_DB_DIR_URI, `${DATABASE_NAME}.enc-tmp`).text()
    ).toBe("dados temporários");
  });

  it("não coloca em quarentena um banco ilegível que tem backup recuperável", async () => {
    seedDiskDatabase(`${DATABASE_NAME}.plain-bak-20`, "dados anteriores");
    seedDiskDatabase(DATABASE_NAME, "dados cifrados");
    await SecureStore.setItemAsync(DB_KEY_STORAGE_KEY, VALID_TEST_KEY);
    jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(
      createMockDb({
        getFirstAsync: jest
          .fn()
          .mockRejectedValueOnce(new Error("abertura falhou")),
      })
    );
    await expect(openDatabase()).rejects.toThrow("abertura falhou");
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "dados cifrados"
    );
    expect(consumeUnreadableDatabaseNotice()).toBe(false);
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

    await expect(openDatabase()).rejects.toThrow("integridade");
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

    // A cópia continua disponível se a restauração for interrompida.
    const backup = new Directory(TEST_DB_DIR_URI)
      .list()
      .find((entry) => /^emdia\.db\.plain-bak-\d+$/.test(entry.name));
    expect(backup).toBeDefined();
    expect(await new File(TEST_DB_DIR_URI, backup!.name).text()).toBe(
      "original-plaintext-1"
    );

    // A próxima abertura refaz a migração a partir do original restaurado.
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
      .spyOn(Date, "now")
      .mockReturnValue(Number(backup!.name.split("-").pop()) + 1);
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(
        createMockDb({
          getFirstAsync: jest.fn().mockResolvedValue({ count: 1 }),
        })
      )
      .mockResolvedValueOnce(plainDb3)
      .mockResolvedValueOnce(createMockDb());
    await openDatabase();
    expect(await new File(TEST_DB_DIR_URI, DATABASE_NAME).text()).toBe(
      "enc-ok"
    );
    expect(new File(TEST_DB_DIR_URI, backup!.name).exists).toBe(false);
  });
  it("quarantines unreadable encrypted database when key is missing (with or without migration marker) without deleting it and opens a clean DB without looping", async () => {
    // Case 1: migration marker set (e.g. iCloud restore to new device) and key missing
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
        .mockRejectedValueOnce(new Error("file is not a database")),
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
        .mockRejectedValueOnce(new Error("file is not a database")),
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
      .mockRejectedValueOnce(new Error("keychain unavailable"));

    await expect(openDatabase()).rejects.toThrow("keychain unavailable");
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
});
