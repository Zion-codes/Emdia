import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../tests/helpers/inMemorySqlite";
import {
  BACKUP_APP,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupOwnerRow,
  type BackupPayloadV1,
  exportDatabaseBackup,
  getUtf8ByteLength,
  MAX_BACKUP_FILE_SIZE_BYTES,
  MAX_BACKUP_NAME_LENGTH,
  MAX_BACKUP_NOTES_LENGTH,
  migrateBackupPayload,
  parseAndValidateBackup,
  restoreDatabaseBackup,
  summarizeBackup,
} from "./backup";
import { DatabaseError } from "./errors";
import {
  createCategory,
  deleteCategory,
  listCategories,
} from "./repositories/categories";
import { createOwner } from "./repositories/owners";
import { getMonthlySummary } from "./repositories/summary";
import {
  createTransaction,
  listTransactions,
} from "./repositories/transactions";
import * as recurrenceModule from "./recurrence";

async function seedFullSample(db: SQLite.SQLiteDatabase): Promise<void> {
  const ts = "2026-01-10T10:00:00.000Z";
  await db.execAsync(`
    INSERT INTO categories (id, name, color, icon, created_at, updated_at, deleted_at)
    VALUES
      ('cat-1', 'Moradia', '#112233', 'home', '${ts}', '${ts}', NULL),
      ('cat-deleted', 'Antiga', NULL, NULL, '${ts}', '${ts}', '${ts}');

    INSERT INTO owners (id, name, is_self, created_at, updated_at, deleted_at)
    VALUES
      ('owner-other', 'Maria', 0, '${ts}', '${ts}', NULL);

    INSERT INTO invoices (id, name, limit_amount, color, due_day, closing_day, created_at, updated_at, deleted_at)
    VALUES
      ('inv-1', 'Nubank', 500000, '#8A05BE', 10, 3, '${ts}', '${ts}', NULL),
      ('inv-2', 'Sem Fechamento', 100000, NULL, 15, NULL, '${ts}', '${ts}', NULL);

    INSERT INTO goals (id, since, amount, created_at, updated_at, deleted_at)
    VALUES
      ('goal-1', '2026-01', 150000, '${ts}', '${ts}', NULL),
      ('goal-deleted', '2026-01', 120000, '${ts}', '${ts}', '${ts}');

    INSERT INTO investments (id, name, type, institution, current_balance, notes, created_at, updated_at, deleted_at)
    VALUES
      ('invest-1', 'Tesouro Selic', 'Renda Fixa', 'XP', 250000, 'Reserva', '${ts}', '${ts}', NULL);

    INSERT INTO app_settings (key, value, created_at, updated_at, deleted_at)
    VALUES
      ('currency', 'BRL', '${ts}', '${ts}', NULL);

    INSERT INTO category_budgets (id, category_id, month, amount, created_at, updated_at, deleted_at)
    VALUES
      ('budget-1', 'cat-1', '2026-01', 200000, '${ts}', '${ts}', NULL),
      ('budget-deleted', 'cat-1', '2026-01', 150000, '${ts}', '${ts}', '${ts}');

    INSERT INTO transactions (id, name, type, amount, template_amount, category_id, owner_id, invoice_id, group_id, installments_count, recurrence, active, notes, created_at, updated_at, deleted_at)
    VALUES
      ('tx-1', 'Aluguel', 'EXPENSE', 180000, 180000, 'cat-1', 'owner-other', 'inv-1', NULL, 1, 1, 1, 'Mensal', '${ts}', '${ts}', NULL),
      ('tx-2', 'Sem Categoria', 'INCOME', 50000, NULL, NULL, 'owner-other', NULL, 'grp-1', 1, 0, 1, NULL, '${ts}', '${ts}', '${ts}');

    INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
    VALUES
      ('inst-1', 'tx-1', 1, 180000, 180000, '2026-01-10', '2026-01-10', 'PAID', '${ts}', '${ts}', NULL),
      ('inst-deleted', 'tx-1', 1, 180000, 0, '2026-01-10', NULL, 'PENDING', '${ts}', '${ts}', '${ts}');

    INSERT INTO installment_payments (id, installment_id, amount, paid_at, created_at, updated_at, deleted_at)
    VALUES
      ('pay-1', 'inst-1', 180000, '2026-01-10', '${ts}', '${ts}', NULL);

    INSERT INTO investment_contributions (id, investment_id, amount, contributed_at, notes, created_at, updated_at, deleted_at)
    VALUES
      ('contrib-1', 'invest-1', 50000, '2026-01-05', 'Aporte inicial', '${ts}', '${ts}', NULL);
  `);
}

