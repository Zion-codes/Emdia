import * as SQLite from "expo-sqlite";
import { formatCurrency, toMonthKey } from "../../shared/utils/format";
import {
  addMonthsToMonthKey,
  getMonthDateRange,
  normalizeDateKey,
  toLocalDateKey,
} from "../dates";
import { DatabaseError } from "../errors";
import { effectiveOccurrenceSql } from "../effectiveOccurrence";
import { fromCents } from "../money";
import { generateUuid, nowIsoUtc } from "../utils";

export interface Owner {
  id: string;
  name: string;
  isSelf: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOwnerInput {
  name: string;
}

export interface UpdateOwnerInput {
  name: string;
}

export type OwnerStatementPeriod =
  "current_month" | "next_month" | "range" | "all";

export type OwnerStatementTypeFilter = "INCOME" | "EXPENSE";

export interface OwnerStatementFilter {
  ownerId: string;
  period: OwnerStatementPeriod;
  from?: string;
  to?: string;
  type?: OwnerStatementTypeFilter;
  includeOverdue?: boolean;
  page?: number;
  pageSize?: number;
  referenceDate?: Date;
}

export interface OwnerStatementItem {
  installmentId: string;
  transactionId: string;
  transactionName: string;
  type: "INCOME" | "EXPENSE";
  number: number;
  installmentsCount: number;
  amount: number;
  paidAmount: number;
  dueDate: string;
  paidAt: string | null;
  status: "PENDING" | "PAID";
  isOverdue: boolean;
  categoryName: string | null;
  invoiceName: string | null;
}

/**
 * Totais do extrato separados por tipo. Entradas (INCOME) e saídas (EXPENSE)
 * nunca se misturam: pendente de uma entrada é "a receber", pago é
 * "recebido". Atraso só existe para saídas, como na Início.
 */
export interface OwnerStatementTotals {
  incomeTotal: number;
  expenseTotal: number;
  netTotal: number;
  /** Entradas ainda não recebidas (saldo em aberto). */
  incomePendingTotal: number;
  /** Entradas já recebidas. */
  incomePaidTotal: number;
  /** Saídas ainda não pagas (saldo em aberto). */
  expensePendingTotal: number;
  /** Saídas já pagas. */
  expensePaidTotal: number;
  /** Saídas pendentes vencidas antes de hoje. */
  expenseOverdueTotal: number;
  totalCount: number;
}

export interface OwnerStatement {
  owner: Owner;
  period: OwnerStatementPeriod;
  page: number;
  pageSize: number;
  totalPages: number;
  items: OwnerStatementItem[];
  totals: OwnerStatementTotals;
}

export interface BuildOwnerShareSummaryOptions {
  mode: "total" | "detailed";
  periodLabel: string;
  type?: OwnerStatementTypeFilter;
  formatMoney?: (value: number) => string;
}

export const MAX_SHARE_DETAIL_ITEMS = 200;

export function ownerShareTitle(owner: Owner): string {
  return owner.isSelf ? "Seu extrato" : `Extrato de ${owner.name}`;
}

interface OwnerRow {
  id: string;
  name: string;
  is_self: number;
  created_at: string;
  updated_at: string;
}

interface StatementItemRow {
  installment_id: string;
  transaction_id: string;
  transaction_name: string;
  type: "INCOME" | "EXPENSE";
  number: number;
  installments_count: number;
  amount: number;
  paid_amount: number;
  due_date: string;
  paid_at: string | null;
  status: "PENDING" | "PAID";
  is_overdue: number;
  category_name: string | null;
  invoice_name: string | null;
}

interface StatementTotalsRow {
  income_total: number;
  expense_total: number;
  income_pending_total: number;
  income_paid_total: number;
  expense_pending_total: number;
  expense_paid_total: number;
  expense_overdue_total: number;
  total_count: number;
}

function mapOwnerRow(row: OwnerRow): Owner {
  return {
    id: row.id,
    name: row.name,
    isSelf: row.is_self === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateOwnerName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "O nome do responsável é obrigatório."
    );
  }

  return trimmed;
}

