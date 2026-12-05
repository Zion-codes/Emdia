import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "./queryKeys";

export async function invalidateFinance(client: QueryClient): Promise<void> {
  await Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.transactions.all() }),
    client.invalidateQueries({ queryKey: queryKeys.monthlySummary.all() }),
    client.invalidateQueries({ queryKey: queryKeys.invoices.all() }),
    client.invalidateQueries({ queryKey: queryKeys.invoiceSummary.all() }),
    client.invalidateQueries({ queryKey: queryKeys.categories.all() }),
    client.invalidateQueries({ queryKey: queryKeys.owners.all() }),
    client.invalidateQueries({ queryKey: queryKeys.investments.all() }),
  ]);
}
