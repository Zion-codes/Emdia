import * as SQLite from "expo-sqlite";
import {
  assertMonthKey,
  getMonthDateRange,
  resolvePaidAt,
  toLocalDateKey,
} from "../dates";
import { DatabaseError } from "../errors";
import { effectiveOccurrenceSql } from "../effectiveOccurrence";
import { fromCents, toPositiveCents } from "../money";
import { generateUuid, nowIsoUtc } from "../utils";
import { makeUndoReceipt, type UndoReceipt, type UndoSnapshot } from "./undo";

export type InstallmentStatus = "PENDING" | "PAID";

export interface InstallmentPayment {
  id: string;
  installmentId: string;
  amount: number;
  paidAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface InstallmentPaymentCacheState {
  paidAmountCents: number;
  status: InstallmentStatus;
  paidAt: string | null;
}

export interface Installment {
  id: string;
  transactionId: string;
  number: number;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string;
  paidAt: string | null;
  status: InstallmentStatus;
  isOverdue: boolean;
  effectiveName: string;
  effectiveCategoryId: string | null;
  effectiveOwnerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterPaymentInput {
  installmentId: string;
  amount: number;
  paidAt?: string;
}

export interface SettleInstallmentOptions {
  confirmed: boolean;
  paidAt?: string;
}

export interface RevertInstallmentOptions {
  confirmed: boolean;
}

export interface GroupSettlementOptions {
  confirmed: boolean;
  installmentNumber?: number;
  month?: string;
  paidAt?: string;
}

interface InstallmentRow {
  id: string;
  transaction_id: string;
  number: number;
  amount: number;
  paid_amount: number;
  due_date: string;
  paid_at: string | null;
  status: InstallmentStatus;
  effective_name: string;
  effective_category_id: string | null;
  effective_owner_id: string;
  created_at: string;
  updated_at: string;
}

const EFFECTIVE_SQL = effectiveOccurrenceSql("i", "t");

interface InstallmentPaymentRow {
  id: string;
  installment_id: string;
  amount: number;
  paid_at: string;
  created_at: string;
  updated_at: string;
}

function mapInstallmentPaymentRow(
  row: InstallmentPaymentRow
): InstallmentPayment {
  return {
    id: row.id,
    installmentId: row.installment_id,
    amount: fromCents(row.amount),
    paidAt: row.paid_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function syncInstallmentPaymentCacheInTxn(
  txn: SQLite.SQLiteDatabase,
  installmentId: string,
  timestamp: string
): Promise<InstallmentPaymentCacheState> {
  const aggregate = (await txn.getFirstAsync<{
    installment_amount: number;
    total_paid: number;
    last_paid_at: string | null;
  }>(
    `SELECT
       i.amount AS installment_amount,
       COALESCE(SUM(ip.amount), 0) AS total_paid,
       MAX(ip.paid_at) AS last_paid_at
     FROM installments i
     LEFT JOIN installment_payments ip
       ON ip.installment_id = i.id AND ip.deleted_at IS NULL
     WHERE i.id = ? AND i.deleted_at IS NULL
     GROUP BY i.id`,
    installmentId
  ))!;

  const paidAmountCents = aggregate.total_paid;
  const isSettled = paidAmountCents >= aggregate.installment_amount;
  const status: InstallmentStatus = isSettled ? "PAID" : "PENDING";
  const paidAt = isSettled ? aggregate.last_paid_at : null;

  await txn.runAsync(
    `UPDATE installments
     SET paid_amount = ?, status = ?, paid_at = ?, updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`,
    paidAmountCents,
    status,
    paidAt,
    timestamp,
    installmentId
  );

  return { paidAmountCents, status, paidAt };
}

export async function recordInstallmentPaymentInTxn(
  txn: SQLite.SQLiteDatabase,
  input: {
    installmentId: string;
    amountCents: number;
    paidAt: string;
    timestamp: string;
  }
): Promise<InstallmentPaymentCacheState> {
  await txn.runAsync(
    `INSERT INTO installment_payments (
       id,
       installment_id,
       amount,
       paid_at,
       created_at,
       updated_at,
       deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    generateUuid(),
    input.installmentId,
    input.amountCents,
    input.paidAt,
    input.timestamp,
    input.timestamp
  );

  return syncInstallmentPaymentCacheInTxn(
    txn,
    input.installmentId,
    input.timestamp
  );
}

export async function voidInstallmentPaymentsInTxn(
  txn: SQLite.SQLiteDatabase,
  installmentId: string,
  timestamp: string
): Promise<InstallmentPaymentCacheState> {
  await txn.runAsync(
    `UPDATE installment_payments
     SET deleted_at = ?, updated_at = ?
     WHERE installment_id = ? AND deleted_at IS NULL`,
    timestamp,
    timestamp,
    installmentId
  );

  return syncInstallmentPaymentCacheInTxn(txn, installmentId, timestamp);
}

function mapInstallmentRow(row: InstallmentRow, todayKey: string): Installment {
  const remainingCents = row.amount - row.paid_amount;

  return {
    id: row.id,
    transactionId: row.transaction_id,
    number: row.number,
    amount: fromCents(row.amount),
    paidAmount: fromCents(row.paid_amount),
    remainingAmount: fromCents(remainingCents),
    dueDate: row.due_date,
    paidAt: row.paid_at,
    status: row.status,
    isOverdue: row.status === "PENDING" && row.due_date.slice(0, 10) < todayKey,
    effectiveName: row.effective_name,
    effectiveCategoryId: row.effective_category_id,
    effectiveOwnerId: row.effective_owner_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateRequiredId(id: string, message: string): string {
  const trimmed = id.trim();
  if (trimmed.length === 0) {
    throw new DatabaseError("VALIDATION_ERROR", message);
  }

  return trimmed;
}

function assertConfirmed(confirmed: boolean, message: string): void {
  if (!confirmed) {
    throw new DatabaseError("VALIDATION_ERROR", message);
  }
}

async function getActiveInstallmentRow(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<InstallmentRow> {
  const row = await db.getFirstAsync<InstallmentRow>(
    `SELECT
       i.id,
       i.transaction_id,
       i.number,
       i.amount,
       i.paid_amount,
       i.due_date,
       i.paid_at,
       i.status,
       ${EFFECTIVE_SQL.name} AS effective_name,
       ${EFFECTIVE_SQL.categoryId} AS effective_category_id,
       ${EFFECTIVE_SQL.ownerId} AS effective_owner_id,
       i.created_at,
       i.updated_at
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     WHERE i.id = ? AND i.deleted_at IS NULL AND t.deleted_at IS NULL`,
    id
  );

  if (!row) {
    throw new DatabaseError("NOT_FOUND", "Parcela não encontrada.");
  }

  return row;
}

function buildGroupFilter(
  groupId: string,
  options: GroupSettlementOptions
): { whereSql: string; params: (string | number)[] } {
  const trimmedGroupId = validateRequiredId(
    groupId,
    "O identificador do grupo é obrigatório."
  );

  const clauses: string[] = [
    "t.group_id = ?",
    "t.deleted_at IS NULL",
    "i.deleted_at IS NULL",
  ];
  const params: (string | number)[] = [trimmedGroupId];

  if (options.installmentNumber !== undefined) {
    if (
      !Number.isInteger(options.installmentNumber) ||
      options.installmentNumber < 1
    ) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "O número da parcela deve ser um inteiro maior ou igual a 1."
      );
    }

    clauses.push("i.number = ?");
    params.push(options.installmentNumber);
  }

  if (options.month !== undefined) {
    const validMonth = assertMonthKey(options.month);
    const range = getMonthDateRange(validMonth);
    clauses.push("substr(i.due_date, 1, 10) BETWEEN ? AND ?");
    params.push(range.start, range.end);
  }

  return {
    whereSql: clauses.join(" AND "),
    params,
  };
}

export async function getInstallmentById(
  db: SQLite.SQLiteDatabase,
  id: string,
  referenceDate: Date = new Date()
): Promise<Installment | null> {
  const row = await db.getFirstAsync<InstallmentRow>(
    `SELECT
       i.id,
       i.transaction_id,
       i.number,
       i.amount,
       i.paid_amount,
       i.due_date,
       i.paid_at,
       i.status,
       ${EFFECTIVE_SQL.name} AS effective_name,
       ${EFFECTIVE_SQL.categoryId} AS effective_category_id,
       ${EFFECTIVE_SQL.ownerId} AS effective_owner_id,
       i.created_at,
       i.updated_at
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     WHERE i.id = ? AND i.deleted_at IS NULL AND t.deleted_at IS NULL`,
    id
  );

  if (!row) {
    return null;
  }

  return mapInstallmentRow(row, toLocalDateKey(referenceDate));
}

export async function listInstallmentsByTransaction(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  referenceDate: Date = new Date()
): Promise<Installment[]> {
  const txRow = await db.getFirstAsync<{ id: string }>(
    `SELECT id
     FROM transactions
     WHERE id = ? AND deleted_at IS NULL`,
    transactionId
  );

  if (!txRow) {
    throw new DatabaseError("NOT_FOUND", "Lançamento não encontrado.");
  }

  const rows = await db.getAllAsync<InstallmentRow>(
    `SELECT
       i.id,
       i.transaction_id,
       i.number,
       i.amount,
       i.paid_amount,
       i.due_date,
       i.paid_at,
       i.status,
       ${EFFECTIVE_SQL.name} AS effective_name,
       ${EFFECTIVE_SQL.categoryId} AS effective_category_id,
       ${EFFECTIVE_SQL.ownerId} AS effective_owner_id,
       i.created_at,
       i.updated_at
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     WHERE i.transaction_id = ? AND i.deleted_at IS NULL
     ORDER BY i.number ASC`,
    transactionId
  );

  const todayKey = toLocalDateKey(referenceDate);
  return rows.map((row) => mapInstallmentRow(row, todayKey));
}

export async function listInstallmentPayments(
  db: SQLite.SQLiteDatabase,
  installmentId: string
): Promise<InstallmentPayment[]> {
  const validId = validateRequiredId(
    installmentId,
    "O identificador da parcela é obrigatório."
  );

  const rows = await db.getAllAsync<InstallmentPaymentRow>(
    `SELECT id, installment_id, amount, paid_at, created_at, updated_at
     FROM installment_payments
     WHERE installment_id = ? AND deleted_at IS NULL
     ORDER BY paid_at ASC, created_at ASC, id ASC`,
    validId
  );

  return rows.map(mapInstallmentPaymentRow);
}

export async function listPaymentsByTransaction(
  db: SQLite.SQLiteDatabase,
  transactionId: string
): Promise<InstallmentPayment[]> {
  const validId = validateRequiredId(
    transactionId,
    "O identificador do lançamento é obrigatório."
  );

  const rows = await db.getAllAsync<InstallmentPaymentRow>(
    `SELECT ip.id, ip.installment_id, ip.amount, ip.paid_at, ip.created_at, ip.updated_at
     FROM installment_payments ip
     INNER JOIN installments i ON i.id = ip.installment_id
     WHERE i.transaction_id = ?
       AND i.deleted_at IS NULL
       AND ip.deleted_at IS NULL
     ORDER BY ip.paid_at ASC, ip.created_at ASC, ip.id ASC`,
    validId
  );

  return rows.map(mapInstallmentPaymentRow);
}

export async function registerInstallmentPayment(
  db: SQLite.SQLiteDatabase,
  input: RegisterPaymentInput
): Promise<Installment> {
  const installmentId = validateRequiredId(
    input.installmentId,
    "O identificador da parcela é obrigatório."
  );
  const paymentCents = toPositiveCents(input.amount);
  const resolvedPaidAt = resolvePaidAt(input.paidAt);
  let updatedRow: InstallmentRow | null = null;

  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await getActiveInstallmentRow(txn, installmentId);

    if (existing.status === "PAID") {
      throw new DatabaseError("CONFLICT", "Esta parcela já está quitada.");
    }

    const remainingCents = existing.amount - existing.paid_amount;
    if (paymentCents > remainingCents) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "O valor do pagamento excede o saldo restante da parcela."
      );
    }

    const timestamp = nowIsoUtc();
    const cache = await recordInstallmentPaymentInTxn(txn, {
      installmentId: existing.id,
      amountCents: paymentCents,
      paidAt: resolvedPaidAt,
      timestamp,
    });

    updatedRow = {
      ...existing,
      paid_amount: cache.paidAmountCents,
      status: cache.status,
      paid_at: cache.paidAt,
      updated_at: timestamp,
    };
  });

  return mapInstallmentRow(
    updatedRow as unknown as InstallmentRow,
    toLocalDateKey()
  );
}

export async function settleInstallment(
  db: SQLite.SQLiteDatabase,
  id: string,
  options: SettleInstallmentOptions
): Promise<Installment> {
  assertConfirmed(
    options.confirmed === true,
    "Confirmação explícita é obrigatória para quitar a parcela."
  );

  const validId = validateRequiredId(
    id,
    "O identificador da parcela é obrigatório."
  );
  const resolvedPaidAt = resolvePaidAt(options.paidAt);
  let updatedRow: InstallmentRow | null = null;

  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await getActiveInstallmentRow(txn, validId);

    if (existing.status === "PAID") {
      throw new DatabaseError("CONFLICT", "Esta parcela já está quitada.");
    }

    const timestamp = nowIsoUtc();
    const cache = await recordInstallmentPaymentInTxn(txn, {
      installmentId: existing.id,
      amountCents: existing.amount - existing.paid_amount,
      paidAt: resolvedPaidAt,
      timestamp,
    });

    updatedRow = {
      ...existing,
      paid_amount: cache.paidAmountCents,
      status: cache.status,
      paid_at: cache.paidAt,
      updated_at: timestamp,
    };
  });

  return mapInstallmentRow(
    updatedRow as unknown as InstallmentRow,
    toLocalDateKey()
  );
}

export async function revertInstallmentPayment(
  db: SQLite.SQLiteDatabase,
  id: string,
  options: RevertInstallmentOptions
): Promise<Installment> {
  return revertInstallmentPaymentInternal(
    db,
    id,
    options,
    false
  ) as Promise<Installment>;
}

export async function revertInstallmentPaymentWithUndo(
  db: SQLite.SQLiteDatabase,
  id: string,
  options: RevertInstallmentOptions
): Promise<{ installment: Installment; receipt: UndoReceipt }> {
  return revertInstallmentPaymentInternal(db, id, options, true) as Promise<{
    installment: Installment;
    receipt: UndoReceipt;
  }>;
}

async function revertInstallmentPaymentInternal(
  db: SQLite.SQLiteDatabase,
  id: string,
  options: RevertInstallmentOptions,
  captureUndo: boolean
): Promise<Installment | { installment: Installment; receipt: UndoReceipt }> {
  assertConfirmed(
    options.confirmed === true,
    "Confirmação explícita é obrigatória para reverter o pagamento."
  );

  const validId = validateRequiredId(
    id,
    "O identificador da parcela é obrigatório."
  );
  let updatedRow: InstallmentRow | null = null;
  let receipt: UndoReceipt | undefined;

  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await getActiveInstallmentRow(txn, validId);
    const installmentBefore = captureUndo
      ? await txn.getFirstAsync<Record<string, string | number | null>>(
          `SELECT * FROM installments WHERE id = ?`,
          validId
        )
      : null;
    const transactionBefore = captureUndo
      ? await txn.getFirstAsync<Record<string, string | number | null>>(
          `SELECT * FROM transactions WHERE id = ?`,
          existing.transaction_id
        )
      : null;
    const paymentRows = captureUndo
      ? await txn.getAllAsync<Record<string, string | number | null>>(
          `SELECT * FROM installment_payments WHERE installment_id = ? AND deleted_at IS NULL`,
          validId
        )
      : [];

    if (existing.status === "PENDING" && existing.paid_amount === 0) {
      throw new DatabaseError(
        "CONFLICT",
        "Esta parcela não possui pagamento para reverter."
      );
    }

    const timestamp = nowIsoUtc();
    const cache = await voidInstallmentPaymentsInTxn(
      txn,
      existing.id,
      timestamp
    );

    updatedRow = {
      ...existing,
      paid_amount: cache.paidAmountCents,
      status: cache.status,
      paid_at: cache.paidAt,
      updated_at: timestamp,
    };
    if (captureUndo) {
      const installmentAfter = await txn.getFirstAsync<
        Record<string, string | number | null>
      >(`SELECT * FROM installments WHERE id = ?`, validId);
      const transactionAfter = await txn.getFirstAsync<
        Record<string, string | number | null>
      >(`SELECT * FROM transactions WHERE id = ?`, existing.transaction_id);
      const paymentSnapshots: UndoSnapshot[] = [];
      for (const before of paymentRows) {
        const after = await txn.getFirstAsync<
          Record<string, string | number | null>
        >(
          `SELECT * FROM installment_payments WHERE id = ?`,
          before.id as string
        );
        if (after?.deleted_at === timestamp)
          paymentSnapshots.push({ before, after });
      }
      receipt = makeUndoReceipt({
        kind: "payment-reversal",
        id: validId,
        timestamp,
        transaction: { before: transactionBefore!, after: transactionAfter! },
        installments: [
          { before: installmentBefore!, after: installmentAfter! },
        ],
        payments: paymentSnapshots,
      });
    }
  });

  const installment = mapInstallmentRow(
    updatedRow as unknown as InstallmentRow,
    toLocalDateKey()
  );
  return captureUndo ? { installment, receipt: receipt! } : installment;
}

async function listGroupInstallmentRows(
  db: SQLite.SQLiteDatabase,
  whereSql: string,
  params: (string | number)[]
): Promise<InstallmentRow[]> {
  return db.getAllAsync<InstallmentRow>(
    `SELECT
       i.id,
       i.transaction_id,
       i.number,
       i.amount,
       i.paid_amount,
       i.due_date,
       i.paid_at,
       i.status,
       ${EFFECTIVE_SQL.name} AS effective_name,
       ${EFFECTIVE_SQL.categoryId} AS effective_category_id,
       ${EFFECTIVE_SQL.ownerId} AS effective_owner_id,
       i.created_at,
       i.updated_at
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     WHERE ${whereSql}
     ORDER BY i.due_date ASC, i.number ASC, i.id ASC`,
    ...params
  );
}

export async function settleTransactionGroup(
  db: SQLite.SQLiteDatabase,
  groupId: string,
  options: GroupSettlementOptions & { expectedRemainingAmount?: number }
): Promise<Installment[]> {
  assertConfirmed(
    options.confirmed === true,
    "Confirmação explícita é obrigatória para quitar o grupo."
  );

  const filter = buildGroupFilter(groupId, options);
  const resolvedPaidAt = resolvePaidAt(options.paidAt);
  let rows: InstallmentRow[] = [];

  await db.withExclusiveTransactionAsync(async (txn) => {
    const groupRow = await txn.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM transactions
       WHERE group_id = ? AND deleted_at IS NULL
       LIMIT 1`,
      groupId.trim()
    );

    if (!groupRow) {
      throw new DatabaseError(
        "NOT_FOUND",
        "Grupo de lançamentos não encontrado."
      );
    }

    const matchingRows = await listGroupInstallmentRows(
      txn,
      filter.whereSql,
      filter.params
    );

    if (matchingRows.length === 0) {
      throw new DatabaseError(
        "NOT_FOUND",
        "Nenhuma parcela encontrada para os critérios informados."
      );
    }

    if (options.expectedRemainingAmount !== undefined) {
      const remaining = matchingRows.reduce(
        (sum, row) => sum + row.amount - row.paid_amount,
        0
      );
      if (remaining !== toPositiveCents(options.expectedRemainingAmount)) {
        throw new DatabaseError(
          "CONFLICT",
          "O saldo mudou. Confira o valor atualizado antes de confirmar."
        );
      }
    }

    const timestamp = nowIsoUtc();
    for (const row of matchingRows.filter(
      (item) => item.status === "PENDING"
    )) {
      await recordInstallmentPaymentInTxn(txn, {
        installmentId: row.id,
        amountCents: row.amount - row.paid_amount,
        paidAt: resolvedPaidAt,
        timestamp,
      });
    }

    rows = await listGroupInstallmentRows(txn, filter.whereSql, filter.params);
  });

  const todayKey = toLocalDateKey();
  return rows.map((row) => mapInstallmentRow(row, todayKey));
}

export async function revertTransactionGroup(
  db: SQLite.SQLiteDatabase,
  groupId: string,
  options: GroupSettlementOptions
): Promise<Installment[]> {
  assertConfirmed(
    options.confirmed === true,
    "Confirmação explícita é obrigatória para reverter o grupo."
  );

  const filter = buildGroupFilter(groupId, options);
  let rows: InstallmentRow[] = [];

  await db.withExclusiveTransactionAsync(async (txn) => {
    const groupRow = await txn.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM transactions
       WHERE group_id = ? AND deleted_at IS NULL
       LIMIT 1`,
      groupId.trim()
    );

    if (!groupRow) {
      throw new DatabaseError(
        "NOT_FOUND",
        "Grupo de lançamentos não encontrado."
      );
    }

    const matchingRows = await listGroupInstallmentRows(
      txn,
      filter.whereSql,
      filter.params
    );

    if (matchingRows.length === 0) {
      throw new DatabaseError(
        "NOT_FOUND",
        "Nenhuma parcela encontrada para os critérios informados."
      );
    }

    const timestamp = nowIsoUtc();
    for (const row of matchingRows.filter(
      (item) => item.status === "PAID" || item.paid_amount > 0
    )) {
      await voidInstallmentPaymentsInTxn(txn, row.id, timestamp);
    }

    rows = await listGroupInstallmentRows(txn, filter.whereSql, filter.params);
  });

  const todayKey = toLocalDateKey();
  return rows.map((row) => mapInstallmentRow(row, todayKey));
}
