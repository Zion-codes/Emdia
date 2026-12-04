import * as SQLite from "expo-sqlite";
import {
  computeCardInstallmentDueDates,
  isValidCardDay,
} from "../cardInstallments";
import {
  addMonthsToDateKey,
  assertMonthKey,
  diffMonths,
  getMonthDateRange,
  normalizeDateKey,
  toLocalDateKey,
} from "../dates";
import { DatabaseError } from "../errors";
import {
  effectiveCategoryFilterSql,
  effectiveOccurrenceSql,
} from "../effectiveOccurrence";
import { distributeCents, fromCents, toPositiveCents } from "../money";
import { MAX_INSTALLMENTS_COUNT } from "../transactionLimits";
import { generateUuid, nowIsoUtc } from "../utils";
import type { Installment, InstallmentStatus } from "./installments";
import { makeUndoReceipt, type UndoReceipt, type UndoSnapshot } from "./undo";

export type TransactionType = "INCOME" | "EXPENSE";
export type AmountMode = "total" | "per_installment";
export type RemainderDistribution = "last" | "first";
export type TransactionSortBy = "overdue_first" | "due_date" | "name";
export type TransactionSortOrder = "asc" | "desc";

export interface Transaction {
  id: string;
  name: string;
  type: TransactionType;
  amount: number;
  templateAmount: number | null;
  categoryId: string | null;
  ownerId: string;
  invoiceId: string | null;
  groupId: string | null;
  installmentsCount: number;
  recurrence: boolean;
  active: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionWithInstallments extends Transaction {
  installments: Installment[];
}

export interface TransactionDeletionSummary {
  paidInstallments: number;
  partiallyPaidInstallments: number;
  unpaidInstallments: number;
  totalInstallments: number;
}

export interface TransactionListItem {
  installmentId: string;
  transactionId: string;
  name: string;
  type: TransactionType;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  number: number;
  installmentsCount: number;
  dueDate: string;
  paidAt: string | null;
  status: InstallmentStatus;
  isOverdue: boolean;
  isProjected: boolean;
  categoryId: string | null;
  categoryName: string | null;
  ownerId: string;
  ownerName: string;
  invoiceId: string | null;
  invoiceName: string | null;
  groupId: string | null;
  recurrence: boolean;
  active: boolean;
  notes: string | null;
  /**
   * Data da compra, preservada em lançamentos de cartão com dia de fechamento.
   * `null` quando a data informada é o próprio vencimento.
   */
  purchaseDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTransactionInput {
  name: string;
  type: TransactionType;
  amount: number;
  /**
   * Vencimento da 1ª parcela. Em lançamento vinculado a cartão com dia de
   * fechamento (e não recorrente), é a data da compra.
   */
  dueDate: string;
  ownerId: string;
  categoryId?: string | null;
  invoiceId?: string | null;
  installmentsCount?: number;
  amountMode?: AmountMode;
  remainderDistribution?: RemainderDistribution;
  recurrence?: boolean;
  active?: boolean;
  notes?: string | null;
  allowDuplicate?: boolean;
}

export interface SplitPartInput {
  ownerId: string;
  amount: number;
  installmentsCount?: number;
  amountMode?: AmountMode;
  remainderDistribution?: RemainderDistribution;
}

export interface CreateSplitTransactionInput {
  name: string;
  type: TransactionType;
  totalAmount: number;
  dueDate: string;
  categoryId?: string | null;
  invoiceId?: string | null;
  notes?: string | null;
  allowDuplicate?: boolean;
  parts: SplitPartInput[];
}

export interface UpdateTransactionInput {
  name?: string;
  type?: TransactionType;
  categoryId?: string | null;
  ownerId?: string;
  invoiceId?: string | null;
  recurrence?: boolean;
  active?: boolean;
  notes?: string | null;
  amount?: number;
  dueDate?: string;
  installmentsCount?: number;
  recurrenceScope?: "this" | "this_and_future" | "all";
  occurrenceNumber?: number;
}

export interface DuplicateCheckInput {
  name: string;
  type: TransactionType;
  amount: number;
  dueDate: string;
  ownerId: string;
  invoiceId?: string | null;
  recurrence?: boolean;
}

export interface TransactionListFilter {
  month?: string;
  includeOverdue?: boolean;
  categoryId?: string;
  ownerId?: string;
  invoiceId?: string;
  type?: TransactionType;
  status?: InstallmentStatus;
  groupId?: string;
  search?: string;
  sortBy?: TransactionSortBy;
  sortOrder?: TransactionSortOrder;
  referenceDate?: Date;
}

interface TransactionRow {
  id: string;
  name: string;
  type: TransactionType;
  amount: number;
  template_amount: number | null;
  category_id: string | null;
  owner_id: string;
  invoice_id: string | null;
  group_id: string | null;
  installments_count: number;
  recurrence: number;
  active: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface TransactionUpdateRow extends TransactionRow {
  purchase_date: string | null;
}

interface InvoiceCycle {
  closingDay: number;
  dueDay: number;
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
  override_name: string | null;
  override_category_id: string | null;
  override_category_set: number;
  override_owner_id: string | null;
  effective_name: string;
  effective_category_id: string | null;
  effective_owner_id: string;
  created_at: string;
  updated_at: string;
}

const EFFECTIVE_SQL = effectiveOccurrenceSql("i", "t");

interface TransactionListRow {
  installment_id: string;
  transaction_id: string;
  name: string;
  type: TransactionType;
  amount: number;
  paid_amount: number;
  number: number;
  installments_count: number;
  due_date: string;
  paid_at: string | null;
  status: InstallmentStatus;
  is_overdue: number;
  category_id: string | null;
  category_name: string | null;
  owner_id: string;
  owner_name: string;
  invoice_id: string | null;
  invoice_name: string | null;
  group_id: string | null;
  recurrence: number;
  active: number;
  notes: string | null;
  purchase_date: string | null;
  created_at: string;
  updated_at: string;
}

interface PreparedTransaction {
  name: string;
  type: TransactionType;
  totalCents: number;
  installmentAmountsCents: number[];
  dueDateKey: string;
  ownerId: string;
  categoryId: string | null;
  invoiceId: string | null;
  groupId: string | null;
  installmentsCount: number;
  recurrence: boolean;
  active: boolean;
  notes: string | null;
  allowDuplicate: boolean;
}

interface InstallmentSchedule {
  purchaseDate: string | null;
  dueDates: string[];
}

async function resolveInvoiceCycle(
  db: SQLite.SQLiteDatabase,
  invoiceId: string | null
): Promise<InvoiceCycle | null> {
  if (invoiceId === null) {
    return null;
  }

  const row = await db.getFirstAsync<{
    due_day: number;
    closing_day: number | null;
  }>(
    `SELECT due_day, closing_day FROM invoices WHERE id = ? AND deleted_at IS NULL`,
    invoiceId
  );
  if (
    !row ||
    !isValidCardDay(row.closing_day) ||
    !isValidCardDay(row.due_day)
  ) {
    return null;
  }

  return { closingDay: row.closing_day, dueDay: row.due_day };
}

function buildInstallmentSchedule(
  cycle: InvoiceCycle | null,
  recurrence: boolean,
  dateKey: string,
  installmentsCount: number
): InstallmentSchedule {
  if (cycle === null || recurrence) {
    return {
      purchaseDate: null,
      dueDates: Array.from({ length: installmentsCount }, (_, index) =>
        addMonthsToDateKey(dateKey, index)
      ),
    };
  }

  return {
    purchaseDate: dateKey,
    dueDates: computeCardInstallmentDueDates({
      purchaseDate: dateKey,
      closingDay: cycle.closingDay,
      dueDay: cycle.dueDay,
      installmentsCount,
    }),
  };
}

function mapTransactionRow(row: TransactionRow): Transaction {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    amount: fromCents(row.amount),
    templateAmount:
      row.template_amount !== null ? fromCents(row.template_amount) : null,
    categoryId: row.category_id,
    ownerId: row.owner_id,
    invoiceId: row.invoice_id,
    groupId: row.group_id,
    installmentsCount: row.installments_count,
    recurrence: row.recurrence === 1,
    active: row.active === 1,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Quantidade de parcelas que a compra tem hoje. Excluir as parcelas abertas
 * preserva as pagas e não atualiza `installments_count`, então, em compras
 * não recorrentes, a contagem real é a de parcelas ativas. Recorrentes geram
 * ocorrências sob demanda e mantêm o valor gravado.
 */
function resolveActiveInstallmentsCount(
  storedCount: number,
  recurrence: boolean,
  activeCount: number
): number {
  return recurrence || activeCount === 0 ? storedCount : activeCount;
}

function mapInstallmentRow(row: InstallmentRow, todayKey: string): Installment {
  return {
    id: row.id,
    transactionId: row.transaction_id,
    number: row.number,
    amount: fromCents(row.amount),
    paidAmount: fromCents(row.paid_amount),
    remainingAmount: fromCents(row.amount - row.paid_amount),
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

function validateTransactionName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "O nome do lançamento é obrigatório."
    );
  }

  return trimmed;
}

function validateTransactionType(type: TransactionType): TransactionType {
  if (type !== "INCOME" && type !== "EXPENSE") {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "O tipo do lançamento deve ser INCOME ou EXPENSE."
    );
  }

