import * as SQLite from "expo-sqlite";
import { createInMemorySqliteAdapter } from "../../../tests/helpers/inMemorySqlite";
import { migration001InitialSchema } from "./001_initial_schema";
import { migration002TransactionPurchaseDate } from "./002_transaction_purchase_date";
import { migration003SelfOwnerDefaultName } from "./003_self_owner_default_name";
import { getDatabaseVersion, runMigrations } from "./index";

describe("003_self_owner_default_name", () => {
  let db: SQLite.SQLiteDatabase;
  const ts = "2026-01-10T10:00:00.000Z";

  beforeEach(async () => {
    db = createInMemorySqliteAdapter();
    await db.execAsync("PRAGMA foreign_keys = ON;");
    await runMigrations(db, [
      migration001InitialSchema,
      migration002TransactionPurchaseDate,
    ]);
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  async function selfName(): Promise<string | undefined> {
    const row = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM owners WHERE is_self = 1 AND deleted_at IS NULL"
    );
    return row?.name;
  }

  it("renames the legacy self owner EU to Você", async () => {
    await db.execAsync(
      `INSERT INTO owners (id, name, is_self, created_at, updated_at) VALUES ('o1', 'EU', 1, '${ts}', '${ts}')`
    );
    expect(
      await runMigrations(db, [
        migration001InitialSchema,
        migration002TransactionPurchaseDate,
        migration003SelfOwnerDefaultName,
      ])
    ).toBe(3);
    expect(await getDatabaseVersion(db)).toBe(3);
    expect(await selfName()).toBe("Você");
  });

  it.each(["Ana Paula", "Eu", "eu"])(
    "keeps the custom self owner name %s",
    async (name) => {
      await db.runAsync(
        "INSERT INTO owners (id, name, is_self, created_at, updated_at) VALUES ('o1', ?, 1, ?, ?)",
        name,
        ts,
        ts
      );
      await runMigrations(db);
      expect(await selfName()).toBe(name);
    }
  );

  it("does not rename other owners called EU", async () => {
    await db.execAsync(`
      INSERT INTO owners (id, name, is_self, created_at, updated_at) VALUES ('o1', 'Ana', 1, '${ts}', '${ts}');
      INSERT INTO owners (id, name, is_self, created_at, updated_at) VALUES ('o2', 'EU', 0, '${ts}', '${ts}');
    `);
    await runMigrations(db);
    const other = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM owners WHERE id = 'o2'"
    );
    expect(other?.name).toBe("EU");
    expect(await selfName()).toBe("Ana");
  });
});
