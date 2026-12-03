import * as SQLite from "expo-sqlite";
import { toMonthKey } from "../../shared/utils/format";
import { addMonthsToMonthKey, assertMonthKey } from "../dates";
import {
  effectiveCategoryFilterSql,
  effectiveOccurrenceSql,
} from "../effectiveOccurrence";
import { DatabaseError } from "../errors";
import { fromCents, toCents } from "../money";
import { listTransactions, type TransactionListItem } from "./transactions";

export interface MonthlySummaryOptions {
  month?: string;
  ownerId?: string;
  categoryId?: string;
  referenceDate?: Date;
}

export interface MonthlyTotals {
  incomeTotal: number;
  expenseTotal: number;
  cashFlow: number;
  paidIncomeTotal: number;
  paidExpenseTotal: number;
  realizedCashFlow: number;
}

export interface MonthlyComparison {
  previousMonth: string;
  incomeTotal: number;
  expenseTotal: number;
  cashFlow: number;
  incomeDelta: number;
  expenseDelta: number;
  cashFlowDelta: number;
  incomeChangePercent: number | null;
  expenseChangePercent: number | null;
  cashFlowChangePercent: number | null;
}

export interface CategoryBudgetProgress {
  categoryId: string;
  categoryName: string;
  categoryColor: string | null;
  categoryIcon: string | null;
  budgetAmount: number;
  spentAmount: number;
  remainingAmount: number;
  percentage: number;
  isExceeded: boolean;
}

export interface MonthlySummary {
  month: string;
  ownerId: string | null;
  totals: MonthlyTotals;
  comparison: MonthlyComparison;
  overdueCount: number;
  overdueAmount: number;
  previousMonthsOverdueCount: number;
  previousMonthsOverdueAmount: number;
  toPayAmount: number;
  categoryBudgets: CategoryBudgetProgress[];
  goalAmount: number | null;
}

interface OverdueRow {
  overdue_count: number;
  overdue_cents: number;
}

interface RealizedRow {
  paid_income_cents: number;
  paid_expense_cents: number;
}

interface CategoryBudgetRow {
  category_id: string;
  category_name: string;
  category_color: string | null;
  category_icon: string | null;
  budget_cents: number | null;
}

