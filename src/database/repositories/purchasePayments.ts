import type { SQLiteDatabase } from "expo-sqlite";
import { resolvePaidAt } from "../dates";
import { DatabaseError } from "../errors";
import { toPositiveCents } from "../money";
import { nowIsoUtc } from "../utils";

export async function settlePurchaseBalance(
  db: SQLiteDatabase,
  transactionId: string,
  expectedRemainingAmount: number
): Promise<void> {
  const expectedCents = toPositiveCents(expectedRemainingAmount);
  const paidAt = resolvePaidAt();
  const timestamp = nowIsoUtc();
  const result = await db.runAsync(
    `UPDATE installments
     SET paid_amount = amount, status = 'PAID', paid_at = ?, updated_at = ?
     WHERE transaction_id = ? AND deleted_at IS NULL AND status = 'PENDING'
       AND transaction_id IN (SELECT id FROM transactions
                              WHERE id = ? AND recurrence = 0 AND deleted_at IS NULL)
       AND (SELECT SUM(amount - paid_amount) FROM installments
            WHERE transaction_id = ? AND status = 'PENDING' AND deleted_at IS NULL) = ?`,
    paidAt,
    timestamp,
    transactionId,
    transactionId,
    transactionId,
    expectedCents
  );
  if (result.changes === 0) {
    throw new DatabaseError(
      "CONFLICT",
      "O saldo mudou. Confira o valor atualizado antes de confirmar."
    );
  }
}
