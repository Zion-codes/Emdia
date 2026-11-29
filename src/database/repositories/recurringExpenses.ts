import type { SQLiteDatabase } from "expo-sqlite";
import {
  addMonthsToDateKey,
  addMonthsToMonthKey,
  diffMonths,
  getMonthDateRange,
  toLocalDateKey,
} from "../dates";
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
  name: string;
  firstDate: string;
  lastMonth: string;
  lastAmount: number;
  pendingDate: string | null;
  pendingAmount: number | null;
  nextMonthCents: number;
}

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
  const rows = await db.getAllAsync<RecurrenceRow>(
    `SELECT t.id, t.name, first.due_date AS firstDate,
            substr(last.due_date, 1, 7) AS lastMonth, last.amount AS lastAmount,
            substr(pending.due_date, 1, 10) AS pendingDate, pending.amount AS pendingAmount,
            COALESCE((SELECT SUM(i.amount) FROM installments i
                      WHERE i.transaction_id = t.id AND i.deleted_at IS NULL
                        AND substr(i.due_date, 1, 10) BETWEEN ? AND ?), 0) AS nextMonthCents
     FROM transactions t
     JOIN owners o ON o.id = t.owner_id AND o.is_self = 1 AND o.deleted_at IS NULL
     JOIN installments first ON first.id = (
       SELECT id FROM installments WHERE transaction_id = t.id AND deleted_at IS NULL
       ORDER BY number LIMIT 1
     )
     JOIN installments last ON last.id = (
       SELECT id FROM installments WHERE transaction_id = t.id AND deleted_at IS NULL
       ORDER BY number DESC LIMIT 1
     )
     LEFT JOIN installments pending ON pending.id = (
       SELECT id FROM installments WHERE transaction_id = t.id AND deleted_at IS NULL
         AND status = 'PENDING' AND substr(due_date, 1, 10) >= ?
       ORDER BY due_date, number LIMIT 1
     )
     WHERE t.type = 'EXPENSE' AND t.recurrence = 1 AND t.active = 1 AND t.deleted_at IS NULL`,
    start,
    end,
    today
  );

  let totalCents = 0;
  const items = rows.map((row) => {
    totalCents += row.nextMonthCents;
    if (row.lastMonth < nextMonth) totalCents += row.lastAmount;
    return {
      transactionId: row.id,
      name: row.name,
      nextDueDate: row.pendingDate ?? nextProjectedDate(row, today),
      amount: fromCents(row.pendingAmount ?? row.lastAmount),
    };
  });
  items.sort(
    (a, b) =>
      a.nextDueDate.localeCompare(b.nextDueDate) ||
      a.name.localeCompare(b.name, "pt-BR")
  );
  return { items, nextMonth, nextMonthTotal: fromCents(totalCents) };
}
