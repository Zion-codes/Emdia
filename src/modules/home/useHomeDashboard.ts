import { useQuery } from "@tanstack/react-query";
import type { SQLiteDatabase } from "expo-sqlite";
import {
  addMonthsToMonthKey,
  DatabaseError,
  getMonthlySummary,
  getSelfOwner,
  listCategories,
  listSummaryMonths,
  listTransactions,
} from "../../database";
import { toMonthKey } from "../../shared/utils/format";
import { useDatabase } from "../../state/database";

export async function loadHomeDashboard(
  db: SQLiteDatabase,
  month: string,
  categoryId: string | null
) {
  const owner = await getSelfOwner(db);
  if (!owner)
    throw new DatabaseError("NOT_FOUND", "Responsável local não encontrado.");
  const [summary, categories, items, monthRows] = await Promise.all([
    getMonthlySummary(db, {
      month,
      ownerId: owner.id,
      categoryId: categoryId ?? undefined,
    }),
    listCategories(db),
    listTransactions(db, {
      month,
      ownerId: owner.id,
      type: "EXPENSE",
      sortBy: "overdue_first",
    }),
    listSummaryMonths(db, owner.id),
  ]);
  const colors = new Map(
    categories.map((category) => [category.id, category.color])
  );
  const amounts = new Map<
    string,
    { id: string; name: string; color: string; cents: number }
  >();
  const bills = [];
  for (const item of items) {
    const id = item.categoryId ?? "uncategorized";
    if (item.isProjected || (categoryId && categoryId !== id)) continue;
    if (item.status === "PENDING") bills.push(item);
    const group = amounts.get(id) ?? {
      id,
      name: item.categoryName ?? "Sem categoria",
      color: colors.get(id) ?? "#64748B",
      cents: 0,
    };
    group.cents += Math.round(item.amount * 100);
    amounts.set(id, group);
  }
  const expenses = Array.from(amounts.values())
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name, "pt-BR"))
    .map(({ cents, ...group }) => ({ ...group, amount: cents / 100 }));
  const current = toMonthKey(new Date());
  const months = Array.from(
    new Set([
      current,
      month,
      addMonthsToMonthKey(month, -1),
      addMonthsToMonthKey(month, 1),
      ...monthRows.map((row) => row.month),
    ])
  )
    .sort()
    .reverse();
  return {
    summary,
    expenses,
    categories,
    bills,
    ownerName: owner.name,
    ownerId: owner.id,
    months,
  };
}

export function useHomeDashboard(month: string, categoryId: string | null) {
  const db = useDatabase();
  return useQuery({
    queryKey: ["monthly-summary", "dashboard", month, categoryId],
    queryFn: () => loadHomeDashboard(db, month, categoryId),
  });
}
