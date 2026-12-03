import * as SQLite from "expo-sqlite";
import { createInMemorySqliteAdapter } from "../../../tests/helpers/inMemorySqlite";
import { migration001InitialSchema } from "./001_initial_schema";
import { migration002TransactionPurchaseDate } from "./002_transaction_purchase_date";
import { migration003SelfOwnerDefaultName } from "./003_self_owner_default_name";
import { migration004PaidAtLocalDate } from "./004_paid_at_local_date";
import { migration005InstallmentPayments } from "./005_installment_payments";
import { getDatabaseVersion, runMigrations } from "./index";

describe("005_installment_payments", () => {
  let db: SQLite.SQLiteDatabase;
  const ts = "2026-01-15T12:00:00.000Z";

  beforeEach(async () => {
    db = createInMemorySqliteAdapter();
    await db.execAsync("PRAGMA foreign_keys = ON;");
    await runMigrations(db, [
      migration001InitialSchema,
      migration002TransactionPurchaseDate,
      migration003SelfOwnerDefaultName,
      migration004PaidAtLocalDate,
    ]);
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("migrates paid, partially paid, and unpaid installments into installment_payments", async () => {
    await db.execAsync(`
      INSERT INTO owners (id, name, is_self, created_at, updated_at)
      VALUES ('o1', 'Você', 1, '${ts}', '${ts}');

      INSERT INTO transactions (id, name, type, amount, owner_id, created_at, updated_at)
      VALUES ('t1', 'Despesas', 'EXPENSE', 60000, 'o1', '${ts}', '${ts}');

      INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
      VALUES
        ('i-paid', 't1', 1, 10000, 10000, '2026-01-10', '2026-03-05', 'PAID', '${ts}', '${ts}', NULL),
        ('i-partial', 't1', 2, 20000, 7500, '2026-02-10', NULL, 'PENDING', '${ts}', '${ts}', NULL),
        ('i-unpaid', 't1', 3, 30000, 0, '2026-03-10', NULL, 'PENDING', '${ts}', '${ts}', NULL),
        ('i-deleted-paid', 't1', 1, 5000, 5000, '2025-12-10', '2025-12-12', 'PAID', '${ts}', '${ts}', '${ts}');
    `);

    expect(
      await runMigrations(db, [
        migration001InitialSchema,
        migration002TransactionPurchaseDate,
        migration003SelfOwnerDefaultName,
        migration004PaidAtLocalDate,
        migration005InstallmentPayments,
      ])
    ).toBe(5);
    expect(await getDatabaseVersion(db)).toBe(5);

    const payments = await db.getAllAsync<{
      installment_id: string;
      amount: number;
      paid_at: string;
      deleted_at: string | null;
    }>(
      `SELECT installment_id, amount, paid_at, deleted_at
       FROM installment_payments
       ORDER BY installment_id`
    );

    expect(payments).toEqual([
      {
        installment_id: "i-deleted-paid",
        amount: 5000,
        paid_at: "2025-12-12",
        deleted_at: ts,
      },
      {
        installment_id: "i-paid",
        amount: 10000,
        paid_at: "2026-03-05",
        deleted_at: null,
      },
      {
        installment_id: "i-partial",
        amount: 7500,
        paid_at: "2026-02-10",
        deleted_at: null,
      },
    ]);

    await expect(
      db.runAsync(
        `INSERT INTO installment_payments (id, installment_id, amount, paid_at, created_at, updated_at)
         VALUES ('p-zero', 'i-unpaid', 0, '2026-03-10', '${ts}', '${ts}')`
      )
    ).rejects.toThrow();

    await expect(
      db.runAsync(
        `INSERT INTO installment_payments (id, installment_id, amount, paid_at, created_at, updated_at)
         VALUES ('p-fk', 'missing-inst', 100, '2026-03-10', '${ts}', '${ts}')`
      )
    ).rejects.toThrow();
  });
});