describe("database backup", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("exports all 11 tables including soft-deleted records inside a transaction and summarizes counts", async () => {
    await seedFullSample(db);
    const txSpy = jest.spyOn(db, "withTransactionAsync");

    const payload = await exportDatabaseBackup(db);

    expect(txSpy).toHaveBeenCalledTimes(1);
    txSpy.mockRestore();

    expect(payload.app).toBe(BACKUP_APP);
    expect(payload.format).toBe(BACKUP_FORMAT);
    expect(payload.backupVersion).toBe(BACKUP_VERSION);
    expect(payload.schemaVersion).toBe(6);
    expect(payload.exportedAt).toBeTruthy();

    expect(payload.data.categories).toHaveLength(2);
    expect(
      payload.data.categories.some((item) => item.deleted_at !== null)
    ).toBe(true);
    expect(payload.data.owners).toHaveLength(2);
    expect(payload.data.invoices).toHaveLength(2);
    expect(payload.data.goals).toHaveLength(2);
    expect(payload.data.investments).toHaveLength(1);
    expect(payload.data.app_settings).toHaveLength(1);
    expect(payload.data.category_budgets).toHaveLength(2);
    expect(payload.data.transactions).toHaveLength(2);
    expect(payload.data.installments).toHaveLength(2);
    expect(payload.data.installment_payments).toHaveLength(1);
    expect(payload.data.investment_contributions).toHaveLength(1);

    const summary = summarizeBackup(payload);
    expect(summary.schemaVersion).toBe(6);
    expect(summary.backupVersion).toBe(1);
    expect(summary.totalRecords).toBe(18);
    expect(summary.counts.transactions).toBe(2);
  });

  it("parses and validates a valid exported backup", async () => {
    await seedFullSample(db);
    const payload = await exportDatabaseBackup(db);

    const validated = parseAndValidateBackup(JSON.stringify(payload));
    expect(validated).toEqual(payload);
  });

  it("accepts installment count boundaries and rejects invalid backups before restoration", async () => {
    await seedFullSample(db);
    const original = await exportDatabaseBackup(db);
    const withCount = (count: unknown): string =>
      JSON.stringify({
        ...original,
        data: {
          ...original.data,
          transactions: original.data.transactions.map((row, index) =>
            index === 0 ? { ...row, installments_count: count } : row
          ),
        },
      });

    for (const count of [1, 360]) {
      const parsed = parseAndValidateBackup(withCount(count));
      expect(parsed.data.transactions[0].installments_count).toBe(count);
    }

    const restoreSpy = jest.spyOn(db, "withExclusiveTransactionAsync");
    for (const count of [361, 0, -1, 1.5, null, "2"]) {
      await expect(async () => {
        const payload = parseAndValidateBackup(withCount(count));
        await restoreDatabaseBackup(db, payload);
      }).rejects.toThrow(/transactions\[0\]\.installments_count/);
    }
    expect(restoreSpy).not.toHaveBeenCalled();
    expect((await exportDatabaseBackup(db)).data).toEqual(original.data);
    restoreSpy.mockRestore();
  });

  it("rejects malformed headers, invalid row types, broken FKs and invalid self owners", async () => {
    await seedFullSample(db);
    const base = await exportDatabaseBackup(db);

    const expectValidationError = (fn: () => unknown): void => {
      try {
        fn();
        throw new Error("Expected DatabaseError");
      } catch (error) {
        expect(error).toBeInstanceOf(DatabaseError);
        expect((error as DatabaseError).code).toBe("VALIDATION_ERROR");
      }
    };

    expectValidationError(() => parseAndValidateBackup("   "));
    expectValidationError(() =>
      parseAndValidateBackup("x".repeat(MAX_BACKUP_FILE_SIZE_BYTES + 1))
    );
    expect(getUtf8ByteLength("aá€🚀\uD800")).toBe(1 + 2 + 3 + 4 + 3);
    expectValidationError(() =>
      parseAndValidateBackup("🚀".repeat(5 * 1024 * 1024 + 1))
    );
    expectValidationError(() => parseAndValidateBackup("{invalid-json"));
    expectValidationError(() => parseAndValidateBackup("[]"));
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, app: "other" }))
    );
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, format: "other" }))
    );
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, backupVersion: 2 }))
    );
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, schemaVersion: 0 }))
    );
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, schemaVersion: 4 }), 2)
    );
    expect(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, schemaVersion: 4 }), 2)
    ).toThrow("Versão de schema do backup (v4) é maior que a suportada (v2).");
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, schemaVersion: 1.5 }))
    );
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, exportedAt: "" }))
    );
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify({ ...base, data: null }))
    );
    expectValidationError(() =>
      parseAndValidateBackup(
        JSON.stringify({
          ...base,
          data: { ...base.data, categories: "invalid" },
        })
      )
    );
    expectValidationError(() =>
      parseAndValidateBackup(
        JSON.stringify({
          ...base,
          data: { ...base.data, categories: [null] },
        })
      )
    );

    const clone = (): BackupPayloadV1 =>
      JSON.parse(JSON.stringify(base)) as BackupPayloadV1;

    const badString = clone();
    badString.data.app_settings[0].value = 123 as unknown as string;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badString))
    );

    const badNullable = clone();
    badNullable.data.categories[0].color = 99 as unknown as string;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badNullable))
    );

    const badBinary = clone();
    badBinary.data.owners[0].is_self = 2;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badBinary))
    );

    const badDueDay = clone();
    badDueDay.data.invoices[0].due_day = 32;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badDueDay))
    );

    const badClosingDay = clone();
    badClosingDay.data.invoices[0].closing_day = 0;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badClosingDay))
    );

    const badTxType = clone();
    badTxType.data.transactions[0].type = "TRANSFER" as "INCOME";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badTxType))
    );

    const badInstallmentStatus = clone();
    badInstallmentStatus.data.installments[0].status = "OVERDUE" as "PENDING";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badInstallmentStatus))
    );

    const badPaidAmount = clone();
    badPaidAmount.data.installments[0].paid_amount = 999999;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badPaidAmount))
    );

    const noSelfOwner = clone();
    noSelfOwner.data.owners = noSelfOwner.data.owners.map((owner) => ({
      ...owner,
      is_self: 0,
    }));
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(noSelfOwner))
    );

    const twoSelfOwners = clone();
    twoSelfOwners.data.owners = twoSelfOwners.data.owners.map((owner) => ({
      ...owner,
      is_self: 1,
    }));
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(twoSelfOwners))
    );

    const brokenBudgetFk = clone();
    brokenBudgetFk.data.category_budgets[0].category_id = "missing-cat";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(brokenBudgetFk))
    );

    const brokenTxOwnerFk = clone();
    brokenTxOwnerFk.data.transactions[0].owner_id = "missing-owner";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(brokenTxOwnerFk))
    );

    const brokenTxCategoryFk = clone();
    brokenTxCategoryFk.data.transactions[0].category_id = "missing-cat";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(brokenTxCategoryFk))
    );

    const brokenTxInvoiceFk = clone();
    brokenTxInvoiceFk.data.transactions[0].invoice_id = "missing-inv";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(brokenTxInvoiceFk))
    );

    const brokenInstallmentFk = clone();
    brokenInstallmentFk.data.installments[0].transaction_id = "missing-tx";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(brokenInstallmentFk))
    );

    const brokenPaymentFk = clone();
    brokenPaymentFk.data.installment_payments[0].installment_id =
      "missing-inst";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(brokenPaymentFk))
    );

    const missingPaymentsV5 = JSON.parse(JSON.stringify(base)) as Record<
      string,
      unknown
    >;
    const v5Data = { ...(missingPaymentsV5.data as Record<string, unknown>) };
    delete v5Data.installment_payments;
    missingPaymentsV5.data = v5Data;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(missingPaymentsV5))
    );

    const inconsistentPayments = clone();
    inconsistentPayments.data.installment_payments.push({
      id: "pay-extra",
      installment_id: "inst-1",
      amount: 5000,
      paid_at: "2026-01-11",
      created_at: "2026-01-11T10:00:00.000Z",
      updated_at: "2026-01-11T10:00:00.000Z",
      deleted_at: null,
    });
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(inconsistentPayments))
    );

    const voidedPaymentValid = clone();
    voidedPaymentValid.data.installment_payments.push({
      id: "pay-voided",
      installment_id: "inst-deleted",
      amount: 1000,
      paid_at: "2026-01-11",
      created_at: "2026-01-11T10:00:00.000Z",
      updated_at: "2026-01-11T10:00:00.000Z",
      deleted_at: "2026-01-11T10:00:00.000Z",
    });
    expect(
      parseAndValidateBackup(JSON.stringify(voidedPaymentValid)).data
        .installment_payments
    ).toHaveLength(2);

    const brokenContributionFk = clone();
    brokenContributionFk.data.investment_contributions[0].investment_id =
      "missing-invest";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(brokenContributionFk))
    );

    const badGoalSince = clone();
    badGoalSince.data.goals[0].since = "2026-13";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badGoalSince))
    );

    const badBudgetMonth = clone();
    badBudgetMonth.data.category_budgets[0].month = "2026-00";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badBudgetMonth))
    );

    const badInstallmentDueDate = clone();
    badInstallmentDueDate.data.installments[0].due_date = "2026-02-30";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badInstallmentDueDate))
    );

    const oldInstallmentYear = clone();
    oldInstallmentYear.data.installments[0].due_date = "1969-12-31";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(oldInstallmentYear))
    );

    const futureInstallmentYear = clone();
    futureInstallmentYear.data.installments[0].due_date = "2101-01-01";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(futureInstallmentYear))
    );

    const badIsoTimestamp = clone();
    badIsoTimestamp.data.categories[0].created_at = "not-a-date";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badIsoTimestamp))
    );

    const badNullableIso = clone();
    badNullableIso.data.installments[0].paid_at = "2026-99-99T00:00:00.000Z";
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badNullableIso))
    );

    const dupCategoryId = clone();
    dupCategoryId.data.categories.push({ ...dupCategoryId.data.categories[0] });
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(dupCategoryId))
    );

    const dupSettingKey = clone();
    dupSettingKey.data.app_settings.push({
      ...dupSettingKey.data.app_settings[0],
    });
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(dupSettingKey))
    );

    const dupActiveGoal = clone();
    dupActiveGoal.data.goals.push({
      ...dupActiveGoal.data.goals[0],
      id: "goal-2",
    });
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(dupActiveGoal))
    );

    const dupActiveBudget = clone();
    dupActiveBudget.data.category_budgets.push({
      ...dupActiveBudget.data.category_budgets[0],
      id: "budget-2",
    });
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(dupActiveBudget))
    );

    const dupActiveInstallment = clone();
    dupActiveInstallment.data.installments.push({
      ...dupActiveInstallment.data.installments[0],
      id: "inst-2",
    });
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(dupActiveInstallment))
    );

    const longName = "a".repeat(MAX_BACKUP_NAME_LENGTH + 1);
    const badCategoryName = clone();
    badCategoryName.data.categories[0].name = longName;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badCategoryName))
    );

    const badTxName = clone();
    badTxName.data.transactions[0].name = longName;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badTxName))
    );

    const longNotes = "n".repeat(MAX_BACKUP_NOTES_LENGTH + 1);
    const badTxNotes = clone();
    badTxNotes.data.transactions[0].notes = longNotes;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badTxNotes))
    );

    const badInvestNotes = clone();
    badInvestNotes.data.investments[0].notes = longNotes;
    expectValidationError(() =>
      parseAndValidateBackup(JSON.stringify(badInvestNotes))
    );

    const validBoundary = clone();
    validBoundary.data.categories[0].name = "a".repeat(MAX_BACKUP_NAME_LENGTH);
    validBoundary.data.transactions[0].notes = "n".repeat(
      MAX_BACKUP_NOTES_LENGTH
    );
    expect(
      parseAndValidateBackup(JSON.stringify(validBoundary)).data.categories[0]
        .name
    ).toHaveLength(MAX_BACKUP_NAME_LENGTH);
  });

  it("migrates older schemaVersion payloads up to the target schema version", async () => {
    await seedFullSample(db);
    const backup = await exportDatabaseBackup(db);

    const parsedOlder = parseAndValidateBackup(
      JSON.stringify({ ...backup, schemaVersion: 5 }),
      6
    );
    expect(parsedOlder.schemaVersion).toBe(6);

    expect(
      migrateBackupPayload({ ...backup, schemaVersion: 5 }).schemaVersion
    ).toBe(6);
    expect(migrateBackupPayload(backup, 7, {}).schemaVersion).toBe(7);

    const migrated = migrateBackupPayload(backup, 7, {
      7: (tables) => ({
        ...tables,
        categories: tables.categories.map((cat) => ({
          ...cat,
          icon: cat.icon ?? "tag",
        })),
      }),
    });
    expect(migrated.schemaVersion).toBe(7);
    expect(migrated.data.categories[1].icon).toBe("tag");

    expect(() =>
      migrateBackupPayload({ ...backup, schemaVersion: 7 }, 6)
    ).toThrow("Versão de schema do backup (v7) é maior que a suportada (v6).");
  });

  it("rolls back entire restore when recurring installment step fails inside transaction", async () => {
    await seedFullSample(db);
    const backup = await exportDatabaseBackup(db);

    await db.execAsync(`
      DELETE FROM investment_contributions;
      DELETE FROM installment_payments;
      DELETE FROM installments;
      DELETE FROM transactions;
      DELETE FROM category_budgets;
      DELETE FROM app_settings;
      DELETE FROM investments;
      DELETE FROM goals;
      DELETE FROM invoices;
      DELETE FROM categories;
      INSERT INTO categories (id, name, color, icon, created_at, updated_at, deleted_at)
      VALUES ('keep-me', 'Preservada', NULL, NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL);
    `);

    const recurrenceSpy = jest
      .spyOn(recurrenceModule, "ensureRecurringInstallmentsInTransaction")
      .mockRejectedValueOnce(new Error("recurrence failure"));

    await expect(restoreDatabaseBackup(db, backup)).rejects.toThrow(
      "recurrence failure"
    );

    const preserved = await db.getFirstAsync<{ id: string }>(
      "SELECT id FROM categories WHERE id = 'keep-me'"
    );
    expect(preserved?.id).toBe("keep-me");
    recurrenceSpy.mockRestore();
  });

  it("restores all tables atomically, replaces previous data and runs recurring installment check", async () => {
    await seedFullSample(db);
    const backup = await exportDatabaseBackup(db);

    await db.execAsync(`
      DELETE FROM investment_contributions;
      DELETE FROM installment_payments;
      DELETE FROM installments;
      DELETE FROM transactions;
      DELETE FROM category_budgets;
      DELETE FROM app_settings;
      DELETE FROM investments;
      DELETE FROM goals;
      DELETE FROM invoices;
      DELETE FROM categories;
      INSERT INTO categories (id, name, color, icon, created_at, updated_at, deleted_at)
      VALUES ('extra-cat', 'Temporária', NULL, NULL, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', NULL);
    `);

    const result = await restoreDatabaseBackup(db, backup, {
      referenceDate: new Date("2026-03-15T12:00:00.000Z"),
    });

    expect(result.schemaVersion).toBe(6);
    expect(result.restoredCounts.categories).toBe(2);
    expect(result.restoredCounts.transactions).toBe(2);
    expect(result.recurrence.createdInstallmentsCount).toBe(2);

    const extraCat = await db.getFirstAsync<{ id: string }>(
      "SELECT id FROM categories WHERE id = 'extra-cat'"
    );
    expect(extraCat).toBeNull();

    const restoredInstallments = await db.getAllAsync<{
      number: number;
      due_date: string;
    }>(
      "SELECT number, due_date FROM installments WHERE deleted_at IS NULL ORDER BY number ASC"
    );
    expect(restoredInstallments).toHaveLength(3);
    expect(restoredInstallments.map((item) => item.number)).toEqual([1, 2, 3]);
  });

  it("migrates and restores backup when payload schemaVersion is older than database version", async () => {
    await seedFullSample(db);
    const backup = await exportDatabaseBackup(db);
    const olderBackup: BackupPayloadV1 = { ...backup, schemaVersion: 3 };

    await db.execAsync(`
      DELETE FROM investment_contributions;
      DELETE FROM installment_payments;
      DELETE FROM installments;
      DELETE FROM transactions;
      DELETE FROM category_budgets;
      DELETE FROM app_settings;
      DELETE FROM investments;
      DELETE FROM goals;
      DELETE FROM invoices;
      DELETE FROM categories;
      PRAGMA user_version = 4;
    `);

    const result = await restoreDatabaseBackup(db, olderBackup, {
      referenceDate: new Date("2026-03-15T12:00:00.000Z"),
    });

    expect(result.schemaVersion).toBe(4);
    expect(result.restoredCounts.categories).toBe(2);
  });

  it("rejects restore when backup schemaVersion is newer than database version without overwriting data", async () => {
    await seedFullSample(db);
    const backup = await exportDatabaseBackup(db);
    const mismatchedPayload: BackupPayloadV1 = {
      ...backup,
      schemaVersion: 7,
    };

    await expect(
      restoreDatabaseBackup(db, mismatchedPayload)
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    const preserved = await db.getFirstAsync<{ id: string }>(
      "SELECT id FROM categories WHERE id = 'cat-1'"
    );
    expect(preserved?.id).toBe("cat-1");
  });

  it("exports and restores the purchase date of card transactions", async () => {
    await seedFullSample(db);
    await db.execAsync(
      "UPDATE transactions SET purchase_date = '2026-11-28' WHERE id = 'tx-1'"
    );
    const backup = await exportDatabaseBackup(db);
    expect(
      backup.data.transactions.map((row) => [row.id, row.purchase_date])
    ).toEqual([
      ["tx-1", "2026-11-28"],
      ["tx-2", null],
    ]);

    await db.execAsync(`
      DELETE FROM investment_contributions;
      DELETE FROM installment_payments;
      DELETE FROM installments;
      DELETE FROM transactions;
    `);
    await restoreDatabaseBackup(
      db,
      parseAndValidateBackup(JSON.stringify(backup)),
      { referenceDate: new Date("2026-03-15T12:00:00.000Z") }
    );

    const restored = await db.getAllAsync<{
      id: string;
      purchase_date: string | null;
    }>("SELECT id, purchase_date FROM transactions ORDER BY id");
    expect(restored).toEqual([
      { id: "tx-1", purchase_date: "2026-11-28" },
      { id: "tx-2", purchase_date: null },
    ]);
  });

  it("renames only the exact legacy self owner name when migrating a v2 backup", async () => {
    await seedFullSample(db);
    const current = await exportDatabaseBackup(db);
    const owner = (
      name: string,
      isSelf: number,
      deletedAt: string | null
    ): BackupOwnerRow => ({
      id: `owner-${name}-${isSelf}-${deletedAt ?? "live"}`,
      name,
      is_self: isSelf,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
      deleted_at: deletedAt,
    });
    const legacy = (rows: BackupOwnerRow[]): string[] =>
      migrateBackupPayload({
        ...current,
        schemaVersion: 2,
        data: { ...current.data, owners: rows },
      }).data.owners.map((row) => row.name);

    expect(legacy([owner("EU", 1, null)])).toEqual(["Você"]);
    expect(legacy([owner("Ana", 1, null)])).toEqual(["Ana"]);
    expect(legacy([owner("Eu", 1, null)])).toEqual(["Eu"]);
    expect(legacy([owner("EU", 0, null)])).toEqual(["EU"]);
    expect(legacy([owner("EU", 1, "2026-02-01T00:00:00.000Z")])).toEqual([
      "EU",
    ]);
  });

  it("restores a backup from the previous schema version (v1, without purchase_date)", async () => {
    await seedFullSample(db);
    const current = await exportDatabaseBackup(db);
    const v1Transactions = current.data.transactions.map((row) => {
      const legacyRow: Record<string, unknown> = { ...row };
      delete legacyRow.purchase_date;
      return legacyRow;
    });
    const v1Json = JSON.stringify({
      ...current,
      schemaVersion: 1,
      data: { ...current.data, transactions: v1Transactions },
    });

    const parsed = parseAndValidateBackup(v1Json);
    expect(parsed.schemaVersion).toBe(6);
    expect(parsed.data.transactions.map((row) => row.purchase_date)).toEqual([
      null,
      null,
    ]);

    // O backup v1 também é aceito sem passar pela migração de payload.
    const v1Payload = JSON.parse(v1Json) as BackupPayloadV1;
    await db.execAsync(`
      DELETE FROM investment_contributions;
      DELETE FROM installment_payments;
      DELETE FROM installments;
      DELETE FROM transactions;
    `);
    const result = await restoreDatabaseBackup(db, v1Payload, {
      referenceDate: new Date("2026-03-15T12:00:00.000Z"),
    });
    expect(result.schemaVersion).toBe(6);
    expect(result.restoredCounts.transactions).toBe(2);

    const restored = await db.getAllAsync<{ purchase_date: string | null }>(
      "SELECT purchase_date FROM transactions"
    );
    expect(restored.map((row) => row.purchase_date)).toEqual([null, null]);
  });

  it("rejects an invalid purchase_date in the backup", async () => {
    await seedFullSample(db);
    const backup = await exportDatabaseBackup(db);
    const broken = {
      ...backup,
      data: {
        ...backup.data,
        transactions: backup.data.transactions.map((row, index) => ({
          ...row,
          purchase_date: index === 0 ? "2026-02-31" : null,
        })),
      },
    };

    expect(() => parseAndValidateBackup(JSON.stringify(broken))).toThrow(
      "Data inválida em transactions[0].purchase_date."
    );
  });

  it("normalizes legacy ISO timestamp paid_at values when parsing and restoring a v3 backup", async () => {
    const utcMinus3Ms = 3 * 60 * 60 * 1000;
    const spies = [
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

    try {
      await seedFullSample(db);
      const current = await exportDatabaseBackup(db);
      const v3Payload: BackupPayloadV1 = {
        ...current,
        schemaVersion: 3,
        data: {
          ...current.data,
          installments: [
            {
              ...current.data.installments[0],
              paid_at: "2026-12-01T01:00:00.000Z",
            },
            {
              ...current.data.installments[1],
              paid_at: null,
            },
          ],
        },
      };

      const parsed = parseAndValidateBackup(JSON.stringify(v3Payload));
      expect(parsed.schemaVersion).toBe(6);
      expect(parsed.data.installments.map((row) => row.paid_at)).toEqual([
        "2026-11-30",
        null,
      ]);
      expect(parsed.data.installment_payments).toEqual([
        expect.objectContaining({
          installment_id: "inst-1",
          amount: 180000,
          paid_at: "2026-11-30",
          deleted_at: null,
        }),
      ]);

      await restoreDatabaseBackup(db, v3Payload, {
        referenceDate: new Date("2026-03-15T12:00:00.000Z"),
      });

      const restoredRows = await db.getAllAsync<{
        id: string;
        paid_at: string | null;
      }>(
        "SELECT id, paid_at FROM installments WHERE id IN ('inst-1', 'inst-deleted') ORDER BY id"
      );
      expect(restoredRows).toEqual([
        { id: "inst-1", paid_at: "2026-11-30" },
        { id: "inst-deleted", paid_at: null },
      ]);
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });

  it("restores a v4 backup without installment_payments and generates payments from paid_amount", async () => {
    await seedFullSample(db);
    const current = await exportDatabaseBackup(db);
    const ts = "2026-01-10T10:00:00.000Z";
    const legacyData: Record<string, unknown> = {
      ...current.data,
      installments: [
        current.data.installments[0],
        {
          id: "inst-partial",
          transaction_id: "tx-1",
          number: 2,
          amount: 100000,
          paid_amount: 25000,
          due_date: "2026-02-10",
          paid_at: null,
          status: "PENDING",
          created_at: ts,
          updated_at: ts,
          deleted_at: null,
        },
        current.data.installments[1],
      ],
    };
    delete legacyData.installment_payments;

    const v4Raw = JSON.stringify({
      ...current,
      schemaVersion: 4,
      data: legacyData,
    });

    const parsed = parseAndValidateBackup(v4Raw);
    expect(parsed.schemaVersion).toBe(6);
    expect(parsed.data.installment_payments).toEqual([
      expect.objectContaining({
        installment_id: "inst-1",
        amount: 180000,
        paid_at: "2026-01-10",
        deleted_at: null,
      }),
      expect.objectContaining({
        installment_id: "inst-partial",
        amount: 25000,
        paid_at: "2026-02-10",
        deleted_at: null,
      }),
    ]);

    const v4Payload = JSON.parse(v4Raw) as BackupPayloadV1;
    const result = await restoreDatabaseBackup(db, v4Payload, {
      referenceDate: new Date("2026-01-15T12:00:00.000Z"),
    });
    expect(result.schemaVersion).toBe(6);
    expect(result.restoredCounts.installment_payments).toBe(2);

    const restoredPayments = await db.getAllAsync<{
      installment_id: string;
      amount: number;
      paid_at: string;
    }>(
      `SELECT installment_id, amount, paid_at
       FROM installment_payments
       ORDER BY installment_id`
    );
    expect(restoredPayments).toEqual([
      { installment_id: "inst-1", amount: 180000, paid_at: "2026-01-10" },
      { installment_id: "inst-partial", amount: 25000, paid_at: "2026-02-10" },
    ]);
  });

  it("exports and restores occurrence overrides and template_amount, and migrates v5 backups", async () => {
    await seedFullSample(db);
    const self = (await db.getFirstAsync<{ id: string }>(
      "SELECT id FROM owners WHERE is_self = 1 AND deleted_at IS NULL"
    ))!;
    await db.execAsync(`
      INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, override_name, override_category_id, override_category_set, override_owner_id, created_at, updated_at, deleted_at)
      VALUES ('inst-2', 'tx-1', 2, 195000, 0, '2026-02-10', NULL, 'PENDING', 'Aluguel Fev', NULL, 1, '${self.id}', '2026-01-10T10:00:00.000Z', '2026-01-10T10:00:00.000Z', NULL);
    `);

    const exported = await exportDatabaseBackup(db);
    const parsedRoundTrip = parseAndValidateBackup(JSON.stringify(exported));
    expect(parsedRoundTrip.data.transactions[0].template_amount).toBe(180000);
    expect(
      parsedRoundTrip.data.installments.find((i) => i.id === "inst-2")
    ).toMatchObject({
      override_name: "Aluguel Fev",
      override_category_id: null,
      override_category_set: 1,
      override_owner_id: self.id,
    });

    await restoreDatabaseBackup(db, parsedRoundTrip, {
      referenceDate: new Date("2026-02-15T12:00:00.000Z"),
    });
    const instAfter = await db.getFirstAsync<{
      override_name: string | null;
      override_category_id: string | null;
      override_category_set: number;
      override_owner_id: string | null;
    }>(
      "SELECT override_name, override_category_id, override_category_set, override_owner_id FROM installments WHERE id = 'inst-2'"
    );
    expect(instAfter).toEqual({
      override_name: "Aluguel Fev",
      override_category_id: null,
      override_category_set: 1,
      override_owner_id: self.id,
    });

    // Restaura backup v5 (sem template_amount nem colunas de override): deriva template_amount da última parcela ativa.
    const v5Transactions = exported.data.transactions.map((row) => {
      const copy: Record<string, unknown> = { ...row };
      delete copy.template_amount;
      return copy;
    });
    const v5Installments = [...exported.data.installments]
      .reverse()
      .map((row) => {
        const copy: Record<string, unknown> = { ...row };
        delete copy.override_name;
        delete copy.override_category_id;
        delete copy.override_category_set;
        delete copy.override_owner_id;
        return copy;
      });
    const v5TxNoInst = {
      ...v5Transactions[0],
      id: "tx-no-inst",
      name: "Recorrente sem parcela ativa",
      amount: 7700,
    };
    const v5Json = JSON.stringify({
      ...exported,
      schemaVersion: 5,
      data: {
        ...exported.data,
        transactions: [...v5Transactions, v5TxNoInst],
        installments: [
          ...v5Installments,
          {
            ...v5Installments[0],
            id: "inst-deleted-v5",
            transaction_id: "tx-no-inst",
            number: 99,
            amount: 99999,
            deleted_at: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });
    const parsedV5 = parseAndValidateBackup(v5Json);
    expect(parsedV5.schemaVersion).toBe(6);
    expect(parsedV5.data.transactions[0].template_amount).toBe(195000);
    expect(
      parsedV5.data.transactions.find((t) => t.id === "tx-no-inst")
        ?.template_amount
    ).toBe(7700);
    expect(parsedV5.data.installments[0]).toMatchObject({
      override_name: null,
      override_category_id: null,
      override_category_set: 0,
      override_owner_id: null,
    });

    const v5Result = await restoreDatabaseBackup(
      db,
      parseAndValidateBackup(
        JSON.stringify({
          ...exported,
          schemaVersion: 5,
          data: {
            ...exported.data,
            transactions: v5Transactions,
            installments: v5Installments,
          },
        })
      ),
      { referenceDate: new Date("2026-03-15T12:00:00.000Z") }
    );
    expect(v5Result.schemaVersion).toBe(6);
    const inst3 = await db.getFirstAsync<{ amount: number }>(
      "SELECT amount FROM installments WHERE transaction_id = 'tx-1' AND number = 3 AND deleted_at IS NULL"
    );
    expect(inst3?.amount).toBe(195000);

    // Rejeita inconsistências nas colunas v6
    const badCatSet = JSON.parse(JSON.stringify(exported)) as BackupPayloadV1;
    badCatSet.data.installments[0].override_category_id = "cat-1";
    badCatSet.data.installments[0].override_category_set = 0;
    expect(() => parseAndValidateBackup(JSON.stringify(badCatSet))).toThrow(
      "Override de categoria inconsistente"
    );

    const badOverrideCatFk = JSON.parse(
      JSON.stringify(exported)
    ) as BackupPayloadV1;
    badOverrideCatFk.data.installments[0].override_category_id = "missing-cat";
    badOverrideCatFk.data.installments[0].override_category_set = 1;
    expect(() =>
      parseAndValidateBackup(JSON.stringify(badOverrideCatFk))
    ).toThrow("referencia categoria inexistente em override");

    const badOverrideOwnerFk = JSON.parse(
      JSON.stringify(exported)
    ) as BackupPayloadV1;
    badOverrideOwnerFk.data.installments[0].override_owner_id = "missing-owner";
    expect(() =>
      parseAndValidateBackup(JSON.stringify(badOverrideOwnerFk))
    ).toThrow("referencia responsável inexistente em override");

    const badNonRecTemplate = JSON.parse(
      JSON.stringify(exported)
    ) as BackupPayloadV1;
    badNonRecTemplate.data.transactions[1].template_amount = 1000;
    expect(() =>
      parseAndValidateBackup(JSON.stringify(badNonRecTemplate))
    ).toThrow("não pode ter template_amount");

    const missingRecTemplate = JSON.parse(
      JSON.stringify(exported)
    ) as BackupPayloadV1;
    missingRecTemplate.data.transactions[0].template_amount = null;
    expect(() =>
      parseAndValidateBackup(JSON.stringify(missingRecTemplate))
    ).toThrow("sem template_amount");
  });

  it("exports and restores a category deleted with history, keeping transactions and past budgets", async () => {
    jest.setSystemTime(new Date(2026, 10, 15, 12));
    const owner = await createOwner(db, { name: "Bia" });
    const category = await createCategory(db, {
      name: "Educação",
      color: "#112233",
      budget: 400,
      month: "2026-08",
    });
    await createTransaction(db, {
      name: "Curso",
      type: "EXPENSE",
      amount: 100,
      ownerId: owner.id,
      categoryId: category.id,
      dueDate: "2026-09-10",
    });
    await deleteCategory(db, category.id);

    const exported = await exportDatabaseBackup(db);
    const parsed = parseAndValidateBackup(JSON.stringify(exported));
    expect(parsed.data.categories).toMatchObject([
      { id: category.id, deleted_at: expect.any(String) },
    ]);
    expect(parsed.data.transactions[0].category_id).toBe(category.id);

    const target = await createTestDatabase();
    try {
      await restoreDatabaseBackup(target, parsed, {
        referenceDate: new Date(2026, 10, 15, 12),
      });

      expect(await listCategories(target)).toEqual([]);
      const [item] = await listTransactions(target, { month: "2026-09" });
      expect(item).toMatchObject({
        categoryId: category.id,
        categoryName: "Educação",
      });
      const september = await getMonthlySummary(target, { month: "2026-09" });
      expect(september.categoryBudgets).toMatchObject([
        { categoryId: category.id, budgetAmount: 400 },
      ]);
      expect(
        (await getMonthlySummary(target, { month: "2026-11" })).categoryBudgets
      ).toEqual([]);
    } finally {
      await target.closeAsync();
    }
  });
});