  return type;
}

function validateInstallmentsCount(count?: number): number {
  const value = count ?? 1;
  if (!Number.isInteger(value) || value < 1) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "A quantidade de parcelas deve ser um inteiro maior ou igual a 1."
    );
  }

  if (value > MAX_INSTALLMENTS_COUNT) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      `A quantidade de parcelas não pode exceder ${MAX_INSTALLMENTS_COUNT}.`
    );
  }

  return value;
}

function normalizeNotes(notes?: string | null): string | null {
  if (notes === undefined || notes === null) {
    return null;
  }

  const trimmed = notes.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function validateRequiredId(id: string, message: string): string {
  const trimmed = id.trim();
  if (trimmed.length === 0) {
    throw new DatabaseError("VALIDATION_ERROR", message);
  }

  return trimmed;
}

function resolveInstallmentPlan(
  amount: number,
  installmentsCount: number,
  amountMode: AmountMode = "total",
  remainderDistribution: RemainderDistribution = "last"
): { totalCents: number; installmentAmountsCents: number[] } {
  if (amountMode !== "total" && amountMode !== "per_installment") {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "Modo de valor inválido. Use total ou per_installment."
    );
  }

  if (remainderDistribution !== "last" && remainderDistribution !== "first") {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "Distribuição de centavos inválida. Use last ou first."
    );
  }

  const inputCents = toPositiveCents(amount);

  if (amountMode === "per_installment") {
    const totalCents = inputCents * installmentsCount;
    if (!Number.isSafeInteger(totalCents)) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "O valor total das parcelas excede o limite seguro."
      );
    }

    return {
      totalCents,
      installmentAmountsCents: Array.from(
        { length: installmentsCount },
        () => inputCents
      ),
    };
  }

  return {
    totalCents: inputCents,
    installmentAmountsCents: distributeCents(
      inputCents,
      installmentsCount,
      remainderDistribution
    ),
  };
}

async function assertForeignKeysExist(
  txn: SQLite.SQLiteDatabase,
  ownerId: string,
  categoryId: string | null,
  invoiceId: string | null
): Promise<void> {
  const owner = await txn.getFirstAsync<{ id: string }>(
    `SELECT id FROM owners WHERE id = ? AND deleted_at IS NULL`,
    ownerId
  );
  if (!owner) {
    throw new DatabaseError("NOT_FOUND", "Responsável não encontrado.");
  }

  if (categoryId !== null) {
    const category = await txn.getFirstAsync<{ id: string }>(
      `SELECT id FROM categories WHERE id = ? AND deleted_at IS NULL`,
      categoryId
    );
    if (!category) {
      throw new DatabaseError("NOT_FOUND", "Categoria não encontrada.");
    }
  }

  if (invoiceId !== null) {
    const invoice = await txn.getFirstAsync<{ id: string }>(
      `SELECT id FROM invoices WHERE id = ? AND deleted_at IS NULL`,
      invoiceId
    );
    if (!invoice) {
      throw new DatabaseError("NOT_FOUND", "Fatura não encontrada.");
    }
  }
}

