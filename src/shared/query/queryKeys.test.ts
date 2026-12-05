import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { invalidateFinance } from "./invalidateFinance";
import { queryKeys } from "./queryKeys";

describe("queryKeys", () => {
  it("preserves query tuples and separates category catalog from monthly data", () => {
    expect(queryKeys.transactions.all()).toEqual(["transactions"]);
    expect(
      queryKeys.transactions.list(
        "2026-11",
        "  Cafe  ",
        "EXPENSE",
        "PENDING",
        "cat-1",
        "owner-1",
        true,
        "overdue_first"
      )
    ).toEqual([
      "transactions",
      "2026-11",
      "Cafe",
      "EXPENSE",
      "PENDING",
      "cat-1",
      "owner-1",
      true,
      "overdue_first",
    ]);
    expect(queryKeys.transactions.purchaseDetail("tx-1")).toEqual([
      "transactions",
      "purchase-detail",
      "tx-1",
    ]);
    expect(
      queryKeys.transactions.ownerStatement("owner-1", "all", undefined, 2)
    ).toEqual([
      "transactions",
      "owner-statement",
      "owner-1",
      "all",
      undefined,
      2,
    ]);
    expect(
      queryKeys.transactions.ownerStatement(
        "owner-1",
        "current_month",
        "EXPENSE",
        1
      )
    ).not.toEqual(
      queryKeys.transactions.ownerStatement("owner-1", "all", "EXPENSE", 1)
    );
    expect(queryKeys.transactions.recurringExpenses("2026-11-04")).toEqual([
      "transactions",
      "recurring-expenses",
      "2026-11-04",
    ]);
    expect(
      queryKeys.monthlySummary.dashboard("2026-11", null, "owner-1")
    ).toEqual(["monthly-summary", "dashboard", "2026-11", null, "owner-1"]);
    expect(queryKeys.monthlySummary.all()).toEqual(["monthly-summary"]);
    expect(queryKeys.invoices.all()).toEqual(["invoices"]);
    expect(queryKeys.invoices.byMonth("2026-11")).toEqual([
      "invoices",
      "2026-11",
    ]);
    expect(queryKeys.invoiceSummary.all()).toEqual(["invoice-summary"]);
    expect(queryKeys.invoiceSummary.detail(null, "2026-11")).toEqual([
      "invoice-summary",
      null,
      "2026-11",
    ]);
    expect(queryKeys.categories.all()).toEqual(["categories"]);
    expect(queryKeys.categories.byMonth("2026-11")).toEqual([
      "categories",
      "2026-11",
    ]);
    expect(queryKeys.owners.all()).toEqual(["owners"]);
    expect(queryKeys.investments.all()).toEqual(["investments"]);
    expect(queryKeys.investments.detail("inv-1")).toEqual([
      "investments",
      "detail",
      "inv-1",
    ]);
    expect(queryKeys.investments.contributions("inv-1")).toEqual([
      "investments",
      "contributions",
      "inv-1",
    ]);
  });
});

describe("invalidateFinance", () => {
  it("invalidates all finance variants, leaves other families fresh, and waits for active refetch", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    const keys = [
      queryKeys.transactions.list(
        "2026-11",
        "a",
        undefined,
        undefined,
        undefined,
        undefined,
        false,
        "date"
      ),
      queryKeys.transactions.list(
        "2026-12",
        "b",
        "EXPENSE",
        "PAID",
        "cat",
        "owner",
        true,
        "name"
      ),
      queryKeys.transactions.ownerStatement("owner", "all", "INCOME", 2),
      queryKeys.transactions.purchaseDetail("disabled"),
      queryKeys.transactions.recurringExpenses("2026-11-04"),
      queryKeys.monthlySummary.dashboard("2026-11", null, null),
      queryKeys.invoices.byMonth("2026-11"),
      queryKeys.invoices.byMonth("2026-12"),
      queryKeys.invoiceSummary.detail("invoice", "2026-11"),
      queryKeys.categories.all(),
      queryKeys.categories.byMonth("2026-11"),
      queryKeys.owners.all(),
      queryKeys.investments.all(),
      queryKeys.investments.detail("inv-1"),
      queryKeys.investments.contributions("inv-1"),
    ] as const;
    for (const key of keys) client.setQueryData(key, "cached");
    client.setQueryData(["unrelated", "kept"], "cached");

    let refetches = 0;
    const active = new QueryObserver(client, {
      queryKey: queryKeys.invoices.byMonth("2026-11"),
      queryFn: async () => {
        refetches += 1;
        return "fresh";
      },
    });
    const unsubscribe = active.subscribe(() => undefined);
    await active.refetch();
    refetches = 0;
    const disabled = new QueryObserver(client, {
      queryKey: queryKeys.transactions.purchaseDetail("disabled"),
      enabled: false,
      queryFn: async () => "should not run",
    });
    const unsubscribeDisabled = disabled.subscribe(() => undefined);

    await invalidateFinance(client);

    expect(refetches).toBeGreaterThan(0);
    expect(client.getQueryData(["unrelated", "kept"])).toBe("cached");
    for (const key of keys) {
      if (
        JSON.stringify(key) ===
        JSON.stringify(queryKeys.invoices.byMonth("2026-11"))
      )
        continue;
      const query = client.getQueryCache().find({ queryKey: key, exact: true });
      expect(query?.state.isInvalidated).toBe(true);
    }
    expect(client.getQueryData(queryKeys.invoices.byMonth("2026-11"))).toBe(
      "fresh"
    );
    unsubscribeDisabled();
    unsubscribe();
    client.clear();
  });
});
