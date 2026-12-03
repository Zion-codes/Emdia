import * as SQLite from "expo-sqlite";
import { createInMemorySqliteAdapter } from "../../../tests/helpers/inMemorySqlite";
import { migration001InitialSchema } from "./001_initial_schema";
import { migration002TransactionPurchaseDate } from "./002_transaction_purchase_date";
import { migration003SelfOwnerDefaultName } from "./003_self_owner_default_name";
import { migration004PaidAtLocalDate } from "./004_paid_at_local_date";
import { getDatabaseVersion, runMigrations } from "./index";

describe("004_paid_at_local_date", () => {
  let db: SQLite.SQLiteDatabase;
  const utcMinus3Ms = 3 * 60 * 60 * 1000;
  let spies: jest.SpyInstance[] = [];
  const ts = "2026-12-01T01:00:00.000Z";

  beforeEach(async () => {
    spies = [
      jest.spyOn(Date.prototype, "getFullYear").mockImplementation(function (
        this: Date
      ) {
        return new Date(this.getTime() - utcMinus3Ms).getUTCFullYear();
      }),
      jest.spyOn(Date.prototype, "getMonth").mockImplementation(function (
        this: Date
      ) {
        return new Date(this.getTime() - utcMinus3Ms).getUTCMonth();
      }),
      jest.spyOn(Date.prototype, "getDate").mockImplementation(function (
        this: Date
      ) {
        return new Date(this.getTime() - utcMinus3Ms).getUTCDate();
      }),
    ];
    db = createInMemorySqliteAdapter();
    await db.execAsync("PRAGMA foreign_keys = ON;");
    await runMigrations(db, [
      migration001InitialSchema,
      migration002TransactionPurchaseDate,
      migration003SelfOwnerDefaultName,
    ]);
  });

  afterEach(async () => {
    for (const spy of spies) {
      spy.mockRestore();
    }
    spies = [];
    await db.closeAsync();
  });

  it("converts ISO timestamp paid_at values to local date keys and preserves date keys and NULL", async () => {
    await db.execAsync(`
      INSERT INTO owners (id, name, is_self, created_at, updated_at)
      VALUES ('o1', 'Você', 1, '${ts}', '${ts}');

      INSERT INTO transactions (id, name, type, amount, owner_id, created_at, updated_at)
      VALUES ('t1', 'Compras', 'EXPENSE', 4000, 'o1', '${ts}', '${ts}');

      INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
      VALUES
        ('i-utc-night', 't1', 1, 1000, 1000, '2026-11-30', '2026-12-01T01:00:00.000Z', 'PAID', '${ts}', '${ts}', NULL),
        ('i-offset', 't1', 2, 1000, 1000, '2026-06-10', '2026-06-10T14:30:00-03:00', 'PAID', '${ts}', '${ts}', NULL),
        ('i-date-key', 't1', 3, 1000, 1000, '2026-05-09', '2026-05-09', 'PAID', '${ts}', '${ts}', NULL),
        ('i-null', 't1', 4, 1000, 0, '2026-12-10', NULL, 'PENDING', '${ts}', '${ts}', NULL),
        ('i-invalid-ts', 't1', 5, 1000, 1000, '2026-05-10', '2026-05-10T25:00:00Z', 'PAID', '${ts}', '${ts}', NULL),
        ('i-deleted', 't1', 1, 1000, 1000, '2026-11-30', '2026-12-01T01:00:00.000Z', 'PAID', '${ts}', '${ts}', '${ts}');
    `);

    expect(
      await runMigrations(db, [
        migration001InitialSchema,
        migration002TransactionPurchaseDate,
        migration003SelfOwnerDefaultName,
        migration004PaidAtLocalDate,
      ])
    ).toBe(4);
    expect(await getDatabaseVersion(db)).toBe(4);

    const rows = await db.getAllAsync<{
      id: string;
      paid_at: string | null;
      created_at: string;
      updated_at: string;
    }>(
      "SELECT id, paid_at, created_at, updated_at FROM installments ORDER BY id"
    );

    expect(rows).toEqual([
      {
        id: "i-date-key",
        paid_at: "2026-05-09",
        created_at: ts,
        updated_at: ts,
      },
      {
        id: "i-deleted",
        paid_at: "2026-11-30",
        created_at: ts,
        updated_at: ts,
      },
      {
        id: "i-invalid-ts",
        paid_at: "2026-05-10T25:00:00Z",
        created_at: ts,
        updated_at: ts,
      },
      {
        id: "i-null",
        paid_at: null,
        created_at: ts,
        updated_at: ts,
      },
      {
        id: "i-offset",
        paid_at: "2026-06-10",
        created_at: ts,
        updated_at: ts,
      },
      {
        id: "i-utc-night",
        paid_at: "2026-11-30",
        created_at: ts,
        updated_at: ts,
      },
    ]);
  });
});