async function findDuplicatesInTxn(
  db: SQLite.SQLiteDatabase,
  name: string,
  type: TransactionType,
  amountCents: number,
  dueDateKey: string,
  ownerId: string
): Promise<Transaction[]> {
  const normalizedTarget = name.trim().toLocaleLowerCase("pt-BR");

  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT
       t.id,
       t.name,
       t.type,
       t.amount,
       t.template_amount,
       t.category_id,
       t.owner_id,
       t.invoice_id,
       t.group_id,
       t.installments_count,
       t.recurrence,
       t.active,
       t.notes,
       t.created_at,
       t.updated_at
     FROM transactions t
     INNER JOIN installments i
       ON i.transaction_id = t.id
      AND i.number = 1
      AND i.deleted_at IS NULL
     WHERE t.owner_id = ?
       AND t.type = ?
       AND t.amount = ?
       AND substr(i.due_date, 1, 10) = ?
       AND t.deleted_at IS NULL
     ORDER BY t.created_at ASC`,
    ownerId,
    type,
    amountCents,
    dueDateKey
  );

  return rows
    .filter(
      (row) => row.name.trim().toLocaleLowerCase("pt-BR") === normalizedTarget
    )
    .map(mapTransactionRow);
}

async function createTransactionInTxn(
  txn: SQLite.SQLiteDatabase,
  prepared: PreparedTransaction
): Promise<TransactionWithInstallments> {
  await assertForeignKeysExist(
    txn,
    prepared.ownerId,
    prepared.categoryId,
    prepared.invoiceId
  );

  const schedule = buildInstallmentSchedule(
    await resolveInvoiceCycle(txn, prepared.invoiceId),
    prepared.recurrence,
    prepared.dueDateKey,
    prepared.installmentsCount
  );

  if (!prepared.allowDuplicate) {
    const duplicates = await findDuplicatesInTxn(
      txn,
      prepared.name,
      prepared.type,
      prepared.totalCents,
      schedule.dueDates[0],
      prepared.ownerId
    );

    if (duplicates.length > 0) {
      throw new DatabaseError(
        "CONFLICT",
        "Já existe um lançamento semelhante para este responsável, valor e vencimento."
      );
    }
  }

  const transactionId = generateUuid();
  const timestamp = nowIsoUtc();
  const templateAmountCents = prepared.recurrence ? prepared.totalCents : null;

  await txn.runAsync(
    `INSERT INTO transactions (
       id,
       name,
       type,
       amount,
       template_amount,
       category_id,
       owner_id,
       invoice_id,
       group_id,
       installments_count,
       recurrence,
       active,
       notes,
       purchase_date,
       created_at,
       updated_at,
       deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    transactionId,
    prepared.name,
    prepared.type,
    prepared.totalCents,
    templateAmountCents,
    prepared.categoryId,
    prepared.ownerId,
    prepared.invoiceId,
    prepared.groupId,
    prepared.installmentsCount,
    prepared.recurrence ? 1 : 0,
    prepared.active ? 1 : 0,
    prepared.notes,
    schedule.purchaseDate,
    timestamp,
    timestamp
  );

  const todayKey = toLocalDateKey();
  const installments: Installment[] = [];

  for (let index = 0; index < prepared.installmentsCount; index += 1) {
    const installmentId = generateUuid();
    const installmentNumber = index + 1;
    const installmentAmountCents = prepared.installmentAmountsCents[index];
    const installmentDueDate = schedule.dueDates[index];

    await txn.runAsync(
      `INSERT INTO installments (
         id,
         transaction_id,
         number,
         amount,
         paid_amount,
         due_date,
         paid_at,
         status,
         created_at,
         updated_at,
         deleted_at
       ) VALUES (?, ?, ?, ?, 0, ?, NULL, 'PENDING', ?, ?, NULL)`,
      installmentId,
      transactionId,
      installmentNumber,
      installmentAmountCents,
      installmentDueDate,
      timestamp,
      timestamp
    );

    installments.push({
      id: installmentId,
      transactionId,
      number: installmentNumber,
      amount: fromCents(installmentAmountCents),
      paidAmount: 0,
      remainingAmount: fromCents(installmentAmountCents),
      dueDate: installmentDueDate,
      paidAt: null,
      status: "PENDING",
      isOverdue: installmentDueDate < todayKey,
      effectiveName: prepared.name,
      effectiveCategoryId: prepared.categoryId,
      effectiveOwnerId: prepared.ownerId,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  return {
    id: transactionId,
    name: prepared.name,
    type: prepared.type,
    amount: fromCents(prepared.totalCents),
    templateAmount:
      templateAmountCents !== null ? fromCents(templateAmountCents) : null,
    categoryId: prepared.categoryId,
    ownerId: prepared.ownerId,
    invoiceId: prepared.invoiceId,
    groupId: prepared.groupId,
    installmentsCount: prepared.installmentsCount,
    recurrence: prepared.recurrence,
    active: prepared.active,
    notes: prepared.notes,
    createdAt: timestamp,
    updatedAt: timestamp,
    installments,
  };
}

export async function findDuplicateTransactions(
  db: SQLite.SQLiteDatabase,
  input: DuplicateCheckInput
): Promise<Transaction[]> {
  const name = validateTransactionName(input.name);
  const type = validateTransactionType(input.type);
  const amountCents = toPositiveCents(input.amount);
  const dueDateKey = normalizeDateKey(input.dueDate);
  const ownerId = validateRequiredId(
    input.ownerId,
    "O responsável é obrigatório."
  );

  const [firstDueDate] = buildInstallmentSchedule(
    await resolveInvoiceCycle(db, input.invoiceId ?? null),
    input.recurrence ?? false,
    dueDateKey,
    1
  ).dueDates;

  return findDuplicatesInTxn(
    db,
    name,
    type,
    amountCents,
    firstDueDate,
    ownerId
  );
}

export async function createTransaction(
  db: SQLite.SQLiteDatabase,
  input: CreateTransactionInput
): Promise<TransactionWithInstallments> {
  const name = validateTransactionName(input.name);
  const type = validateTransactionType(input.type);
  const dueDateKey = normalizeDateKey(input.dueDate);
  const ownerId = validateRequiredId(
    input.ownerId,
    "O responsável é obrigatório."
  );
  const installmentsCount = validateInstallmentsCount(input.installmentsCount);
  const recurrence = input.recurrence ?? false;
  const active = input.active ?? true;

  if (recurrence && installmentsCount > 1) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "Lançamentos recorrentes não podem ser parcelados."
    );
  }

  const plan = resolveInstallmentPlan(
    input.amount,
    installmentsCount,
    input.amountMode,
    input.remainderDistribution
  );

  let created: TransactionWithInstallments | null = null;

  await db.withExclusiveTransactionAsync(async (txn) => {
    created = await createTransactionInTxn(txn, {
      name,
      type,
      totalCents: plan.totalCents,
      installmentAmountsCents: plan.installmentAmountsCents,
      dueDateKey,
      ownerId,
      categoryId: input.categoryId ?? null,
      invoiceId: input.invoiceId ?? null,
      groupId: null,
      installmentsCount,
      recurrence,
      active,
      notes: normalizeNotes(input.notes),
      allowDuplicate: input.allowDuplicate ?? false,
    });
  });

  return created as unknown as TransactionWithInstallments;
}

export async function createSplitTransaction(
  db: SQLite.SQLiteDatabase,
  input: CreateSplitTransactionInput
): Promise<TransactionWithInstallments[]> {
  const name = validateTransactionName(input.name);
  const type = validateTransactionType(input.type);
  const totalCents = toPositiveCents(input.totalAmount);
  const dueDateKey = normalizeDateKey(input.dueDate);

  if (input.parts.length < 2 || input.parts.length > 10) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "A divisão de contas exige entre 2 e 10 responsáveis."
    );
  }

  const seenOwners = new Set<string>();
  const groupId = generateUuid();
  const preparedParts: PreparedTransaction[] = [];
  let sumPartsCents = 0;

  for (const part of input.parts) {
    const ownerId = validateRequiredId(
      part.ownerId,
      "O responsável da parte é obrigatório."
    );

    if (seenOwners.has(ownerId)) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "Os responsáveis da divisão devem ser distintos."
      );
    }
    seenOwners.add(ownerId);

    const installmentsCount = validateInstallmentsCount(part.installmentsCount);
    const plan = resolveInstallmentPlan(
      part.amount,
      installmentsCount,
      part.amountMode,
      part.remainderDistribution
    );

    sumPartsCents += plan.totalCents;
    if (!Number.isSafeInteger(sumPartsCents)) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "A soma das partes excede o limite seguro."
      );
    }

    preparedParts.push({
      name,
      type,
      totalCents: plan.totalCents,
      installmentAmountsCents: plan.installmentAmountsCents,
      dueDateKey,
      ownerId,
      categoryId: input.categoryId ?? null,
      invoiceId: input.invoiceId ?? null,
      groupId,
      installmentsCount,
      recurrence: false,
      active: true,
      notes: normalizeNotes(input.notes),
      allowDuplicate: input.allowDuplicate ?? false,
    });
  }

  if (sumPartsCents !== totalCents) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "A soma das partes deve ser exatamente igual ao valor total."
    );
  }

  const createdTransactions: TransactionWithInstallments[] = [];

  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const prepared of preparedParts) {
      const created = await createTransactionInTxn(txn, prepared);
      createdTransactions.push(created);
    }
  });

  return createdTransactions;
}

async function fetchInstallmentsByTransactionId(
  db: SQLite.SQLiteDatabase,
  transactionId: string,
  todayKey: string
): Promise<Installment[]> {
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
       i.override_name,
       i.override_category_id,
       i.override_category_set,
       i.override_owner_id,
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

  return rows.map((row) => mapInstallmentRow(row, todayKey));
}

