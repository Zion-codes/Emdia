import { useQuery } from "@tanstack/react-query";
import type { SQLiteDatabase } from "expo-sqlite";
import {
  addMonthsToMonthKey,
  DatabaseError,
  getFirstUseProgress,
  getMonthlySummaryWithTransactions,
  getSelfOwner,
  listCategories,
  listCategoryColors,
  listOwners,
  listSummaryMonths,
} from "../../database";
import { toMonthKey } from "../../shared/utils/format";
import { useDatabase } from "../../state/database";
import { queryKeys } from "../../shared/query/queryKeys";

export async function loadHomeDashboard(
  db: SQLiteDatabase,
  month: string,
  categoryId: string | null,
  ownerFilter: string | null,
  referenceDate: Date = new Date()
) {
  const owner = await getSelfOwner(db);
  if (!owner)
    throw new DatabaseError("NOT_FOUND", "Responsável local não encontrado.");
  const allOwners = await listOwners(db);
  const owners = allOwners.map((item) => ({
    id: item.id,
    name: item.id === owner.id ? "Você" : item.name,
  }));
  // Sem filtro (ou com responsável removido) a Início soma todos, como as faturas.
  const selected = owners.find((item) => item.id === ownerFilter);
  const ownerId = selected?.id;
  const [
    { summary, transactions },
    categories,
    categoryColors,
    monthRows,
    firstUse,
  ] = await Promise.all([
    getMonthlySummaryWithTransactions(db, {
      month,
      ownerId,
      categoryId: categoryId ?? undefined,
      referenceDate,
    }),
    listCategories(db),
    listCategoryColors(db),
    listSummaryMonths(db, ownerId),
    getFirstUseProgress(db),
  ]);
  // Cores incluem categorias excluídas: o histórico mantém a cor do período.
  const colors = categoryColors;
  const amounts = new Map<
    string,
    { id: string; name: string; color: string; cents: number }
  >();
  const bills = [];
  for (const item of transactions) {
    if (item.type !== "EXPENSE") continue;
    const id = item.categoryId ?? "uncategorized";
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
  const current = toMonthKey(referenceDate);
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
    owners,
    ownerLabel: selected?.name ?? "Todos",
    ownerId,
    months,
    firstUse,
  };
}

export function useHomeDashboard(
  month: string,
  categoryId: string | null,
  ownerId: string | null
) {
  const db = useDatabase();
  return useQuery({
    queryKey: queryKeys.monthlySummary.dashboard(month, categoryId, ownerId),
    queryFn: () => loadHomeDashboard(db, month, categoryId, ownerId),
  });
}
