import type { SQLiteDatabase } from "expo-sqlite";
import {
  addMonthsToDateKey,
  addMonthsToMonthKey,
  diffMonths,
  getMonthDateRange,
  toLocalDateKey,
} from "../dates";
import { effectiveOccurrenceSql } from "../effectiveOccurrence";
import { fromCents } from "../money";

export interface RecurringExpense {
  transactionId: string;
  name: string;
  amount: number;
  nextDueDate: string;
}

export interface RecurringExpensesOverview {
  items: RecurringExpense[];
  nextMonth: string;
  nextMonthTotal: number;
}

interface RecurrenceRow {
  id: string;
  baseName: string;
  isSelfBase: number;
  firstDate: string;
  lastMonth: string;
  templateAmount: number;
  pendingName: string | null;
  pendingDate: string | null;
  pendingAmount: number | null;
  nextMonthCents: number;
}

const EFFECTIVE_SQL = effectiveOccurrenceSql("i", "t");

function nextProjectedDate(row: RecurrenceRow, today: string): string {
  const currentMonth = today.slice(0, 7);
  const month =
    row.lastMonth < currentMonth
      ? currentMonth
      : addMonthsToMonthKey(row.lastMonth, 1);
  const offset = diffMonths(row.firstDate.slice(0, 7), month);
  const dueDate = addMonthsToDateKey(row.firstDate, offset);
  return dueDate >= today
    ? dueDate
    : addMonthsToDateKey(row.firstDate, offset + 1);
}

export async function getRecurringExpensesOverview(
  db: SQLiteDatabase,
  referenceDate = new Date()
): Promise<RecurringExpensesOverview> {
  const today = toLocalDateKey(referenceDate);
  const nextMonth = addMonthsToMonthKey(today.slice(0, 7), 1);
  const { start, end } = getMonthDateRange(nextMonth);
  const selfOwner = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM owners WHERE is_self = 1 AND deleted_at IS NULL LIMIT 1`
  );
  if (!selfOwner) {
    return { items: [], nextMonth, nextMonthTotal: 0 };
  }

  const rows = await db.getAllAsync<RecurrenceRow>(
    `SELECT t.id, t.name AS baseName,
            CASE WHEN t.owner_id = ? THEN 1 ELSE 0 END AS isSelfBase,
            first.due_date AS firstDate,
            substr(last.due_date, 1, 7) AS lastMonth,
            COALESCE(t.template_amount, t.amount) AS templateAmount,
            CASE WHEN pending.id IS NOT NULL
              THEN COALESCE(pending.override_name, t.name)
              ELSE NULL
            END AS pendingName,
            substr(pending.due_date, 1, 10) AS pendingDate,
            pending.amount AS pendingAmount,
            COALESCE((SELECT SUM(i.amount) FROM installments i
                      WHERE i.transaction_id = t.id AND i.deleted_at IS NULL
                        AND (${EFFECTIVE_SQL.ownerId}) = ?
                        AND substr(i.due_date, 1, 10) BETWEEN ? AND ?), 0) AS nextMonthCents
     FROM transactions t
     JOIN installments first ON first.id = (
       SELECT id FROM installments WHERE transaction_id = t.id AND deleted_at IS NULL
       ORDER BY number LIMIT 1
     )
     JOIN installments last ON last.id = (
       SELECT id FROM installments WHERE transaction_id = t.id AND deleted_at IS NULL
       ORDER BY number DESC LIMIT 1
     )
     LEFT JOIN installments pending ON pending.id = (
       SELECT i.id FROM installments i
       WHERE i.transaction_id = t.id AND i.deleted_at IS NULL
         AND (${EFFECTIVE_SQL.ownerId}) = ?
         AND i.status = 'PENDING' AND substr(i.due_date, 1, 10) >= ?
       ORDER BY i.due_date, i.number LIMIT 1
     )
     WHERE t.type = 'EXPENSE' AND t.recurrence = 1 AND t.active = 1 AND t.deleted_at IS NULL`,
    selfOwner.id,
    selfOwner.id,
    start,
    end,
    selfOwner.id,
    today
  );

  let totalCents = 0;
  const items: RecurringExpense[] = [];
  for (const row of rows) {
    totalCents += row.nextMonthCents;
    if (row.isSelfBase === 1 && row.lastMonth < nextMonth) {
      totalCents += row.templateAmount;
    }
    if (row.pendingDate !== null) {
      items.push({
        transactionId: row.id,
        name: row.pendingName as string,
        nextDueDate: row.pendingDate,
        amount: fromCents(row.pendingAmount as number),
      });
    } else if (row.isSelfBase === 1) {
      items.push({
        transactionId: row.id,
        name: row.baseName,
        nextDueDate: nextProjectedDate(row, today),
        amount: fromCents(row.templateAmount),
      });
    }
  }
  items.sort(
    (a, b) =>
      a.nextDueDate.localeCompare(b.nextDueDate) ||
      a.name.localeCompare(b.name, "pt-BR")
  );
  return { items, nextMonth, nextMonthTotal: fromCents(totalCents) };
}
