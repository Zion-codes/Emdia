import * as SQLite from "expo-sqlite";
import { createInMemorySqliteAdapter } from "../../../tests/helpers/inMemorySqlite";
import { migration001InitialSchema } from "./001_initial_schema";
import { migration002TransactionPurchaseDate } from "./002_transaction_purchase_date";
import { getDatabaseVersion, runMigrations } from "./index";

describe("002_transaction_purchase_date", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = createInMemorySqliteAdapter();
    await db.execAsync("PRAGMA foreign_keys = ON;");
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("adds a nullable purchase_date and keeps existing transactions untouched", async () => {
    await runMigrations(db, [migration001InitialSchema]);
    expect(await getDatabaseVersion(db)).toBe(1);

    const ts = "2026-01-10T10:00:00.000Z";
    await db.execAsync(`
      INSERT INTO owners (id, name, is_self, created_at, updated_at) VALUES ('o1', 'Eu', 1, '${ts}', '${ts}');
      INSERT INTO transactions (id, name, type, amount, owner_id, created_at, updated_at)
      VALUES ('t1', 'Antiga', 'EXPENSE', 1000, 'o1', '${ts}', '${ts}');
    `);

    expect(
      await runMigrations(db, [
        migration001InitialSchema,
        migration002TransactionPurchaseDate,
      ])
    ).toBe(2);
    expect(await getDatabaseVersion(db)).toBe(2);

    const columns = await db.getAllAsync<{ name: string; notnull: number }>(
      "PRAGMA table_info(transactions)"
    );
    expect(columns.find((c) => c.name === "purchase_date")).toMatchObject({
      notnull: 0,
    });

    const row = await db.getFirstAsync<{
      name: string;
      purchase_date: string | null;
    }>("SELECT name, purchase_date FROM transactions WHERE id = 't1'");
    expect(row).toEqual({ name: "Antiga", purchase_date: null });
  });
});