async function assertOwnerExists(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<OwnerRow> {
  const row = await db.getFirstAsync<OwnerRow>(
    `SELECT id, name, is_self, created_at, updated_at
     FROM owners
     WHERE id = ? AND deleted_at IS NULL`,
    id
  );

  if (!row) {
    throw new DatabaseError("NOT_FOUND", "Responsável não encontrado.");
  }

  return row;
}

export async function listOwners(db: SQLite.SQLiteDatabase): Promise<Owner[]> {
  const rows = await db.getAllAsync<OwnerRow>(
    `SELECT id, name, is_self, created_at, updated_at
     FROM owners
     WHERE deleted_at IS NULL
     ORDER BY is_self DESC, name COLLATE NOCASE ASC`
  );

  return rows.map(mapOwnerRow);
}

export async function getOwnerById(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<Owner | null> {
  const row = await db.getFirstAsync<OwnerRow>(
    `SELECT id, name, is_self, created_at, updated_at
     FROM owners
     WHERE id = ? AND deleted_at IS NULL`,
    id
  );

  return row ? mapOwnerRow(row) : null;
}

export async function getSelfOwner(
  db: SQLite.SQLiteDatabase
): Promise<Owner | null> {
  const row = await db.getFirstAsync<OwnerRow>(
    `SELECT id, name, is_self, created_at, updated_at
     FROM owners
     WHERE is_self = 1 AND deleted_at IS NULL
     LIMIT 1`
  );

  return row ? mapOwnerRow(row) : null;
}

export async function createOwner(
  db: SQLite.SQLiteDatabase,
  input: CreateOwnerInput
): Promise<Owner> {
  const name = validateOwnerName(input.name);
  const id = generateUuid();
  const timestamp = nowIsoUtc();

  await db.runAsync(
    `INSERT INTO owners (id, name, is_self, created_at, updated_at, deleted_at)
     VALUES (?, ?, 0, ?, ?, NULL)`,
    id,
    name,
    timestamp,
    timestamp
  );

  return {
    id,
    name,
    isSelf: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function updateOwner(
  db: SQLite.SQLiteDatabase,
  id: string,
  input: UpdateOwnerInput
): Promise<Owner> {
  const existing = await assertOwnerExists(db, id);
  const name = validateOwnerName(input.name);
  const timestamp = nowIsoUtc();

  await db.runAsync(
    `UPDATE owners
     SET name = ?, updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`,
    name,
    timestamp,
    id
  );

  return {
    id: existing.id,
    name,
    isSelf: existing.is_self === 1,
    createdAt: existing.created_at,
    updatedAt: timestamp,
  };
}

export async function updateSelfOwnerName(
  db: SQLite.SQLiteDatabase,
  name: string
): Promise<Owner> {
  const selfOwner = await getSelfOwner(db);

  if (!selfOwner) {
    throw new DatabaseError("NOT_FOUND", "Responsável padrão não encontrado.");
  }

  const trimmed = validateOwnerName(name);
  const timestamp = nowIsoUtc();

  await db.runAsync(
    `UPDATE owners
     SET name = ?, updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`,
    trimmed,
    timestamp,
    selfOwner.id
  );

  return {
    ...selfOwner,
    name: trimmed,
    updatedAt: timestamp,
  };
}

export async function deleteOwner(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await assertOwnerExists(txn, id);

    if (existing.is_self === 1) {
      throw new DatabaseError(
        "FORBIDDEN",
        'Não é possível excluir o responsável padrão "Você".'
      );
    }

    const linkedRow = (await txn.getFirstAsync<{ has_linked: number }>(
      `SELECT (
         EXISTS (
           SELECT 1
           FROM transactions
           WHERE owner_id = ? AND deleted_at IS NULL
         )
         OR EXISTS (
           SELECT 1
           FROM installments i
           INNER JOIN transactions t ON t.id = i.transaction_id
           WHERE i.override_owner_id = ?
             AND i.deleted_at IS NULL
             AND t.deleted_at IS NULL
         )
       ) AS has_linked`,
      id,
      id
    )) as { has_linked: number };

    if (linkedRow.has_linked === 1) {
      throw new DatabaseError(
        "CONFLICT",
        "Não é possível excluir um responsável com lançamentos vinculados."
      );
    }

    const timestamp = nowIsoUtc();
    await txn.runAsync(
      `UPDATE owners
       SET deleted_at = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      timestamp,
      timestamp,
      id
    );
  });
}

function resolvePeriodRange(
  filter: OwnerStatementFilter,
  referenceDate: Date
): { start: string; end: string } | null {
  if (filter.period === "all") {
    return null;
  }

  if (filter.period === "current_month") {
    return getMonthDateRange(toMonthKey(referenceDate));
  }

  if (filter.period === "next_month") {
    return getMonthDateRange(addMonthsToMonthKey(toMonthKey(referenceDate), 1));
  }

  if (!filter.from || !filter.to) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "Informe as datas inicial e final do período."
    );
  }

  const start = normalizeDateKey(filter.from);
  const end = normalizeDateKey(filter.to);

  if (start > end) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "A data inicial não pode ser maior que a data final."
    );
  }

  return { start, end };
}

export async function getOwnerStatement(
  db: SQLite.SQLiteDatabase,
  filter: OwnerStatementFilter
): Promise<OwnerStatement> {
  const ownerRow = await assertOwnerExists(db, filter.ownerId);
  const owner = mapOwnerRow(ownerRow);

  const page = filter.page ?? 1;
  const pageSize = filter.pageSize ?? 20;

  if (!Number.isInteger(page) || page < 1) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "A página deve ser um número inteiro maior ou igual a 1."
    );
  }

  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "O tamanho da página deve ser um número inteiro maior ou igual a 1."
    );
  }

  const referenceDate = filter.referenceDate ?? new Date();
  const todayKey = toLocalDateKey(referenceDate);
  const range = resolvePeriodRange(filter, referenceDate);

  const effective = effectiveOccurrenceSql("i", "t");
  const whereClauses: string[] = [
    `(${effective.ownerId}) = ?`,
    "t.deleted_at IS NULL",
    "i.deleted_at IS NULL",
  ];
  const whereParams: (string | number)[] = [owner.id];

  if (filter.type !== undefined) {
    whereClauses.push("t.type = ?");
    whereParams.push(filter.type);
  }

  if (range !== null) {
    if (filter.includeOverdue) {
      whereClauses.push(
        "(substr(i.due_date, 1, 10) BETWEEN ? AND ? OR (i.status = 'PENDING' AND substr(i.due_date, 1, 10) < ?))"
      );
      whereParams.push(range.start, range.end, todayKey);
    } else {
      whereClauses.push("substr(i.due_date, 1, 10) BETWEEN ? AND ?");
      whereParams.push(range.start, range.end);
    }
  }

  const whereSql = whereClauses.join(" AND ");

  const totalsRow = (await db.getFirstAsync<StatementTotalsRow>(
    `SELECT
       COUNT(*) AS total_count,
       COALESCE(SUM(CASE WHEN t.type = 'INCOME' THEN i.amount ELSE 0 END), 0) AS income_total,
       COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN i.amount ELSE 0 END), 0) AS expense_total,
       COALESCE(SUM(CASE WHEN t.type = 'INCOME' AND i.status = 'PENDING' THEN i.amount - i.paid_amount ELSE 0 END), 0) AS income_pending_total,
       COALESCE(SUM(CASE WHEN t.type = 'INCOME' THEN i.paid_amount ELSE 0 END), 0) AS income_paid_total,
       COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' AND i.status = 'PENDING' THEN i.amount - i.paid_amount ELSE 0 END), 0) AS expense_pending_total,
       COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN i.paid_amount ELSE 0 END), 0) AS expense_paid_total,
       COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' AND i.status = 'PENDING' AND substr(i.due_date, 1, 10) < ? THEN i.amount - i.paid_amount ELSE 0 END), 0) AS expense_overdue_total
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     WHERE ${whereSql}`,
    todayKey,
    ...whereParams
  )) as StatementTotalsRow;

  const offset = (page - 1) * pageSize;
  const itemRows = await db.getAllAsync<StatementItemRow>(
    `SELECT
       i.id AS installment_id,
       t.id AS transaction_id,
       ${effective.name} AS transaction_name,
       t.type AS type,
       i.number AS number,
       t.installments_count AS installments_count,
       i.amount AS amount,
       i.paid_amount AS paid_amount,
       i.due_date AS due_date,
       i.paid_at AS paid_at,
       i.status AS status,
       CASE
         WHEN t.type = 'EXPENSE' AND i.status = 'PENDING' AND substr(i.due_date, 1, 10) < ? THEN 1
         ELSE 0
       END AS is_overdue,
       c.name AS category_name,
       inv.name AS invoice_name
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     LEFT JOIN categories c ON c.id = (${effective.categoryId})
     LEFT JOIN invoices inv ON inv.id = t.invoice_id AND inv.deleted_at IS NULL
     WHERE ${whereSql}
     ORDER BY is_overdue DESC, i.due_date ASC, i.number ASC
     LIMIT ? OFFSET ?`,
    todayKey,
    ...whereParams,
    pageSize,
    offset
  );

  const items: OwnerStatementItem[] = itemRows.map((row) => ({
    installmentId: row.installment_id,
    transactionId: row.transaction_id,
    transactionName: row.transaction_name,
    type: row.type,
    number: row.number,
    installmentsCount: row.installments_count,
    amount: fromCents(row.amount),
    paidAmount: fromCents(row.paid_amount),
    dueDate: row.due_date,
    paidAt: row.paid_at,
    status: row.status,
    isOverdue: row.is_overdue === 1,
    categoryName: row.category_name,
    invoiceName: row.invoice_name,
  }));

  const netCents = totalsRow.income_total - totalsRow.expense_total;
  const totalPages = Math.max(1, Math.ceil(totalsRow.total_count / pageSize));

  return {
    owner,
    period: filter.period,
    page,
    pageSize,
    totalPages,
    items,
    totals: {
      incomeTotal: fromCents(totalsRow.income_total),
      expenseTotal: fromCents(totalsRow.expense_total),
      netTotal: fromCents(netCents),
      incomePendingTotal: fromCents(totalsRow.income_pending_total),
      incomePaidTotal: fromCents(totalsRow.income_paid_total),
      expensePendingTotal: fromCents(totalsRow.expense_pending_total),
      expensePaidTotal: fromCents(totalsRow.expense_paid_total),
      expenseOverdueTotal: fromCents(totalsRow.expense_overdue_total),
      totalCount: totalsRow.total_count,
    },
  };
}

function getItemStatusLabel(item: OwnerStatementItem): string {
  if (item.status === "PAID") {
    return "Pago";
  }

  if (item.isOverdue) {
    return "Em atraso";
  }

  return "Pendente";
}

function formatDueDate(dueDate: string, withYear: boolean): string {
  const [year, month, day] = normalizeDateKey(dueDate).split("-");
  return withYear ? `${day}/${month}/${year}` : `${day}/${month}`;
}

function spansMultipleYears(items: OwnerStatementItem[]): boolean {
  return (
    new Set(items.map((item) => normalizeDateKey(item.dueDate).slice(0, 4)))
      .size > 1
  );
}

export function buildOwnerShareSummary(
  statement: OwnerStatement,
  options: BuildOwnerShareSummaryOptions
): string {
  const formatMoney = options.formatMoney ?? formatCurrency;
  const lines: string[] = [
    `${ownerShareTitle(statement.owner)} (${options.periodLabel})`,
    "",
  ];

  const { totals } = statement;

  if (totals.incomeTotal > 0) {
    lines.push(`Entradas: ${formatMoney(totals.incomeTotal)}`);
    lines.push(`  Recebido: ${formatMoney(totals.incomePaidTotal)}`);
    lines.push(`  A receber: ${formatMoney(totals.incomePendingTotal)}`);
  }

  if (totals.expenseTotal > 0) {
    lines.push(`Saídas: ${formatMoney(totals.expenseTotal)}`);
    lines.push(`  Pago: ${formatMoney(totals.expensePaidTotal)}`);
    lines.push(`  Pendente: ${formatMoney(totals.expensePendingTotal)}`);

    if (totals.expenseOverdueTotal > 0) {
      lines.push(`  Em atraso: ${formatMoney(totals.expenseOverdueTotal)}`);
    }
  }

  if (options.type === undefined) {
    lines.push(`Saldo líquido: ${formatMoney(totals.netTotal)}`);
  }

  if (options.mode === "detailed") {
    lines.push("");
    if (statement.items.length === 0) {
      lines.push("Nenhum lançamento no período.");
    } else {
      lines.push("Lançamentos:");
      const shown = statement.items.slice(0, MAX_SHARE_DETAIL_ITEMS);
      const withYear = statement.period === "all" || spansMultipleYears(shown);
      for (const item of shown) {
        const installmentLabel =
          item.installmentsCount > 1
            ? ` (${item.number}/${item.installmentsCount})`
            : "";
        const sign = item.type === "INCOME" ? "+" : "-";
        const statusLabel = getItemStatusLabel(item);
        lines.push(
          `• ${formatDueDate(item.dueDate, withYear)} - ${item.transactionName}${installmentLabel}: ${sign}${formatMoney(item.amount)} (${statusLabel})`
        );
      }
      const remaining = totals.totalCount - shown.length;
      if (remaining > 0) {
        lines.push(
          remaining === 1
            ? "… e mais 1 lançamento."
            : `… e mais ${remaining} lançamentos.`
        );
      }
    }
  }

  return lines.join("\n");
}
