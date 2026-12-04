import * as SQLite from "expo-sqlite";
import { DatabaseError } from "../errors";
import { syncInstallmentPaymentCacheInTxn } from "./installments";

type SqlRow = Record<string, string | number | null>;
export interface UndoSnapshot {
  readonly before: SqlRow;
  readonly after: SqlRow;
}

/** In-memory capability returned by a successful financial mutation. */
export interface UndoReceipt {
  readonly kind: "deletion" | "payment-reversal";
  readonly id: string;
}

interface UndoPayload {
  readonly kind: UndoReceipt["kind"];
  readonly id: string;
  readonly timestamp: string;
  readonly transaction: UndoSnapshot | null;
  readonly installments: readonly UndoSnapshot[];
  readonly payments: readonly UndoSnapshot[];
  consumed: boolean;
}

const payloads = new WeakMap<UndoReceipt, UndoPayload>();

export function makeUndoReceipt(
  input: Omit<UndoPayload, "consumed">
): UndoReceipt {
  const receipt = Object.freeze({ kind: input.kind, id: input.id });
  payloads.set(receipt, { ...input, consumed: false });
  return receipt;
}

function conflict(): never {
  throw new DatabaseError(
    "CONFLICT",
    "Não foi possível desfazer esta ação porque os dados foram alterados"
  );
}

async function selectById(
  db: SQLite.SQLiteDatabase,
  table: "transactions" | "installments" | "installment_payments",
  row: SqlRow
): Promise<SqlRow | null> {
  return db.getFirstAsync<SqlRow>(
    `SELECT * FROM ${table} WHERE id = ?`,
    row.id as string
  );
}

function sameState(current: SqlRow | null, expected: SqlRow): boolean {
  return Boolean(
    current &&
    Object.keys(expected).every((key) => current[key] === expected[key])
  );
}

function getPayload(
  receipt: UndoReceipt,
  kind: UndoReceipt["kind"]
): UndoPayload {
  const payload = payloads.get(receipt);
  if (!payload || payload.kind !== kind || payload.consumed) conflict();
  return payload;
}

export async function undoDeletion(
  db: SQLite.SQLiteDatabase,
  receipt: UndoReceipt
): Promise<void> {
  const payload = getPayload(receipt, "deletion");
  await db.withExclusiveTransactionAsync(async (txn) => {
    const transactionWasDeleted = payload.transaction !== null;
    if (payload.transaction) {
      const currentTransaction = await selectById(
        txn,
        "transactions",
        payload.transaction.before
      );
      if (!sameState(currentTransaction, payload.transaction.after)) conflict();
    } else {
      const activeParent = await txn.getFirstAsync<{ id: string }>(
        `SELECT id FROM transactions WHERE id = ? AND deleted_at IS NULL`,
        receipt.id
      );
      if (!activeParent) conflict();
    }
    const currentInstallments: SqlRow[] = [];
    for (const snapshot of payload.installments) {
      const current = await selectById(txn, "installments", snapshot.before);
      if (!sameState(current, snapshot.after)) conflict();
      currentInstallments.push(current!);
    }
    // Validate all targets and the unique active (transaction_id, number) key before writing.
    for (const row of currentInstallments) {
      const collision = await txn.getFirstAsync<{ id: string }>(
        `SELECT id FROM installments WHERE transaction_id = ? AND number = ? AND deleted_at IS NULL AND id != ?`,
        row.transaction_id as string,
        row.number as number,
        row.id as string
      );
      if (collision) conflict();
    }
    if (transactionWasDeleted && payload.transaction) {
      const result = await txn.runAsync(
        `UPDATE transactions SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at = ? AND updated_at = ?`,
        payload.transaction.before.updated_at as string,
        payload.transaction.before.id as string,
        payload.timestamp,
        payload.timestamp
      );
      if (result.changes !== 1) conflict();
    }
    for (const { before } of payload.installments) {
      const result = await txn.runAsync(
        `UPDATE installments SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at = ? AND updated_at = ?`,
        before.updated_at as string,
        before.id as string,
        payload.timestamp,
        payload.timestamp
      );
      if (result.changes !== 1) conflict();
    }
  });
  payload.consumed = true;
}

export async function undoPaymentReversal(
  db: SQLite.SQLiteDatabase,
  receipt: UndoReceipt
): Promise<void> {
  const payload = getPayload(receipt, "payment-reversal");
  const transactionSnapshot = payload.transaction;
  if (!transactionSnapshot) conflict();
  await db.withExclusiveTransactionAsync(async (txn) => {
    const transaction = await selectById(
      txn,
      "transactions",
      transactionSnapshot.before
    );
    if (
      !sameState(transaction, transactionSnapshot.after) ||
      transaction?.deleted_at !== null
    )
      conflict();
    const installmentSnapshot = payload.installments[0];
    const installmentBefore = installmentSnapshot.before;
    const installment = await selectById(
      txn,
      "installments",
      installmentBefore
    );
    if (
      !sameState(installment, installmentSnapshot.after) ||
      installment?.deleted_at !== null
    )
      conflict();
    const total = await txn.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM installment_payments WHERE installment_id = ? AND deleted_at IS NULL`,
      installmentBefore.id as string
    );
    const restoreTotal = payload.payments.reduce(
      (sum, payment) => sum + (payment.before.amount as number),
      0
    );
    if (
      (total?.total ?? 0) + restoreTotal >
      (installmentBefore.amount as number)
    )
      conflict();
    for (const { before, after } of payload.payments) {
      const current = await selectById(txn, "installment_payments", before);
      if (!sameState(current, after)) conflict();
    }
    for (const { before } of payload.payments) {
      const result = await txn.runAsync(
        `UPDATE installment_payments SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at = ? AND updated_at = ?`,
        before.updated_at as string,
        before.id as string,
        payload.timestamp,
        payload.timestamp
      );
      if (result.changes !== 1) conflict();
    }
    await syncInstallmentPaymentCacheInTxn(
      txn,
      installmentBefore.id as string,
      payload.timestamp
    );
  });
  payload.consumed = true;
}
