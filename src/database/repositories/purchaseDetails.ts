import type { SQLiteDatabase } from "expo-sqlite";
import { fromCents, toCents } from "../money";
import {
  listPaymentsByTransaction,
  type InstallmentPayment,
} from "./installments";
import { getOwnerById } from "./owners";
import {
  getTransactionById,
  type TransactionWithInstallments,
} from "./transactions";

interface PurchaseShare {
  transactionId: string;
  ownerName: string;
  amount: number;
}

export interface InstallmentPurchaseDetail {
  transaction: TransactionWithInstallments;
  ownerName: string;
  paidAmount: number;
  remainingAmount: number;
  settledCount: number;
  shares: PurchaseShare[];
  groupTotal: number;
  groupSettlement: { month: string; remainingAmount: number } | null;
  paymentsByInstallment: Record<string, InstallmentPayment[]>;
}

interface ShareRow {
  transactionId: string;
  ownerName: string;
  amountCents: number;
  monthlyRemainingCents: number;
}

export async function getInstallmentPurchaseDetail(
  db: SQLiteDatabase,
  transactionId: string
): Promise<InstallmentPurchaseDetail | null> {
  const transaction = await getTransactionById(db, transactionId);
  if (!transaction) return null;

  const owner = await getOwnerById(db, transaction.ownerId);
  if (!owner) return null;

  const { installments } = transaction;
  const paidCents = installments.reduce(
    (sum, item) => sum + toCents(item.paidAmount),
    0
  );
  const pending = installments.find((item) => item.status === "PENDING");
  const month = pending?.dueDate.slice(0, 7);
  const [rows, payments] = await Promise.all([
    transaction.groupId
      ? db.getAllAsync<ShareRow>(
          `SELECT t.id AS transactionId, o.name AS ownerName, t.amount AS amountCents,
                  COALESCE(SUM(i.amount - i.paid_amount), 0) AS monthlyRemainingCents
           FROM transactions t
           JOIN owners o ON o.id = t.owner_id
           LEFT JOIN installments i ON i.transaction_id = t.id AND i.deleted_at IS NULL
             AND i.status = 'PENDING' AND substr(i.due_date, 1, 7) = ?
           WHERE t.group_id = ? AND t.deleted_at IS NULL
           GROUP BY t.id
           ORDER BY o.is_self DESC, o.name COLLATE NOCASE, t.id`,
          month ?? null,
          transaction.groupId
        )
      : Promise.resolve<ShareRow[]>([]),
    listPaymentsByTransaction(db, transactionId),
  ]);
  const groupCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
  const monthlyRemainingCents = rows.reduce(
    (sum, row) => sum + row.monthlyRemainingCents,
    0
  );
  const paymentsByInstallment: Record<string, InstallmentPayment[]> = {};
  for (const payment of payments) {
    (paymentsByInstallment[payment.installmentId] ??= []).push(payment);
  }

  return {
    transaction,
    ownerName: owner.name,
    paidAmount: fromCents(paidCents),
    remainingAmount: fromCents(toCents(transaction.amount) - paidCents),
    settledCount: installments.filter((item) => item.status === "PAID").length,
    shares: rows.map(({ transactionId, ownerName, amountCents }) => ({
      transactionId,
      ownerName,
      amount: fromCents(amountCents),
    })),
    groupTotal: transaction.groupId
      ? fromCents(groupCents)
      : transaction.amount,
    groupSettlement:
      month && monthlyRemainingCents > 0
        ? { month, remainingAmount: fromCents(monthlyRemainingCents) }
        : null,
    paymentsByInstallment,
  };
}
