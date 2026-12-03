import * as SQLite from "expo-sqlite";
import { createInMemorySqliteAdapter } from "../../../tests/helpers/inMemorySqlite";
import { migration001InitialSchema } from "./001_initial_schema";
import { migration002TransactionPurchaseDate } from "./002_transaction_purchase_date";
import { migration003SelfOwnerDefaultName } from "./003_self_owner_default_name";
import { migration004PaidAtLocalDate } from "./004_paid_at_local_date";
import { migration005InstallmentPayments } from "./005_installment_payments";
import { getDatabaseVersion, runMigrations } from "./index";

describe("006_recurrence_overrides_and_template", () => {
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
      migration005InstallmentPayments,
    ]);
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("backfills template_amount from the last active installment and initializes null overrides", async () => {
    await db.execAsync(`
      INSERT INTO owners (id, name, is_self, created_at, updated_at)
      VALUES ('o1', 'Você', 1, '${ts}', '${ts}');

      INSERT INTO categories (id, name, created_at, updated_at)
      VALUES ('c1', 'Moradia', '${ts}', '${ts}');

      INSERT INTO transactions (id, name, type, amount, category_id, owner_id, recurrence, active, created_at, updated_at)
      VALUES
        ('tx-rec', 'Aluguel', 'EXPENSE', 100000, 'c1', 'o1', 1, 1, '${ts}', '${ts}'),
        ('tx-orphan', 'Órfã', 'EXPENSE', 5000, 'c1', 'o1', 1, 1, '${ts}', '${ts}'),
        ('tx-single', 'Mercado', 'EXPENSE', 25000, 'c1', 'o1', 0, 1, '${ts}', '${ts}');

      INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
      VALUES
        ('i-1', 'tx-rec', 1, 100000, 100000, '2026-01-10', '2026-01-10', 'PAID', '${ts}', '${ts}', NULL),
        ('i-2', 'tx-rec', 2, 115000, 0, '2026-02-10', NULL, 'PENDING', '${ts}', '${ts}', NULL),
        ('i-deleted', 'tx-rec', 3, 999999, 0, '2026-03-10', NULL, 'PENDING', '${ts}', '${ts}', '${ts}'),
        ('i-single', 'tx-single', 1, 25000, 0, '2026-01-15', NULL, 'PENDING', '${ts}', '${ts}', NULL);
    `);

    expect(await runMigrations(db)).toBe(6);
    expect(await getDatabaseVersion(db)).toBe(6);

    const txRows = await db.getAllAsync<{
      id: string;
      template_amount: number | null;
    }>("SELECT id, template_amount FROM transactions ORDER BY id");

    expect(txRows).toEqual([
      { id: "tx-orphan", template_amount: 5000 },
      { id: "tx-rec", template_amount: 115000 },
      { id: "tx-single", template_amount: null },
    ]);

    const instRows = await db.getAllAsync<{
      id: string;
      override_name: string | null;
      override_category_id: string | null;
      override_category_set: number;
      override_owner_id: string | null;
    }>(
      `SELECT id, override_name, override_category_id, override_category_set, override_owner_id
       FROM installments
       ORDER BY id`
    );

    expect(instRows).toEqual([
      {
        id: "i-1",
        override_name: null,
        override_category_id: null,
        override_category_set: 0,
        override_owner_id: null,
      },
      {
        id: "i-2",
        override_name: null,
        override_category_id: null,
        override_category_set: 0,
        override_owner_id: null,
      },
      {
        id: "i-deleted",
        override_name: null,
        override_category_id: null,
        override_category_set: 0,
        override_owner_id: null,
      },
      {
        id: "i-single",
        override_name: null,
        override_category_id: null,
        override_category_set: 0,
        override_owner_id: null,
      },
    ]);

    await expect(
      db.runAsync(
        `UPDATE installments SET override_category_set = 2 WHERE id = 'i-2'`
      )
    ).rejects.toThrow();

    await expect(
      db.runAsync(
        `UPDATE installments SET override_category_id = 'missing-cat' WHERE id = 'i-2'`
      )
    ).rejects.toThrow();

    await expect(
      db.runAsync(
        `UPDATE installments SET override_owner_id = 'missing-owner' WHERE id = 'i-2'`
      )
    ).rejects.toThrow();

    await expect(
      db.runAsync(
        `UPDATE transactions SET template_amount = 0 WHERE id = 'tx-rec'`
      )
    ).rejects.toThrow();
  });
});
