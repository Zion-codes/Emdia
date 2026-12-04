import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import {
  makeUndoReceipt,
  undoDeletion,
  undoPaymentReversal,
  type UndoReceipt,
} from "./undo";
import {
  registerInstallmentPayment,
  revertInstallmentPaymentWithUndo,
  settleInstallment,
} from "./installments";
import { getSelfOwner } from "./owners";
import { createTransaction, deleteTransactionWithUndo } from "./transactions";

async function undoWithReportedZeroChanges(
  db: SQLite.SQLiteDatabase,
  sqlPrefix: string,
  undo: () => Promise<void>
): Promise<void> {
  const realExclusive = db.withExclusiveTransactionAsync.bind(db);
  const exclusiveSpy = jest
    .spyOn(db, "withExclusiveTransactionAsync")
    .mockImplementation((task) =>
      realExclusive((txn) => {
        const wrapped = new Proxy(txn, {
          get(target, property) {
            const original = Reflect.get(target, property, target);
            if (property === "runAsync" && typeof original === "function") {
              return async (source: string, ...params: unknown[]) => {
                const result = (await Reflect.apply(original, target, [
                  source,
                  ...params,
                ])) as SQLite.SQLiteRunResult;
                return source.startsWith(sqlPrefix)
                  ? { ...result, changes: 0 }
                  : result;
              };
            }
            return typeof original === "function"
              ? original.bind(target)
              : original;
          },
        });
        return task(wrapped);
      })
    );
  try {
    await undo();
  } finally {
    exclusiveSpy.mockRestore();
  }
}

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
    const deleted = await createTransaction(db, {
      name: "Alterado após exclusão",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
    });
    const deletedReceipt = await deleteTransactionWithUndo(db, deleted.id);
    await db.runAsync(
      "UPDATE transactions SET name = ?, updated_at = ? WHERE id = ?",
      "Edição posterior",
      "2026-02-01T00:00:00.000Z",
      deleted.id
    );
    await expect(undoDeletion(db, deletedReceipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );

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

  it("rolls back deletion restoration when a compare-and-set changes no rows", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "CAS transaction",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    const receipt = await deleteTransactionWithUndo(db, tx.id);
    await expect(
      undoWithReportedZeroChanges(
        db,
        "UPDATE transactions SET deleted_at = NULL",
        () => undoDeletion(db, receipt)
      )
    ).rejects.toThrow("Não foi possível desfazer");
    expect(
      await db.getFirstAsync(
        "SELECT id FROM transactions WHERE id = ? AND deleted_at IS NOT NULL",
        tx.id
      )
    ).not.toBeNull();

    const second = await createTransaction(db, {
      name: "CAS installment",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    const secondReceipt = await deleteTransactionWithUndo(db, second.id);
    await expect(
      undoWithReportedZeroChanges(
        db,
        "UPDATE installments SET deleted_at = NULL",
        () => undoDeletion(db, secondReceipt)
      )
    ).rejects.toThrow("Não foi possível desfazer");
    expect(
      await db.getFirstAsync(
        "SELECT id FROM transactions WHERE id = ? AND deleted_at IS NOT NULL",
        second.id
      )
    ).not.toBeNull();
  });

  it("rejects invalid, stale-parent and edited installment deletion receipts", async () => {
    await expect(
      undoDeletion(db, { kind: "deletion", id: "missing" } as UndoReceipt)
    ).rejects.toThrow("Não foi possível desfazer");
    const wrongKindReceipt = makeUndoReceipt({
      kind: "deletion",
      id: "wrong-kind",
      timestamp: "2026-02-01T00:00:00.000Z",
      transaction: null,
      installments: [],
      payments: [],
    });
    await expect(undoPaymentReversal(db, wrongKindReceipt)).rejects.toThrow(
      "Não foi possível desfazer"
    );
    const missingSnapshot = makeUndoReceipt({
      kind: "payment-reversal",
      id: "missing-snapshot",
      timestamp: "2026-02-01T00:00:00.000Z",
      transaction: null,
      installments: [],
      payments: [],
    });
    await expect(undoPaymentReversal(db, missingSnapshot)).rejects.toThrow(
      "Não foi possível desfazer"
    );
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "Parcial",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    await registerInstallmentPayment(db, {
      installmentId: tx.installments[0].id,
      amount: 20,
      paidAt: "2026-01-11",
    });
    const missingParentReceipt = await deleteTransactionWithUndo(db, tx.id);
    await db.runAsync(
      "UPDATE transactions SET deleted_at = ? WHERE id = ?",
      "2026-02-01T00:00:00.000Z",
      tx.id
    );
    await expect(undoDeletion(db, missingParentReceipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );

    const emptyReceipt = makeUndoReceipt({
      kind: "deletion",
      id: "no-parent",
      timestamp: "2026-02-01T00:00:00.000Z",
      transaction: null,
      installments: [],
      payments: [],
    });
    await expect(undoDeletion(db, emptyReceipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );

    const edited = await createTransaction(db, {
      name: "Parcela alterada",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    await registerInstallmentPayment(db, {
      installmentId: edited.installments[0].id,
      amount: 20,
      paidAt: "2026-01-11",
    });
    const editedReceipt = await deleteTransactionWithUndo(db, edited.id);
    await db.runAsync(
      "UPDATE installments SET due_date = ?, updated_at = ? WHERE id = ?",
      "2026-02-01",
      "2026-02-01T00:00:00.000Z",
      edited.installments[1].id
    );
    await expect(undoDeletion(db, editedReceipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );
  });

  it("restores only rows changed by deletion and keeps partial, paid and older tombstones", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "Histórico",
      type: "EXPENSE",
      amount: 400,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
      installmentsCount: 4,
    });
    await registerInstallmentPayment(db, {
      installmentId: tx.installments[0].id,
      amount: 25,
      paidAt: "2026-01-11",
    });
    await settleInstallment(db, tx.installments[1].id, {
      confirmed: true,
      paidAt: "2026-01-12",
    });
    await db.runAsync(
      "UPDATE installments SET deleted_at = ?, updated_at = ? WHERE id = ?",
      "2026-01-13T00:00:00.000Z",
      "2026-01-13T00:00:00.000Z",
      tx.installments[2].id
    );

    const receipt = await deleteTransactionWithUndo(db, tx.id);
    await undoDeletion(db, receipt);

    const rows = await db.getAllAsync<{
      id: string;
      paid_amount: number;
      deleted_at: string | null;
    }>(
      "SELECT id, paid_amount, deleted_at FROM installments WHERE transaction_id = ? ORDER BY number",
      tx.id
    );
    expect(rows.map((row) => row.deleted_at)).toEqual([
      null,
      null,
      "2026-01-13T00:00:00.000Z",
      null,
    ]);
    expect(rows[0].paid_amount).toBe(2500);
    expect(rows[1].paid_amount).toBe(10000);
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

  it("rejects payment undo after a later payment and preserves that later payment", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "Conflito",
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
    const { receipt } = await revertInstallmentPaymentWithUndo(
      db,
      installmentId,
      {
        confirmed: true,
      }
    );
    await registerInstallmentPayment(db, {
      installmentId,
      amount: 20,
      paidAt: "2026-02-11",
    });
    await expect(undoPaymentReversal(db, receipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );
    const activePayments = await db.getAllAsync<{ amount: number }>(
      "SELECT amount FROM installment_payments WHERE installment_id = ? AND deleted_at IS NULL",
      installmentId
    );
    expect(activePayments).toEqual([{ amount: 2000 }]);
  });

  it("rejects reversal undo when its installment or ledger snapshot changed", async () => {
    const owner = await getSelfOwner(db);
    const installmentChanged = await createTransaction(db, {
      name: "Parcela alterada após estorno",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
    });
    await registerInstallmentPayment(db, {
      installmentId: installmentChanged.installments[0].id,
      amount: 30,
      paidAt: "2026-01-11",
    });
    const installmentReceipt = await revertInstallmentPaymentWithUndo(
      db,
      installmentChanged.installments[0].id,
      { confirmed: true }
    );
    await db.runAsync(
      "UPDATE installments SET due_date = ?, updated_at = ? WHERE id = ?",
      "2026-02-01",
      "2026-02-01T00:00:00.000Z",
      installmentChanged.installments[0].id
    );
    await expect(
      undoPaymentReversal(db, installmentReceipt.receipt)
    ).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );

    const paymentChanged = await createTransaction(db, {
      name: "Ledger alterado após estorno",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
    });
    await registerInstallmentPayment(db, {
      installmentId: paymentChanged.installments[0].id,
      amount: 30,
      paidAt: "2026-01-11",
    });
    const paymentReceipt = await revertInstallmentPaymentWithUndo(
      db,
      paymentChanged.installments[0].id,
      { confirmed: true }
    );
    await db.runAsync(
      "UPDATE installment_payments SET amount = ?, updated_at = ? WHERE installment_id = ?",
      2500,
      "2026-02-01T00:00:00.000Z",
      paymentChanged.installments[0].id
    );
    await expect(
      undoPaymentReversal(db, paymentReceipt.receipt)
    ).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );
  });

  it("rolls back payment restoration when a compare-and-set changes no rows", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "CAS payment",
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
    const { receipt } = await revertInstallmentPaymentWithUndo(
      db,
      installmentId,
      {
        confirmed: true,
      }
    );
    await expect(
      undoWithReportedZeroChanges(
        db,
        "UPDATE installment_payments SET deleted_at = NULL",
        () => undoPaymentReversal(db, receipt)
      )
    ).rejects.toThrow("Não foi possível desfazer");
    expect(
      await db.getFirstAsync(
        "SELECT id FROM installment_payments WHERE installment_id = ? AND deleted_at IS NOT NULL",
        installmentId
      )
    ).not.toBeNull();
    expect(
      (
        await db.getFirstAsync<{ paid_amount: number }>(
          "SELECT paid_amount FROM installments WHERE id = ?",
          installmentId
        )
      )?.paid_amount
    ).toBe(0);
  });

  it("rejects restoring payments when the transaction changed or the limit would be exceeded", async () => {
    const owner = await getSelfOwner(db);
    const tx = await createTransaction(db, {
      name: "Limite",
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
    const { receipt } = await revertInstallmentPaymentWithUndo(
      db,
      installmentId,
      {
        confirmed: true,
      }
    );
    await db.runAsync(
      "UPDATE transactions SET name = ?, updated_at = ? WHERE id = ?",
      "Editada",
      "2026-02-01T00:00:00.000Z",
      tx.id
    );
    await expect(undoPaymentReversal(db, receipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );

    const second = await createTransaction(db, {
      name: "Limite excedido",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-01",
      ownerId: owner!.id,
    });
    const secondInstallment = second.installments[0].id;
    await registerInstallmentPayment(db, {
      installmentId: secondInstallment,
      amount: 30,
      paidAt: "2026-01-11",
    });
    const { receipt: secondReceipt } = await revertInstallmentPaymentWithUndo(
      db,
      secondInstallment,
      { confirmed: true }
    );
    await db.runAsync(
      `INSERT INTO installment_payments (id, installment_id, amount, paid_at, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      "payment-over-cap",
      secondInstallment,
      8000,
      "2026-02-11",
      "2026-02-11T00:00:00.000Z",
      "2026-02-11T00:00:00.000Z"
    );
    await expect(undoPaymentReversal(db, secondReceipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );

    await db.runAsync(
      "UPDATE transactions SET name = ?, updated_at = ? WHERE id = ?",
      "Limite",
      tx.updatedAt,
      tx.id
    );
    await registerInstallmentPayment(db, {
      installmentId,
      amount: 80,
      paidAt: "2026-02-11",
    });
    await expect(undoPaymentReversal(db, receipt)).rejects.toThrow(
      "Não foi possível desfazer esta ação porque os dados foram alterados"
    );
    const activePayments = await db.getAllAsync<{ amount: number }>(
      "SELECT amount FROM installment_payments WHERE installment_id = ? AND deleted_at IS NULL",
      installmentId
    );
    expect(activePayments).toEqual([{ amount: 8000 }]);
  });
});