export async function getTransactionById(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<TransactionWithInstallments | null> {
  const validId = validateRequiredId(
    id,
    "O identificador do lançamento é obrigatório."
  );

  const row = await db.getFirstAsync<TransactionRow>(
    `SELECT
       id,
       name,
       type,
       amount,
       template_amount,
       category_id,
       owner_id,
       invoice_id,
       group_id,
       installments_count,
       recurrence,
       active,
       notes,
       created_at,
       updated_at
     FROM transactions
     WHERE id = ? AND deleted_at IS NULL`,
    validId
  );

  if (!row) {
    return null;
  }

  const installments = await fetchInstallmentsByTransactionId(
    db,
    row.id,
    toLocalDateKey()
  );

  return {
    ...mapTransactionRow(row),
    installmentsCount: resolveActiveInstallmentsCount(
      row.installments_count,
      row.recurrence === 1,
      installments.length
    ),
    installments,
  };
}

export async function getTransactionGroup(
  db: SQLite.SQLiteDatabase,
  groupId: string
): Promise<TransactionWithInstallments[]> {
  const validGroupId = validateRequiredId(
    groupId,
    "O identificador do grupo é obrigatório."
  );

  const transactionRows = await db.getAllAsync<TransactionRow>(
    `SELECT
       id,
       name,
       type,
       amount,
       template_amount,
       category_id,
       owner_id,
       invoice_id,
       group_id,
       installments_count,
       recurrence,
       active,
       notes,
       created_at,
       updated_at
     FROM transactions
     WHERE group_id = ? AND deleted_at IS NULL
     ORDER BY created_at ASC, id ASC`,
    validGroupId
  );

  if (transactionRows.length === 0) {
    return [];
  }

  const todayKey = toLocalDateKey();
  const result: TransactionWithInstallments[] = [];

  for (const row of transactionRows) {
    const installments = await fetchInstallmentsByTransactionId(
      db,
      row.id,
      todayKey
    );
    result.push({
      ...mapTransactionRow(row),
      installmentsCount: resolveActiveInstallmentsCount(
        row.installments_count,
        row.recurrence === 1,
        installments.length
      ),
      installments,
    });
  }

  return result;
}

export async function updateTransaction(
  db: SQLite.SQLiteDatabase,
  id: string,
  input: UpdateTransactionInput
): Promise<TransactionWithInstallments> {
  const validId = validateRequiredId(
    id,
    "O identificador do lançamento é obrigatório."
  );
  let updated: TransactionWithInstallments | null = null;

  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await txn.getFirstAsync<TransactionUpdateRow>(
      `SELECT
         id,
         name,
         type,
         amount,
         template_amount,
         category_id,
         owner_id,
         invoice_id,
         group_id,
         installments_count,
         recurrence,
         active,
         notes,
         purchase_date,
         created_at,
         updated_at
       FROM transactions
       WHERE id = ? AND deleted_at IS NULL`,
      validId
    );

    if (!existing) {
      throw new DatabaseError("NOT_FOUND", "Lançamento não encontrado.");
    }

    const nextName =
      input.name !== undefined
        ? validateTransactionName(input.name)
        : existing.name;
    const nextType =
      input.type !== undefined
        ? validateTransactionType(input.type)
        : existing.type;
    const nextOwnerId =
      input.ownerId !== undefined
        ? validateRequiredId(input.ownerId, "O responsável é obrigatório.")
        : existing.owner_id;
    const nextCategoryId =
      input.categoryId !== undefined ? input.categoryId : existing.category_id;
    const nextInvoiceId =
      input.invoiceId !== undefined ? input.invoiceId : existing.invoice_id;
    const nextRecurrence =
      input.recurrence !== undefined
        ? input.recurrence
        : existing.recurrence === 1;
    const nextActive =
      input.active !== undefined ? input.active : existing.active === 1;
    const nextNotes =
      input.notes !== undefined ? normalizeNotes(input.notes) : existing.notes;

    const installmentRows = await txn.getAllAsync<InstallmentRow>(
      `SELECT
         i.id,
         i.transaction_id,
         i.number,
         i.amount,
         i.paid_amount,
         i.due_date,
         i.paid_at,
         i.status,
         i.override_name,
         i.override_category_id,
         i.override_category_set,
         i.override_owner_id,
         ${EFFECTIVE_SQL.name} AS effective_name,
         ${EFFECTIVE_SQL.categoryId} AS effective_category_id,
         ${EFFECTIVE_SQL.ownerId} AS effective_owner_id,
         i.created_at,
         i.updated_at
       FROM installments i
       INNER JOIN transactions t ON t.id = i.transaction_id
       WHERE i.transaction_id = ? AND i.deleted_at IS NULL
       ORDER BY i.number`,
      existing.id
    );

    const typeChanged = nextType !== existing.type;
    if (typeChanged) {
      const hasInstallmentPayment = installmentRows.some(
        (row) => row.status === "PAID" || row.paid_amount > 0
      );
      if (hasInstallmentPayment) {
        throw new DatabaseError(
          "CONFLICT",
          "Estorne todos os pagamentos deste lançamento antes de alterar o tipo."
        );
      }

      const ledgerPayment = (await txn.getFirstAsync<{ has_payment: number }>(
        `SELECT EXISTS (
           SELECT 1
           FROM installment_payments ip
           INNER JOIN installments i ON i.id = ip.installment_id
           WHERE i.transaction_id = ?
             AND i.deleted_at IS NULL
             AND ip.deleted_at IS NULL
         ) AS has_payment`,
        existing.id
      ))!;
      if (ledgerPayment.has_payment === 1) {
        throw new DatabaseError(
          "CONFLICT",
          "Estorne todos os pagamentos deste lançamento antes de alterar o tipo."
        );
      }

      if (existing.invoice_id !== null || nextInvoiceId !== null) {
        throw new DatabaseError(
          "CONFLICT",
          "Não é possível alterar o tipo de um lançamento vinculado a uma fatura. Salve a desvinculação antes de alterar o tipo."
        );
      }
    }

    const currentCount = resolveActiveInstallmentsCount(
      existing.installments_count,
      existing.recurrence === 1,
      installmentRows.length
    );
    const requestedCount =
      input.installmentsCount === undefined
        ? currentCount
        : validateInstallmentsCount(input.installmentsCount);
    const baselineRow =
      installmentRows.find(
        (row) => row.status !== "PAID" && row.paid_amount === 0
      ) ?? installmentRows[0];
    const isRecurring = existing.recurrence === 1;
    const isSplit = existing.group_id !== null;
    const invoiceChanged =
      input.invoiceId !== undefined && input.invoiceId !== existing.invoice_id;
    // Em cartão com dia de fechamento (não recorrente), a data do formulário é
    // a data da compra; senão, é o vencimento da primeira parcela em aberto.
    // Lançamentos antigos (sem data da compra) só passam a usar o ciclo ao
    // serem movidos para outro cartão com fechamento.
    const cycle =
      isRecurring || nextRecurrence
        ? null
        : await resolveInvoiceCycle(txn, nextInvoiceId);
    const nextCycle =
      existing.purchase_date !== null || invoiceChanged ? cycle : null;
    const formDate =
      nextCycle !== null && existing.purchase_date !== null
        ? existing.purchase_date
        : baselineRow?.due_date;
    // Valores idênticos aos atuais não são uma alteração (o formulário reenvia
    // todos os campos), então não disparam as regras de proteção.
    const parsedDate =
      input.dueDate === undefined ? null : normalizeDateKey(input.dueDate);
    const movedToCycleInvoice =
      !isRecurring && !isSplit && nextCycle !== null && invoiceChanged;
    let requestedDate =
      !isRecurring && parsedDate === formDate ? null : parsedDate;
    if (movedToCycleInvoice && requestedDate === null) {
      // Ao trocar para um cartão com fechamento, a data exibida passa a ser a
      // data da compra e o vencimento precisa ser recalculado.
      requestedDate = formDate ?? null;
    }
    const parsedAmount =
      input.amount === undefined ? null : toPositiveCents(input.amount);
    const requestedAmount =
      !isRecurring && parsedAmount === existing.amount ? null : parsedAmount;

    if (
      isSplit &&
      (requestedCount !== currentCount ||
        requestedDate !== null ||
        requestedAmount !== null)
    ) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "Valor, data e parcelas não podem ser alterados em lançamentos divididos entre responsáveis."
      );
    }

    if (existing.recurrence === 1 && requestedCount !== currentCount) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "A quantidade de parcelas não pode ser alterada em lançamentos recorrentes."
      );
    }

    const paidRows = installmentRows.filter((row) => row.status === "PAID");
    const partialRows = installmentRows.filter(
      (row) => row.status !== "PAID" && row.paid_amount > 0
    );
    if (
      !isRecurring &&
      partialRows.length > 0 &&
      (requestedAmount !== null ||
        requestedDate !== null ||
        requestedCount !== currentCount)
    ) {
      throw new DatabaseError(
        "CONFLICT",
        "Estorne os pagamentos parciais antes de alterar valor, data ou parcelas."
      );
    }
    if (
      existing.recurrence !== 1 &&
      currentCount === 1 &&
      paidRows.length > 0 &&
      (requestedAmount !== null || requestedDate !== null)
    ) {
      throw new DatabaseError(
        "CONFLICT",
        "Estorne o pagamento para alterar valor ou data."
      );
    }
    if (
      input.recurrenceScope !== undefined &&
      input.recurrenceScope !== "this" &&
      input.recurrenceScope !== "this_and_future" &&
      input.recurrenceScope !== "all"
    ) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "Escopo da alteração recorrente inválido."
      );
    }
    const targetNumber =
      input.occurrenceNumber ?? installmentRows[0]?.number ?? 1;
    const selectedOccurrence = installmentRows.find(
      (row) => row.number === targetNumber
    );
    const currentEffectiveName =
      selectedOccurrence?.override_name ?? existing.name;
    const currentEffectiveCategoryId =
      selectedOccurrence?.override_category_set === 1
        ? selectedOccurrence.override_category_id
        : existing.category_id;
    const currentEffectiveOwnerId =
      selectedOccurrence?.override_owner_id ?? existing.owner_id;
    const currentEffectiveAmount =
      selectedOccurrence?.amount ?? existing.template_amount ?? existing.amount;
    const currentEffectiveDueDate = selectedOccurrence?.due_date ?? null;

    const recurringNameChanged =
      isRecurring &&
      input.name !== undefined &&
      nextName !== currentEffectiveName;
    const recurringCategoryChanged =
      isRecurring &&
      input.categoryId !== undefined &&
      nextCategoryId !== currentEffectiveCategoryId;
    const recurringOwnerChanged =
      isRecurring &&
      input.ownerId !== undefined &&
      nextOwnerId !== currentEffectiveOwnerId;
    const recurringAmountChanged =
      isRecurring &&
      parsedAmount !== null &&
      parsedAmount !== currentEffectiveAmount;
    const recurringDateChanged =
      isRecurring &&
      parsedDate !== null &&
      parsedDate !== currentEffectiveDueDate;
    const anyRecurringScopedChange =
      recurringNameChanged ||
      recurringCategoryChanged ||
      recurringOwnerChanged ||
      recurringAmountChanged ||
      recurringDateChanged;

    if (
      isRecurring &&
      input.recurrenceScope === undefined &&
      anyRecurringScopedChange
    ) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "Escolha o escopo da alteração recorrente."
      );
    }
    if (paidRows.length > 0 && invoiceChanged) {
      throw new DatabaseError(
        "CONFLICT",
        "A fatura de parcelas pagas não pode ser alterada."
      );
    }

    let nextPurchaseDate = existing.purchase_date;
    if (!isRecurring && !isSplit) {
      nextPurchaseDate =
        nextCycle === null ? null : (requestedDate ?? existing.purchase_date);
    }
    let nextTotalCents = requestedAmount ?? existing.amount;
    let nextInstallmentsCount = currentCount;
    let txName = nextName;
    let txCategoryId = nextCategoryId;
    let txOwnerId = nextOwnerId;
    let txTemplateAmountCents: number | null = nextRecurrence
      ? (existing.template_amount ?? existing.amount)
      : null;
    let recurringScopeRows: InstallmentRow[] | null = null;
    let recurringScopeIdSet: Set<string> | null = null;
    const applyRecurringName =
      isRecurring &&
      input.recurrenceScope !== undefined &&
      input.name !== undefined;
    const applyRecurringCategory =
      isRecurring &&
      input.recurrenceScope !== undefined &&
      input.categoryId !== undefined;
    const applyRecurringOwner =
      isRecurring &&
      input.recurrenceScope !== undefined &&
      input.ownerId !== undefined;
    const applyRecurringAmount =
      isRecurring &&
      input.recurrenceScope !== undefined &&
      parsedAmount !== null;
    const applyRecurringDate =
      isRecurring && input.recurrenceScope !== undefined && parsedDate !== null;
    const hasRecurringScopedEdit =
      applyRecurringName ||
      applyRecurringCategory ||
      applyRecurringOwner ||
      applyRecurringAmount ||
      applyRecurringDate;

    if (isRecurring && input.recurrenceScope && hasRecurringScopedEdit) {
      if (!selectedOccurrence) {
        throw new DatabaseError("NOT_FOUND", "Ocorrência não encontrada.");
      }
      const scopeRows = installmentRows.filter((row) => {
        if (row.status === "PAID" || row.paid_amount > 0) return false;
        if (input.recurrenceScope === "this")
          return row.number === targetNumber;
        if (input.recurrenceScope === "this_and_future")
          return row.number >= targetNumber;
        return true;
      });
      if (scopeRows.length === 0) {
        throw new DatabaseError(
          "CONFLICT",
          "Não há ocorrências em aberto neste escopo."
        );
      }
      recurringScopeRows = scopeRows;
      recurringScopeIdSet = new Set(scopeRows.map((row) => row.id));

      if (input.recurrenceScope === "this") {
        txName = existing.name;
        txCategoryId = existing.category_id;
        txOwnerId = existing.owner_id;
        nextTotalCents = existing.amount;
      } else {
        txName = applyRecurringName ? nextName : existing.name;
        txCategoryId = applyRecurringCategory
          ? nextCategoryId
          : existing.category_id;
        txOwnerId = applyRecurringOwner ? nextOwnerId : existing.owner_id;
        nextTotalCents = applyRecurringAmount
          ? (parsedAmount as number)
          : existing.amount;
        if (nextRecurrence && applyRecurringAmount) {
          txTemplateAmountCents = parsedAmount as number;
        }
      }
    } else if (isRecurring) {
      txName = existing.name;
      txCategoryId = existing.category_id;
      txOwnerId = existing.owner_id;
      nextTotalCents = existing.amount;
    } else if (
      existing.recurrence !== 1 &&
      (requestedAmount !== null ||
        requestedDate !== null ||
        input.installmentsCount !== undefined)
    ) {
      const paidCents = paidRows.reduce((sum, row) => sum + row.amount, 0);
      const openRows = installmentRows.filter(
        (row) => row.status !== "PAID" && row.paid_amount === 0
      );
      // Parcelas abertas já excluídas e valor/contagem não alterados: não há
      // saldo a redistribuir, então nada é recriado (ZIO-74).
      const keepsDeletedOpenRows =
        requestedAmount === null &&
        openRows.length === 0 &&
        requestedCount === paidRows.length;
      const remainingCents = keepsDeletedOpenRows
        ? 0
        : nextTotalCents - paidCents;
      if (remainingCents < 0)
        throw new DatabaseError(
          "VALIDATION_ERROR",
          "O novo valor não pode ser menor que a soma das parcelas pagas."
        );
      if (remainingCents > 0 && requestedCount <= paidRows.length) {
        throw new DatabaseError(
          "VALIDATION_ERROR",
          `O número de parcelas precisa ser maior que ${paidRows.length} parcelas já pagas.`
        );
      }
      const openCount =
        remainingCents === 0 ? 0 : requestedCount - paidRows.length;
      const openAmounts =
        openCount > 0 ? distributeCents(remainingCents, openCount, "last") : [];
      const timestamp = nowIsoUtc();
      const cycleDueDates =
        nextCycle !== null && nextPurchaseDate !== null && openCount > 0
          ? computeCardInstallmentDueDates({
              purchaseDate: nextPurchaseDate,
              closingDay: nextCycle.closingDay,
              dueDay: nextCycle.dueDay,
              installmentsCount: paidRows.length + openCount,
            })
          : null;
      for (let index = 0; index < openCount; index += 1) {
        const row = openRows[index];
        const number = paidRows.length + index + 1;
        const dueDate =
          cycleDueDates?.[paidRows.length + index] ??
          addMonthsToDateKey(
            requestedDate ??
              (paidRows.length > 0
                ? (openRows[0]?.due_date ?? installmentRows[0].due_date)
                : installmentRows[0].due_date),
            index
          );
        if (row) {
          await txn.runAsync(
            `UPDATE installments SET number = ?, amount = ?, due_date = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
            number,
            openAmounts[index],
            dueDate,
            timestamp,
            row.id
          );
        } else {
          await txn.runAsync(
            `INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, 0, ?, NULL, 'PENDING', ?, ?, NULL)`,
            generateUuid(),
            existing.id,
            number,
            openAmounts[index],
            dueDate,
            timestamp,
            timestamp
          );
        }
      }
      for (const row of openRows.slice(openCount)) {
        await txn.runAsync(
          `UPDATE installments SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
          timestamp,
          timestamp,
          row.id
        );
      }
      nextInstallmentsCount = paidRows.length + openCount;
    }

    if (nextRecurrence && currentCount > 1) {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "Lançamentos recorrentes não podem ser parcelados."
      );
    }

    // Uma alteração em série pode propagar a categoria da ocorrência
    // selecionada para outras. Só vínculos efetivamente preservados podem
    // continuar usando uma categoria excluída.
    const writesCategory =
      applyRecurringCategory || txCategoryId !== existing.category_id;
    await assertForeignKeysExist(
      txn,
      nextOwnerId,
      writesCategory ? nextCategoryId : null,
      nextInvoiceId
    );

    const timestamp = nowIsoUtc();

    if (
      recurringScopeRows &&
      recurringScopeIdSet &&
      input.recurrenceScope !== "this"
    ) {
      for (const row of installmentRows) {
        if (recurringScopeIdSet.has(row.id)) {
          continue;
        }
        const nextOverrideName =
          applyRecurringName && row.override_name === null
            ? existing.name
            : row.override_name;
        const nextOverrideCategorySet =
          applyRecurringCategory && row.override_category_set === 0
            ? 1
            : row.override_category_set;
        const nextOverrideCategoryId =
          applyRecurringCategory && row.override_category_set === 0
            ? existing.category_id
            : row.override_category_id;
        const nextOverrideOwnerId =
          applyRecurringOwner && row.override_owner_id === null
            ? existing.owner_id
            : row.override_owner_id;

        if (
          nextOverrideName !== row.override_name ||
          nextOverrideCategorySet !== row.override_category_set ||
          nextOverrideCategoryId !== row.override_category_id ||
          nextOverrideOwnerId !== row.override_owner_id
        ) {
          await txn.runAsync(
            `UPDATE installments
             SET override_name = ?,
                 override_category_id = ?,
                 override_category_set = ?,
                 override_owner_id = ?,
                 updated_at = ?
             WHERE id = ? AND deleted_at IS NULL`,
            nextOverrideName,
            nextOverrideCategoryId,
            nextOverrideCategorySet,
            nextOverrideOwnerId,
            timestamp,
            row.id
          );
        }
      }
    }

    await txn.runAsync(
      `UPDATE transactions
       SET
         name = ?,
         type = ?,
         amount = ?,
         template_amount = ?,
         category_id = ?,
         owner_id = ?,
         invoice_id = ?,
         recurrence = ?,
         active = ?,
         notes = ?,
         installments_count = ?,
         purchase_date = ?,
         updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      txName,
      nextType,
      nextTotalCents,
      txTemplateAmountCents,
      txCategoryId,
      txOwnerId,
      nextInvoiceId,
      nextRecurrence ? 1 : 0,
      nextActive ? 1 : 0,
      nextNotes,
      nextInstallmentsCount,
      nextPurchaseDate,
      timestamp,
      existing.id
    );

    if (recurringScopeRows) {
      for (const row of recurringScopeRows) {
        const monthOffset = row.number - targetNumber;
        const nextRowAmount = applyRecurringAmount
          ? (parsedAmount as number)
          : row.amount;
        const nextRowDueDate = applyRecurringDate
          ? addMonthsToDateKey(parsedDate as string, monthOffset)
          : row.due_date;

        const nextOverrideName =
          input.recurrenceScope === "this"
            ? applyRecurringName
              ? nextName
              : row.override_name
            : applyRecurringName
              ? null
              : row.override_name;
        const nextOverrideCategorySet =
          input.recurrenceScope === "this"
            ? applyRecurringCategory
              ? 1
              : row.override_category_set
            : applyRecurringCategory
              ? 0
              : row.override_category_set;
        const nextOverrideCategoryId =
          input.recurrenceScope === "this"
            ? applyRecurringCategory
              ? nextCategoryId
              : row.override_category_id
            : applyRecurringCategory
              ? null
              : row.override_category_id;
        const nextOverrideOwnerId =
          input.recurrenceScope === "this"
            ? applyRecurringOwner
              ? nextOwnerId
              : row.override_owner_id
            : applyRecurringOwner
              ? null
              : row.override_owner_id;

        await txn.runAsync(
          `UPDATE installments
           SET amount = ?,
               due_date = ?,
               override_name = ?,
               override_category_id = ?,
               override_category_set = ?,
               override_owner_id = ?,
               updated_at = ?
           WHERE id = ? AND deleted_at IS NULL AND status != 'PAID'`,
          nextRowAmount,
          nextRowDueDate,
          nextOverrideName,
          nextOverrideCategoryId,
          nextOverrideCategorySet,
          nextOverrideOwnerId,
          timestamp,
          row.id
        );
      }
    }

    const installments = await fetchInstallmentsByTransactionId(
      txn,
      existing.id,
      toLocalDateKey()
    );

    updated = {
      id: existing.id,
      name: txName,
      type: nextType,
      amount: fromCents(nextTotalCents),
      templateAmount:
        txTemplateAmountCents !== null
          ? fromCents(txTemplateAmountCents)
          : null,
      categoryId: txCategoryId,
      ownerId: txOwnerId,
      invoiceId: nextInvoiceId,
      groupId: existing.group_id,
      installmentsCount: nextInstallmentsCount,
      recurrence: nextRecurrence,
      active: nextActive,
      notes: nextNotes,
      createdAt: existing.created_at,
      updatedAt: timestamp,
      installments,
    };
  });

  return updated as unknown as TransactionWithInstallments;
}

export async function deleteTransaction(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<void> {
  await deleteTransactionInternal(db, id, false);
}

export async function deleteTransactionWithUndo(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<UndoReceipt> {
  return (await deleteTransactionInternal(db, id, true)) as UndoReceipt;
}

async function deleteTransactionInternal(
  db: SQLite.SQLiteDatabase,
  id: string,
  captureUndo: boolean
): Promise<UndoReceipt | void> {
  const validId = validateRequiredId(
    id,
    "O identificador do lançamento é obrigatório."
  );

  let receipt: UndoReceipt | undefined;
  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await txn.getFirstAsync<
      Record<string, string | number | null>
    >(
      `SELECT *
       FROM transactions
       WHERE id = ? AND deleted_at IS NULL`,
      validId
    );

    if (!existing) {
      throw new DatabaseError("NOT_FOUND", "Lançamento não encontrado.");
    }

    const summary = await getTransactionDeletionSummary(txn, validId);
    if (
      summary.totalInstallments > 0 &&
      summary.paidInstallments === summary.totalInstallments
    ) {
      throw new DatabaseError(
        "CONFLICT",
        "Todas as parcelas já foram pagas. Estorne os pagamentos para excluir o lançamento."
      );
    }

    const timestamp = nowIsoUtc();

    const installmentRows = captureUndo
      ? await txn.getAllAsync<Record<string, string | number | null>>(
          `SELECT * FROM installments WHERE transaction_id = ? AND deleted_at IS NULL AND paid_amount = 0`,
          validId
        )
      : [];

    await txn.runAsync(
      `UPDATE installments
       SET deleted_at = ?, updated_at = ?
       WHERE transaction_id = ? AND deleted_at IS NULL AND paid_amount = 0`,
      timestamp,
      timestamp,
      validId
    );

    if (
      summary.paidInstallments === 0 &&
      summary.partiallyPaidInstallments === 0
    ) {
      await txn.runAsync(
        `UPDATE transactions
         SET deleted_at = ?, updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`,
        timestamp,
        timestamp,
        validId
      );
    }

    if (captureUndo) {
      const afterTransaction = await txn.getFirstAsync<
        Record<string, string | number | null>
      >(`SELECT * FROM transactions WHERE id = ?`, validId);
      const changedInstallments: UndoSnapshot[] = [];
      for (const before of installmentRows) {
        const after = await txn.getFirstAsync<
          Record<string, string | number | null>
        >(`SELECT * FROM installments WHERE id = ?`, before.id as string);
        changedInstallments.push({ before, after: after! });
      }
      receipt = makeUndoReceipt({
        kind: "deletion",
        id: validId,
        timestamp,
        transaction:
          afterTransaction?.deleted_at === timestamp
            ? { before: existing, after: afterTransaction }
            : null,
        installments: changedInstallments,
        payments: [],
      });
    }
  });
  return receipt;
}

export async function getTransactionDeletionSummary(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<TransactionDeletionSummary> {
  const validId = validateRequiredId(
    id,
    "O identificador do lançamento é obrigatório."
  );
  const counts = await db.getFirstAsync<{
    paid_installments: number;
    partially_paid_installments: number;
    unpaid_installments: number;
    total_installments: number;
  }>(
    `SELECT
       SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) AS paid_installments,
       SUM(CASE WHEN paid_amount > 0 AND status != 'PAID' THEN 1 ELSE 0 END) AS partially_paid_installments,
       SUM(CASE WHEN paid_amount = 0 THEN 1 ELSE 0 END) AS unpaid_installments,
       COUNT(*) AS total_installments
     FROM installments
     WHERE transaction_id = ? AND deleted_at IS NULL`,
    validId
  );

  return {
    paidInstallments: counts?.paid_installments ?? 0,
    partiallyPaidInstallments: counts?.partially_paid_installments ?? 0,
    unpaidInstallments: counts?.unpaid_installments ?? 0,
    totalInstallments: counts?.total_installments ?? 0,
  };
}

export async function deleteTransactionGroup(
  db: SQLite.SQLiteDatabase,
  groupId: string
): Promise<void> {
  const validGroupId = validateRequiredId(
    groupId,
    "O identificador do grupo é obrigatório."
  );

  await db.withExclusiveTransactionAsync(async (txn) => {
    const groupRow = await txn.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM transactions
       WHERE group_id = ? AND deleted_at IS NULL
       LIMIT 1`,
      validGroupId
    );

    if (!groupRow) {
      throw new DatabaseError(
        "NOT_FOUND",
        "Grupo de lançamentos não encontrado."
      );
    }

    const timestamp = nowIsoUtc();

    const transactionRows = await txn.getAllAsync<{
      id: string;
      paid_installments: number;
      unpaid_installments: number;
    }>(
      `SELECT
         t.id,
         SUM(CASE WHEN i.paid_amount > 0 THEN 1 ELSE 0 END) AS paid_installments,
         SUM(CASE WHEN i.paid_amount = 0 THEN 1 ELSE 0 END) AS unpaid_installments
       FROM transactions t
       LEFT JOIN installments i ON i.transaction_id = t.id AND i.deleted_at IS NULL
       WHERE t.group_id = ? AND t.deleted_at IS NULL
       GROUP BY t.id`,
      validGroupId
    );

    const transactionsToDelete = transactionRows
      .filter((row) => row.paid_installments === 0)
      .map((row) => row.id);
    const installmentTransactionIds = transactionRows
      .filter((row) => row.unpaid_installments > 0)
      .map((row) => row.id);

    for (const transactionId of installmentTransactionIds) {
      await txn.runAsync(
        `UPDATE installments
         SET deleted_at = ?, updated_at = ?
         WHERE transaction_id = ? AND deleted_at IS NULL AND paid_amount = 0`,
        timestamp,
        timestamp,
        transactionId
      );
    }

    for (const transactionId of transactionsToDelete) {
      await txn.runAsync(
        `UPDATE installments
         SET deleted_at = ?, updated_at = ?
         WHERE transaction_id = ? AND deleted_at IS NULL`,
        timestamp,
        timestamp,
        transactionId
      );
    }

    for (const transactionId of transactionsToDelete) {
      await txn.runAsync(
        `UPDATE transactions
         SET deleted_at = ?, updated_at = ?
         WHERE id = ? AND deleted_at IS NULL`,
        timestamp,
        timestamp,
        transactionId
      );
    }
  });
}

