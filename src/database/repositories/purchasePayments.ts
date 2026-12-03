import type { SQLiteDatabase } from "expo-sqlite";
import { resolvePaidAt } from "../dates";
import { DatabaseError } from "../errors";
import { toPositiveCents } from "../money";
import { nowIsoUtc } from "../utils";
import { recordInstallmentPaymentInTxn } from "./installments";

export async function settlePurchaseBalance(
  db: SQLiteDatabase,
  transactionId: string,
  expectedRemainingAmount: number
): Promise<void> {
  const expectedCents = toPositiveCents(expectedRemainingAmount);
  const paidAt = resolvePaidAt();
  const timestamp = nowIsoUtc();

  await db.withExclusiveTransactionAsync(async (txn) => {
    const txRow = await txn.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM transactions
       WHERE id = ? AND recurrence = 0 AND deleted_at IS NULL`,
      transactionId
    );

    if (!txRow) {
      throw new DatabaseError(
        "CONFLICT",
        "O saldo mudou. Confira o valor atualizado antes de confirmar."
      );
    }

    const pendingRows = await txn.getAllAsync<{
      id: string;
      amount: number;
      paid_amount: number;
    }>(
      `SELECT id, amount, paid_amount
       FROM installments
       WHERE transaction_id = ? AND status = 'PENDING' AND deleted_at IS NULL
       ORDER BY number ASC, id ASC`,
      transactionId
    );

    const totalRemainingCents = pendingRows.reduce(
      (sum, row) => sum + (row.amount - row.paid_amount),
      0
    );

    if (totalRemainingCents !== expectedCents) {
      throw new DatabaseError(
        "CONFLICT",
        "O saldo mudou. Confira o valor atualizado antes de confirmar."
      );
    }

    for (const row of pendingRows) {
      await recordInstallmentPaymentInTxn(txn, {
        installmentId: row.id,
        amountCents: row.amount - row.paid_amount,
        paidAt,
        timestamp,
      });
    }
  });
}