function roundToTwoDecimals(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function computeChangePercent(
  deltaCents: number,
  previousCents: number
): number | null {
  if (previousCents === 0) {
    return null;
  }

  return roundToTwoDecimals((deltaCents / Math.abs(previousCents)) * 100);
}

async function assertActiveOwnerExists(
  db: SQLite.SQLiteDatabase,
  ownerId: string
): Promise<void> {
  const row = await db.getFirstAsync<{ id: string }>(
    `SELECT id
     FROM owners
     WHERE id = ? AND deleted_at IS NULL`,
    ownerId
  );

  if (!row) {
    throw new DatabaseError("NOT_FOUND", "Responsável não encontrado.");
  }
}

type TransactionScope = { clause: string; params: string[] };

const EFFECTIVE_SQL = effectiveOccurrenceSql("i", "t");

function transactionScope(
  ownerId: string | null,
  categoryId?: string
): TransactionScope {
  const clauses: string[] = [];
  const params: string[] = [];
  if (ownerId) {
    clauses.push(`AND (${EFFECTIVE_SQL.ownerId}) = ?`);
    params.push(ownerId);
  }
  if (categoryId) {
    const categoryFilter = effectiveCategoryFilterSql(categoryId, "i", "t");
    clauses.push(`AND ${categoryFilter.clause}`);
    params.push(...categoryFilter.params);
  }
  return { clause: clauses.join(" "), params };
}

interface MonthAmountsInCents {
  income: number;
  expense: number;
  pendingExpense: number;
  overdueCount: number;
  overdueAmountCents: number;
  categoryExpenses: Map<string, number>;
}

function sumMonth(items: TransactionListItem[]): MonthAmountsInCents {
  let income = 0;
  let expense = 0;
  let pendingExpense = 0;
  let overdueCount = 0;
  let overdueAmountCents = 0;
  const categoryExpenses = new Map<string, number>();

  for (const item of items) {
    const amount = toCents(item.amount);
    const paid = toCents(item.paidAmount);
    if (item.type === "INCOME") {
      income += amount;
      continue;
    }

    expense += amount;
    if (item.categoryId) {
      const spent = categoryExpenses.get(item.categoryId) ?? 0;
      categoryExpenses.set(item.categoryId, spent + amount);
    }
    if (item.status === "PENDING") {
      const remaining = amount - paid;
      pendingExpense += remaining;
      if (!item.isProjected && item.isOverdue) {
        overdueCount += 1;
        overdueAmountCents += remaining;
      }
    }
  }

  return {
    income,
    expense,
    pendingExpense,
    overdueCount,
    overdueAmountCents,
    categoryExpenses,
  };
}

async function getRealizedTotalsForMonth(
  db: SQLite.SQLiteDatabase,
  month: string,
  scope: TransactionScope
): Promise<{ paidIncome: number; paidExpense: number }> {
  const row = (await db.getFirstAsync<RealizedRow>(
    `SELECT
       COALESCE(SUM(CASE WHEN t.type = 'INCOME' THEN ip.amount ELSE 0 END), 0) AS paid_income_cents,
       COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN ip.amount ELSE 0 END), 0) AS paid_expense_cents
     FROM installment_payments ip
     INNER JOIN installments i ON i.id = ip.installment_id
     INNER JOIN transactions t ON t.id = i.transaction_id
     WHERE ip.deleted_at IS NULL
       AND i.deleted_at IS NULL
       AND t.deleted_at IS NULL
       AND substr(ip.paid_at, 1, 7) = ?
       ${scope.clause}`,
    [month, ...scope.params]
  ))!;

  return {
    paidIncome: row.paid_income_cents,
    paidExpense: row.paid_expense_cents,
  };
}

async function getOverdueSummary(
  db: SQLite.SQLiteDatabase,
  exclusiveCutoff: string,
  scope: TransactionScope
): Promise<{ overdueCount: number; overdueAmount: number }> {
  const params: string[] = [exclusiveCutoff];
  params.push(...scope.params);

  const row = await db.getFirstAsync<OverdueRow>(
    `SELECT
       COUNT(*) AS overdue_count,
       COALESCE(SUM(i.amount - i.paid_amount), 0) AS overdue_cents
     FROM installments i
     INNER JOIN transactions t ON t.id = i.transaction_id
     WHERE t.type = 'EXPENSE'
       AND i.status = 'PENDING'
       AND t.deleted_at IS NULL
       AND i.deleted_at IS NULL
       AND substr(i.due_date, 1, 10) < ?
       ${scope.clause}`,
    params
  );

  return {
    overdueCount: row!.overdue_count,
    overdueAmount: fromCents(row!.overdue_cents),
  };
}

function getCategoryBudgets(
  db: SQLite.SQLiteDatabase,
  month: string
): Promise<CategoryBudgetRow[]> {
  return db.getAllAsync<CategoryBudgetRow>(
    `SELECT
       c.id AS category_id,
       c.name AS category_name,
       c.color AS category_color,
       c.icon AS category_icon,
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
     WHERE c.deleted_at IS NULL`,
    month
  );
}

function categoryBudgetProgress(
  rows: CategoryBudgetRow[],
  expenses: Map<string, number>
): CategoryBudgetProgress[] {
  const result: CategoryBudgetProgress[] = [];

  for (const row of rows) {
    if (row.budget_cents === null || row.budget_cents <= 0) {
      continue;
    }

    const budgetCents = row.budget_cents;
    const spentCents = expenses.get(row.category_id) ?? 0;
    const percentage = roundToTwoDecimals((spentCents / budgetCents) * 100);

    result.push({
      categoryId: row.category_id,
      categoryName: row.category_name,
      categoryColor: row.category_color,
      categoryIcon: row.category_icon,
      budgetAmount: fromCents(budgetCents),
      spentAmount: fromCents(spentCents),
      remainingAmount: fromCents(budgetCents - spentCents),
      percentage,
      isExceeded: spentCents > budgetCents,
    });
  }

  result.sort((a, b) => {
    if (b.percentage !== a.percentage) {
      return b.percentage - a.percentage;
    }

    return a.categoryName.localeCompare(b.categoryName, undefined, {
      sensitivity: "base",
    });
  });

  return result;
}

async function getEffectiveGoalAmount(
  db: SQLite.SQLiteDatabase,
  month: string
): Promise<number | null> {
  const row = await db.getFirstAsync<{ amount: number }>(
    `SELECT amount
     FROM goals
     WHERE since <= ? AND deleted_at IS NULL
     ORDER BY since DESC
     LIMIT 1`,
    month
  );

  if (!row || row.amount === 0) {
    return null;
  }

  return fromCents(row.amount);
}

export async function getMonthlySummaryWithTransactions(
  db: SQLite.SQLiteDatabase,
  options?: MonthlySummaryOptions
): Promise<{ summary: MonthlySummary; transactions: TransactionListItem[] }> {
  const referenceDate = options?.referenceDate ?? new Date();
  const month =
    options?.month !== undefined
      ? assertMonthKey(options.month)
      : toMonthKey(referenceDate);
  const ownerId = options?.ownerId ?? null;

  if (ownerId !== null) {
    await assertActiveOwnerExists(db, ownerId);
  }

  const scope = transactionScope(ownerId, options?.categoryId);
  const previousMonth = addMonthsToMonthKey(month, -1);
  const isCurrentMonth = month === toMonthKey(referenceDate);
  const filter = {
    ownerId: options?.ownerId,
    categoryId: options?.categoryId,
    referenceDate,
  };
  const [
    transactions,
    previousTransactions,
    realized,
    previousMonthsOverdue,
    budgetRows,
    goalAmount,
  ] = await Promise.all([
    listTransactions(db, { ...filter, month }),
    listTransactions(db, { ...filter, month: previousMonth }),
    getRealizedTotalsForMonth(db, month, scope),
    isCurrentMonth
      ? getOverdueSummary(db, `${month}-01`, scope)
      : Promise.resolve({ overdueCount: 0, overdueAmount: 0 }),
    getCategoryBudgets(db, month),
    getEffectiveGoalAmount(db, month),
  ]);

  const current = sumMonth(transactions);
  const previous = sumMonth(previousTransactions);
  const categoryBudgets = categoryBudgetProgress(
    budgetRows,
    current.categoryExpenses
  );
  const toPayAmount = fromCents(current.pendingExpense);
  const cashFlowCents = current.income - current.expense;
  const realizedCashFlowCents = realized.paidIncome - realized.paidExpense;

  const prevCashFlowCents = previous.income - previous.expense;

  const incomeDeltaCents = current.income - previous.income;
  const expenseDeltaCents = current.expense - previous.expense;
  const cashFlowDeltaCents = cashFlowCents - prevCashFlowCents;

  const summary: MonthlySummary = {
    month,
    ownerId,
    totals: {
      incomeTotal: fromCents(current.income),
      expenseTotal: fromCents(current.expense),
      cashFlow: fromCents(cashFlowCents),
      paidIncomeTotal: fromCents(realized.paidIncome),
      paidExpenseTotal: fromCents(realized.paidExpense),
      realizedCashFlow: fromCents(realizedCashFlowCents),
    },
    comparison: {
      previousMonth,
      incomeTotal: fromCents(previous.income),
      expenseTotal: fromCents(previous.expense),
      cashFlow: fromCents(prevCashFlowCents),
      incomeDelta: fromCents(incomeDeltaCents),
      expenseDelta: fromCents(expenseDeltaCents),
      cashFlowDelta: fromCents(cashFlowDeltaCents),
      incomeChangePercent: computeChangePercent(
        incomeDeltaCents,
        previous.income
      ),
      expenseChangePercent: computeChangePercent(
        expenseDeltaCents,
        previous.expense
      ),
      cashFlowChangePercent: computeChangePercent(
        cashFlowDeltaCents,
        prevCashFlowCents
      ),
    },
    overdueCount: current.overdueCount,
    overdueAmount: fromCents(current.overdueAmountCents),
    previousMonthsOverdueCount: previousMonthsOverdue.overdueCount,
    previousMonthsOverdueAmount: previousMonthsOverdue.overdueAmount,
    toPayAmount,
    categoryBudgets: options?.categoryId
      ? categoryBudgets.filter(
          (budget) => budget.categoryId === options.categoryId
        )
      : categoryBudgets,
    goalAmount,
  };

  return { summary, transactions };
}

export async function getMonthlySummary(
  db: SQLite.SQLiteDatabase,
  options?: MonthlySummaryOptions
): Promise<MonthlySummary> {
  const { summary } = await getMonthlySummaryWithTransactions(db, options);
  return summary;
}

export function listSummaryMonths(
  db: SQLite.SQLiteDatabase,
  ownerId?: string
): Promise<{ month: string }[]> {
  const ownerParam = ownerId ?? null;
  return db.getAllAsync<{ month: string }>(
    `SELECT DISTINCT substr(i.due_date, 1, 7) AS month
       FROM installments i JOIN transactions t ON t.id = i.transaction_id
       WHERE (? IS NULL OR (${EFFECTIVE_SQL.ownerId}) = ?)
         AND t.deleted_at IS NULL AND i.deleted_at IS NULL
     UNION
     SELECT DISTINCT substr(ip.paid_at, 1, 7) AS month
       FROM installment_payments ip
       JOIN installments i ON i.id = ip.installment_id
       JOIN transactions t ON t.id = i.transaction_id
       WHERE (? IS NULL OR (${EFFECTIVE_SQL.ownerId}) = ?)
         AND t.deleted_at IS NULL AND i.deleted_at IS NULL AND ip.deleted_at IS NULL`,
    ownerParam,
    ownerParam,
    ownerParam,
    ownerParam
  );
}

export interface FirstUseProgress {
  hasCategory: boolean;
  hasTransaction: boolean;
  hasInvoice: boolean;
}

/** Progresso global (qualquer mês, sem filtros) usado no estado de primeiro uso. */
export async function getFirstUseProgress(
  db: SQLite.SQLiteDatabase
): Promise<FirstUseProgress> {
  const row = await db.getFirstAsync<{
    categories: number;
    transactions: number;
    invoices: number;
  }>(
    `SELECT
       EXISTS (SELECT 1 FROM categories WHERE deleted_at IS NULL) AS categories,
       EXISTS (SELECT 1 FROM transactions WHERE deleted_at IS NULL) AS transactions,
       EXISTS (SELECT 1 FROM invoices WHERE deleted_at IS NULL) AS invoices`
  );

  return {
    hasCategory: row?.categories === 1,
    hasTransaction: row?.transactions === 1,
    hasInvoice: row?.invoices === 1,
  };
}