function resolveOrderBySql(
  sortBy: TransactionSortBy,
  sortOrder: TransactionSortOrder
): string {
  if (
    sortBy !== "overdue_first" &&
    sortBy !== "due_date" &&
    sortBy !== "name"
  ) {
    throw new DatabaseError("VALIDATION_ERROR", "Campo de ordenação inválido.");
  }

  if (sortOrder !== "asc" && sortOrder !== "desc") {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "Direção de ordenação inválida. Use asc ou desc."
    );
  }

  const direction = sortOrder === "desc" ? "DESC" : "ASC";

  if (sortBy === "due_date") {
    return `i.due_date ${direction}, ${EFFECTIVE_SQL.name} COLLATE NOCASE ${direction}, i.number ${direction}`;
  }

  if (sortBy === "name") {
    return `${EFFECTIVE_SQL.name} COLLATE NOCASE ${direction}, i.due_date ${direction}, i.number ${direction}`;
  }

  const overdueDirection = sortOrder === "desc" ? "ASC" : "DESC";
  return `is_overdue ${overdueDirection}, i.due_date ${direction}, ${EFFECTIVE_SQL.name} COLLATE NOCASE ${direction}, i.number ${direction}`;
}

interface ProjectedRecurrenceRow {
  transaction_id: string;
  name: string;
  type: TransactionType;
  category_id: string | null;
  category_name: string | null;
  owner_id: string;
  owner_name: string;
  invoice_id: string | null;
  invoice_name: string | null;
  group_id: string | null;
  installments_count: number;
  recurrence: number;
  active: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  first_due_date: string | null;
  last_due_date: string | null;
  template_amount: number;
}

