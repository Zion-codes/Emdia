import * as SQLite from "expo-sqlite";
import { toMonthKey } from "../../shared/utils/format";
import { assertMonthKey } from "../dates";
import { DatabaseError } from "../errors";
import { fromCents, toCents, toPositiveCents } from "../money";
import { generateUuid, nowIsoUtc } from "../utils";

export interface Category {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  budget: number | null;
  transactionsCount: number;
  budgetsEndingCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryBudget {
  id: string;
  categoryId: string;
  month: string;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCategoryInput {
  name: string;
  color?: string | null;
  icon?: string | null;
  budget?: number | null;
  month?: string;
}

export interface UpdateCategoryInput {
  budget?: number | null;
  month?: string;
  name?: string;
  color?: string | null;
  icon?: string | null;
}

export interface CategoryQueryOptions {
  month?: string;
}

interface CategoryRow {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  budget_cents: number | null;
  transactions_count: number;
  future_budgets_count: number;
  created_at: string;
  updated_at: string;
}

interface CategoryBudgetRow {
  id: string;
  category_id: string;
  month: string;
  amount: number;
  created_at: string;
  updated_at: string;
}

function mapCategoryRow(row: CategoryRow): Category {
  const budget =
    row.budget_cents !== null && row.budget_cents > 0
      ? fromCents(row.budget_cents)
      : null;

  return {
    id: row.id,
    name: row.name,
    color: row.color,
    icon: row.icon,
    budget,
    transactionsCount: row.transactions_count,
    budgetsEndingCount: row.future_budgets_count + Number(budget !== null),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategoryBudgetRow(row: CategoryBudgetRow): CategoryBudget {
  return {
    id: row.id,
    categoryId: row.category_id,
    month: row.month,
    amount: fromCents(row.amount),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Lançamentos que apontam para a categoria, direto ou por ocorrência com
 * categoria própria. Mantidos mesmo depois da exclusão (histórico).
 */
const CATEGORY_TRANSACTIONS_COUNT_SQL = `(
         SELECT COUNT(*)
         FROM (
           SELECT t.id
           FROM transactions t
           WHERE t.category_id = c.id AND t.deleted_at IS NULL
           UNION
           SELECT t.id
           FROM installments i
           INNER JOIN transactions t ON t.id = i.transaction_id
           WHERE i.override_category_id = c.id
             AND i.override_category_set = 1
             AND i.deleted_at IS NULL
             AND t.deleted_at IS NULL
         )
       )`;

const FUTURE_BUDGETS_COUNT_SQL = `(
         SELECT COUNT(*)
         FROM category_budgets cb
         WHERE cb.category_id = c.id
           AND cb.month > ?
           AND cb.amount > 0
           AND cb.deleted_at IS NULL
       )`;

function resolveTargetMonth(options?: CategoryQueryOptions): string {
  if (options?.month !== undefined) {
    return assertMonthKey(options.month);
  }

  return toMonthKey(new Date());
}

function validateCategoryName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "O nome da categoria é obrigatório."
    );
  }

  return trimmed;
}

async function assertCategoryExists(
  db: SQLite.SQLiteDatabase,
  id: string
): Promise<{
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
  created_at: string;
  updated_at: string;
}> {
  const row = await db.getFirstAsync<{
    id: string;
    name: string;
    color: string | null;
    icon: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, name, color, icon, created_at, updated_at
     FROM categories
     WHERE id = ? AND deleted_at IS NULL`,
    id
  );

  if (!row) {
    throw new DatabaseError("NOT_FOUND", "Categoria não encontrada.");
  }

  return row;
}

export async function listCategories(
  db: SQLite.SQLiteDatabase,
  options?: CategoryQueryOptions
): Promise<Category[]> {
  const month = resolveTargetMonth(options);
  const rows = await db.getAllAsync<CategoryRow>(
    `SELECT
       c.id,
       c.name,
       c.color,
       c.icon,
       c.created_at,
       c.updated_at,
       ${CATEGORY_TRANSACTIONS_COUNT_SQL} AS transactions_count,
       ${FUTURE_BUDGETS_COUNT_SQL} AS future_budgets_count,
       (
         SELECT cb.amount
         FROM category_budgets cb
         WHERE cb.category_id = c.id
           AND cb.month <= ?
           AND cb.deleted_at IS NULL
         ORDER BY cb.month DESC
         LIMIT 1
       ) AS budget_cents
     FROM categories c
     WHERE c.deleted_at IS NULL
     ORDER BY c.name COLLATE NOCASE ASC`,
    month,
    month
  );

  return rows.map(mapCategoryRow);
}

export async function getCategoryById(
  db: SQLite.SQLiteDatabase,
  id: string,
  options?: CategoryQueryOptions
): Promise<Category | null> {
  const month = resolveTargetMonth(options);
  const row = await db.getFirstAsync<CategoryRow>(
    `SELECT
       c.id,
       c.name,
       c.color,
       c.icon,
       c.created_at,
       c.updated_at,
       ${CATEGORY_TRANSACTIONS_COUNT_SQL} AS transactions_count,
       ${FUTURE_BUDGETS_COUNT_SQL} AS future_budgets_count,
       (
         SELECT cb.amount
         FROM category_budgets cb
         WHERE cb.category_id = c.id
           AND cb.month <= ?
           AND cb.deleted_at IS NULL
         ORDER BY cb.month DESC
         LIMIT 1
       ) AS budget_cents
     FROM categories c
     WHERE c.id = ? AND c.deleted_at IS NULL`,
    month,
    month,
    id
  );

  return row ? mapCategoryRow(row) : null;
}

export async function createCategory(
  db: SQLite.SQLiteDatabase,
  input: CreateCategoryInput
): Promise<Category> {
  const name = validateCategoryName(input.name);
  const color = input.color ?? null;
  const icon = input.icon ?? null;
  const month = resolveTargetMonth({ month: input.month });
  const budgetCents =
    input.budget !== undefined && input.budget !== null
      ? toCents(input.budget)
      : null;

  const id = generateUuid();
  const timestamp = nowIsoUtc();

  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync(
      `INSERT INTO categories (id, name, color, icon, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      id,
      name,
      color,
      icon,
      timestamp,
      timestamp
    );

    if (budgetCents !== null && budgetCents > 0) {
      await txn.runAsync(
        `INSERT INTO category_budgets (id, category_id, month, amount, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        generateUuid(),
        id,
        month,
        budgetCents,
        timestamp,
        timestamp
      );
    }
  });

  return {
    id,
    name,
    color,
    icon,
    budget:
      budgetCents !== null && budgetCents > 0 ? fromCents(budgetCents) : null,
    transactionsCount: 0,
    budgetsEndingCount: Number(budgetCents !== null && budgetCents > 0),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function updateCategory(
  db: SQLite.SQLiteDatabase,
  id: string,
  input: UpdateCategoryInput
): Promise<Category> {
  const month = resolveTargetMonth(input);
  let updated!: Category;
  await db.withExclusiveTransactionAsync(async (txn) => {
    const existing = await assertCategoryExists(txn, id);
    const name =
      input.name !== undefined
        ? validateCategoryName(input.name)
        : existing.name;
    const color = input.color !== undefined ? input.color : existing.color;
    const icon = input.icon !== undefined ? input.icon : existing.icon;
    const timestamp = nowIsoUtc();

    await txn.runAsync(
      `UPDATE categories
       SET name = ?, color = ?, icon = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      name,
      color,
      icon,
      timestamp,
      id
    );

    if (input.budget !== undefined) {
      if (input.budget === null) {
        await removeCategoryBudgetInTxn(txn, id, month, timestamp);
      } else {
        await writeBudget(
          txn,
          id,
          month,
          toPositiveCents(input.budget),
          timestamp
        );
      }
    }
    updated = (await getCategoryById(txn, id, { month })) as Category;
  });
  return updated;
}

/** Cores de todas as categorias, inclusive excluídas, para o histórico. */
export async function listCategoryColors(
  db: SQLite.SQLiteDatabase
): Promise<Map<string, string | null>> {
  const rows = await db.getAllAsync<{ id: string; color: string | null }>(
    `SELECT id, color FROM categories`
  );

  return new Map(rows.map((row) => [row.id, row.color]));
}

/**
 * Exclusão lógica: a categoria sai das listas de escolha, dos novos
 * lançamentos e dos orçamentos do mês atual em diante. O vínculo dos
 * lançamentos e os orçamentos dos meses anteriores continuam intactos,
 * para o histórico seguir resolvendo nome, cor e ícone.
 */
export async function deleteCategory(
  db: SQLite.SQLiteDatabase,
  id: string,
  options?: CategoryQueryOptions
): Promise<void> {
  const month = resolveTargetMonth(options);
  await db.withExclusiveTransactionAsync(async (txn) => {
    await assertCategoryExists(txn, id);
    const timestamp = nowIsoUtc();

    await removeCategoryBudgetInTxn(txn, id, month, timestamp);

    await txn.runAsync(
      `UPDATE categories
       SET deleted_at = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      timestamp,
      timestamp,
      id
    );
  });
}

export async function getCategoryBudgetForMonth(
  db: SQLite.SQLiteDatabase,
  categoryId: string,
  month: string
): Promise<number | null> {
  const validMonth = assertMonthKey(month);
  const row = await db.getFirstAsync<{ amount: number }>(
    `SELECT amount
     FROM category_budgets
     WHERE category_id = ? AND month <= ? AND deleted_at IS NULL
     ORDER BY month DESC
     LIMIT 1`,
    categoryId,
    validMonth
  );

  if (!row || row.amount === 0) {
    return null;
  }

  return fromCents(row.amount);
}

async function writeBudget(
  txn: SQLite.SQLiteDatabase,
  categoryId: string,
  month: string,
  newAmountCents: number,
  timestamp: string
): Promise<void> {
  const previousRow = await txn.getFirstAsync<{ amount: number }>(
    `SELECT amount
     FROM category_budgets
     WHERE category_id = ? AND month < ? AND deleted_at IS NULL
     ORDER BY month DESC
     LIMIT 1`,
    categoryId,
    month
  );
  const previousEffectiveCents = previousRow?.amount ?? 0;

  const currentRow = await txn.getFirstAsync<{ id: string }>(
    `SELECT id
     FROM category_budgets
     WHERE category_id = ? AND month = ? AND deleted_at IS NULL`,
    categoryId,
    month
  );

  if (currentRow) {
    if (newAmountCents === previousEffectiveCents) {
      await txn.runAsync(
        `UPDATE category_budgets
         SET deleted_at = ?, updated_at = ?
         WHERE id = ?`,
        timestamp,
        timestamp,
        currentRow.id
      );
    } else {
      await txn.runAsync(
        `UPDATE category_budgets
         SET amount = ?, updated_at = ?
         WHERE id = ?`,
        newAmountCents,
        timestamp,
        currentRow.id
      );
    }
    return;
  }

  if (newAmountCents !== previousEffectiveCents) {
    await txn.runAsync(
      `INSERT INTO category_budgets (id, category_id, month, amount, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      generateUuid(),
      categoryId,
      month,
      newAmountCents,
      timestamp,
      timestamp
    );
  }
}

async function removeCategoryBudgetInTxn(
  txn: SQLite.SQLiteDatabase,
  categoryId: string,
  month: string,
  timestamp: string
): Promise<void> {
  await writeBudget(txn, categoryId, month, 0, timestamp);
  await txn.runAsync(
    `UPDATE category_budgets
     SET deleted_at = ?, updated_at = ?
     WHERE category_id = ? AND month > ? AND deleted_at IS NULL`,
    timestamp,
    timestamp,
    categoryId,
    month
  );
}

export async function setCategoryBudget(
  db: SQLite.SQLiteDatabase,
  categoryId: string,
  month: string,
  amount: number
): Promise<number> {
  const validMonth = assertMonthKey(month);
  const newAmountCents = toPositiveCents(amount);

  await db.withExclusiveTransactionAsync(async (txn) => {
    await assertCategoryExists(txn, categoryId);
    await writeBudget(txn, categoryId, validMonth, newAmountCents, nowIsoUtc());
  });

  return fromCents(newAmountCents);
}

export async function removeCategoryBudget(
  db: SQLite.SQLiteDatabase,
  categoryId: string,
  month: string
): Promise<void> {
  const validMonth = assertMonthKey(month);

  await db.withExclusiveTransactionAsync(async (txn) => {
    await assertCategoryExists(txn, categoryId);
    await removeCategoryBudgetInTxn(txn, categoryId, validMonth, nowIsoUtc());
  });
}

export async function listCategoryBudgetHistory(
  db: SQLite.SQLiteDatabase,
  categoryId: string
): Promise<CategoryBudget[]> {
  await assertCategoryExists(db, categoryId);
  const rows = await db.getAllAsync<CategoryBudgetRow>(
    `SELECT id, category_id, month, amount, created_at, updated_at
     FROM category_budgets
     WHERE category_id = ? AND deleted_at IS NULL
     ORDER BY month DESC`,
    categoryId
  );

  return rows.map(mapCategoryBudgetRow);
}
