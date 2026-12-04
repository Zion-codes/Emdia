import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { undoDeletion, undoPaymentReversal } from "./undo";
import {
  registerInstallmentPayment,
  revertInstallmentPaymentWithUndo,
} from "./installments";
import { getSelfOwner } from "./owners";
import { createTransaction, deleteTransactionWithUndo } from "./transactions";

describe("undo repository", () => {
  let db: SQLite.SQLiteDatabase;
  beforeEach(async () => {
    db = await createTestDatabase();
  });
  afterEach(async () => {
    await db.closeAsync();
  });

  it("restores the same unpaid installments and transaction after deletion", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "Casa",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    const receipt = await deleteTransactionWithUndo(db, tx.id);
    expect(
      await db.getFirstAsync(
        "SELECT id FROM transactions WHERE id = ? AND deleted_at IS NULL",
        tx.id
      )
    ).toBeNull();
    await undoDeletion(db, receipt);
    expect(
      await db.getFirstAsync(
        "SELECT id FROM transactions WHERE id = ? AND deleted_at IS NULL",
        tx.id
      )
    ).not.toBeNull();
    expect(
      await db.getFirstAsync(
        "SELECT id FROM installments WHERE id = ? AND deleted_at IS NULL",
        tx.installments[0].id
      )
    ).not.toBeNull();
    await expect(undoDeletion(db, receipt)).rejects.toThrow(
      "Não foi possível desfazer"
    );
  });

  it("rejects deletion undo when the installment number was reused", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "Parcela recorrente",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
      recurrence: true,
    });
    const receipt = await deleteTransactionWithUndo(db, tx.id);
    const replacementId = "replacement-installment";
    const stamp = "2026-12-04T00:00:00.000Z";
    await db.runAsync(
      `INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, 0, ?, NULL, 'PENDING', ?, ?, NULL)`,
      replacementId,
      tx.id,
      1,
      20000,
      "2026-02-01",
      stamp,
      stamp
    );
    await expect(undoDeletion(db, receipt)).rejects.toThrow(
      "Não foi possível desfazer"
    );
    expect(
      await db.getFirstAsync(
        "SELECT id FROM installments WHERE id = ? AND deleted_at IS NOT NULL",
        tx.installments[0].id
      )
    ).not.toBeNull();
  });

  it("restores original partial-payment ledger IDs and dates after reversal", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "Conta",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
    });
    const installmentId = tx.installments[0].id;
    await registerInstallmentPayment(db, {
      installmentId,
      amount: 30,
      paidAt: "2026-01-11",
    });
    await registerInstallmentPayment(db, {
      installmentId,
      amount: 20,
      paidAt: "2026-02-11",
    });
    const before = await db.getAllAsync<{
      id: string;
      amount: number;
      paid_at: string;
    }>(
      "SELECT id, amount, paid_at FROM installment_payments WHERE installment_id = ? AND deleted_at IS NULL ORDER BY paid_at",
      installmentId
    );
    const { receipt } = await revertInstallmentPaymentWithUndo(
      db,
      installmentId,
      { confirmed: true }
    );
    await undoPaymentReversal(db, receipt);
    const after = await db.getAllAsync<{
      id: string;
      amount: number;
      paid_at: string;
    }>(
      "SELECT id, amount, paid_at FROM installment_payments WHERE installment_id = ? AND deleted_at IS NULL ORDER BY paid_at",
      installmentId
    );
    expect(after).toEqual(before);
    expect(
      (
        await db.getFirstAsync<{ paid_amount: number }>(
          "SELECT paid_amount FROM installments WHERE id = ?",
          installmentId
        )
      )?.paid_amount
    ).toBe(5000);
  });
});