function sortTransactionListItems(
  items: TransactionListItem[],
  sortBy: TransactionSortBy,
  sortOrder: TransactionSortOrder
): void {
  const direction = sortOrder === "desc" ? -1 : 1;

  items.sort((a, b) => {
    const dueCmp = a.dueDate.localeCompare(b.dueDate) * direction;
    const nameCmp =
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) *
      direction;
    const numCmp = (a.number - b.number) * direction;

    if (sortBy === "due_date") {
      return dueCmp || nameCmp || numCmp;
    }

    if (sortBy === "name") {
      return nameCmp || dueCmp || numCmp;
    }

    const overdueCmp =
      ((b.isOverdue ? 1 : 0) - (a.isOverdue ? 1 : 0)) * direction;
    return overdueCmp || dueCmp || nameCmp || numCmp;
  });
}

export async function listTransactions(
  db: SQLite.SQLiteDatabase,
  filter: TransactionListFilter = {}
): Promise<TransactionListItem[]> {
  const referenceDate = filter.referenceDate ?? new Date();
  const todayKey = toLocalDateKey(referenceDate);

  const sharedWhereClauses: string[] = ["t.deleted_at IS NULL"];
  const sharedWhereParams: (string | number)[] = [];
  const realFilterClauses: string[] = [];
  const realFilterParams: (string | number)[] = [];
  const projectedFilterClauses: string[] = [];
  const projectedFilterParams: (string | number)[] = [];

  if (filter.categoryId !== undefined) {
    const effectiveCatFilter = effectiveCategoryFilterSql(
      filter.categoryId,
      "i",
      "t"
    );
    realFilterClauses.push(effectiveCatFilter.clause);
    realFilterParams.push(...effectiveCatFilter.params);

    if (filter.categoryId === "uncategorized") {
      projectedFilterClauses.push("t.category_id IS NULL");
    } else {
      projectedFilterClauses.push("t.category_id = ?");
      projectedFilterParams.push(filter.categoryId);
    }
  }

  if (filter.ownerId !== undefined) {
    realFilterClauses.push(`(${EFFECTIVE_SQL.ownerId}) = ?`);
    realFilterParams.push(filter.ownerId);

    projectedFilterClauses.push("t.owner_id = ?");
    projectedFilterParams.push(filter.ownerId);
  }

  if (filter.invoiceId !== undefined) {
    sharedWhereClauses.push("t.invoice_id = ?");
    sharedWhereParams.push(filter.invoiceId);
  }

  if (filter.type !== undefined) {
    sharedWhereClauses.push("t.type = ?");
    sharedWhereParams.push(validateTransactionType(filter.type));
  }

  if (filter.groupId !== undefined) {
    sharedWhereClauses.push("t.group_id = ?");
    sharedWhereParams.push(filter.groupId);
  }

  if (filter.search !== undefined) {
    const trimmedSearch = filter.search.trim();
    if (trimmedSearch.length > 0) {
      const escapedSearch = trimmedSearch.replace(/[\\%_]/g, "\\$&");
      realFilterClauses.push(
        `LOWER(${EFFECTIVE_SQL.name}) LIKE LOWER(?) ESCAPE '\\'`
      );
      realFilterParams.push(`%${escapedSearch}%`);

      projectedFilterClauses.push("LOWER(t.name) LIKE LOWER(?) ESCAPE '\\'");
      projectedFilterParams.push(`%${escapedSearch}%`);
    }
  }

  const whereClauses: string[] = [
    ...sharedWhereClauses,
    ...realFilterClauses,
    "i.deleted_at IS NULL",
  ];
  const whereParams: (string | number)[] = [
    ...sharedWhereParams,
    ...realFilterParams,
  ];

  let validMonth: string | null = null;
  if (filter.month !== undefined) {
    validMonth = assertMonthKey(filter.month);
    const range = getMonthDateRange(validMonth);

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

  if (filter.status !== undefined) {
    if (filter.status !== "PENDING" && filter.status !== "PAID") {
      throw new DatabaseError(
        "VALIDATION_ERROR",
        "Status da parcela inválido. Use PENDING ou PAID."
      );
    }

    whereClauses.push("i.status = ?");
    whereParams.push(filter.status);
  }

  const sortBy = filter.sortBy ?? "overdue_first";
  const sortOrder = filter.sortOrder ?? "asc";
  const orderBySql = resolveOrderBySql(sortBy, sortOrder);

  const rows = await db.getAllAsync<TransactionListRow>(
    `SELECT
       i.id AS installment_id,
       t.id AS transaction_id,
       ${EFFECTIVE_SQL.name} AS name,
       t.type AS type,
       i.amount AS amount,
       i.paid_amount AS paid_amount,
       i.number AS number,
       t.installments_count AS installments_count,
       i.due_date AS due_date,
       i.paid_at AS paid_at,
       i.status AS status,
       CASE
         WHEN i.status = 'PENDING' AND substr(i.due_date, 1, 10) < ? THEN 1
         ELSE 0
       END AS is_overdue,
       ${EFFECTIVE_SQL.categoryId} AS category_id,
       c.name AS category_name,
       ${EFFECTIVE_SQL.ownerId} AS owner_id,
       o.name AS owner_name,
       t.invoice_id AS invoice_id,
       inv.name AS invoice_name,
       t.group_id AS group_id,
       t.recurrence AS recurrence,
       t.active AS active,
       t.notes AS notes,
       t.purchase_date AS purchase_date,
       t.created_at AS created_at,
       t.updated_at AS updated_at
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     INNER JOIN owners o ON o.id = (${EFFECTIVE_SQL.ownerId})
     LEFT JOIN categories c ON c.id = (${EFFECTIVE_SQL.categoryId})
     LEFT JOIN invoices inv ON inv.id = t.invoice_id AND inv.deleted_at IS NULL
     WHERE ${whereClauses.join(" AND ")}
     ORDER BY ${orderBySql}`,
    todayKey,
    ...whereParams
  );

  const items: TransactionListItem[] = rows.map((row) => ({
    installmentId: row.installment_id,
    transactionId: row.transaction_id,
    name: row.name,
    type: row.type,
    amount: fromCents(row.amount),
    paidAmount: fromCents(row.paid_amount),
    remainingAmount: fromCents(row.amount - row.paid_amount),
    number: row.number,
    installmentsCount: row.installments_count,
    dueDate: row.due_date,
    paidAt: row.paid_at,
    status: row.status,
    isOverdue: row.is_overdue === 1,
    isProjected: false,
    categoryId: row.category_id,
    categoryName: row.category_name,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    invoiceId: row.invoice_id,
    invoiceName: row.invoice_name,
    groupId: row.group_id,
    recurrence: row.recurrence === 1,
    active: row.active === 1,
    notes: row.notes,
    purchaseDate: row.purchase_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  if (validMonth !== null && filter.status !== "PAID") {
    const recurringRows = await db.getAllAsync<ProjectedRecurrenceRow>(
      `SELECT
         t.id AS transaction_id,
         t.name AS name,
         t.type AS type,
         t.category_id AS category_id,
         c.name AS category_name,
         t.owner_id AS owner_id,
         o.name AS owner_name,
         t.invoice_id AS invoice_id,
         inv.name AS invoice_name,
         t.group_id AS group_id,
         t.installments_count AS installments_count,
         t.recurrence AS recurrence,
         t.active AS active,
         t.notes AS notes,
         t.created_at AS created_at,
         t.updated_at AS updated_at,
         (
           SELECT i1.due_date
           FROM installments i1
           WHERE i1.transaction_id = t.id AND i1.deleted_at IS NULL
           ORDER BY i1.number ASC
           LIMIT 1
         ) AS first_due_date,
         (
           SELECT i2.due_date
           FROM installments i2
           WHERE i2.transaction_id = t.id AND i2.deleted_at IS NULL
           ORDER BY i2.number DESC
           LIMIT 1
         ) AS last_due_date,
         COALESCE(t.template_amount, t.amount) AS template_amount
       FROM transactions t
       INNER JOIN owners o ON o.id = t.owner_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN invoices inv ON inv.id = t.invoice_id AND inv.deleted_at IS NULL
       WHERE t.recurrence = 1
         AND t.active = 1
         AND ${[...sharedWhereClauses, ...projectedFilterClauses].join(" AND ")}`,
      ...sharedWhereParams,
      ...projectedFilterParams
    );

    const projectedItems: TransactionListItem[] = [];

    for (const row of recurringRows) {
      if (!row.first_due_date) {
        continue;
      }

      const firstMonthKey = row.first_due_date.slice(0, 7);
      const lastMonthKey = (row.last_due_date as string).slice(0, 7);

      if (lastMonthKey >= validMonth) {
        continue;
      }

      const monthOffset = diffMonths(firstMonthKey, validMonth);
      const dueDate = addMonthsToDateKey(row.first_due_date, monthOffset);
      const amount = fromCents(row.template_amount);

      projectedItems.push({
        installmentId: `projected:${row.transaction_id}:${validMonth}`,
        transactionId: row.transaction_id,
        name: row.name,
        type: row.type,
        amount,
        paidAmount: 0,
        remainingAmount: amount,
        number: monthOffset + 1,
        installmentsCount: row.installments_count,
        dueDate,
        paidAt: null,
        status: "PENDING",
        isOverdue: dueDate < todayKey,
        isProjected: true,
        categoryId: row.category_id,
        categoryName: row.category_name,
        ownerId: row.owner_id,
        ownerName: row.owner_name,
        invoiceId: row.invoice_id,
        invoiceName: row.invoice_name,
        groupId: row.group_id,
        recurrence: row.recurrence === 1,
        active: row.active === 1,
        notes: row.notes,
        purchaseDate: null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      });
    }

    if (projectedItems.length > 0) {
      items.push(...projectedItems);
      sortTransactionListItems(items, sortBy, sortOrder);
    }
  }

  return items;
}
