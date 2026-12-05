import { queryKeys } from "../../src/shared/query/queryKeys";

const financePrefixes = [
  queryKeys.transactions.all(),
  queryKeys.monthlySummary.all(),
  queryKeys.invoices.all(),
  queryKeys.invoiceSummary.all(),
  queryKeys.categories.all(),
  queryKeys.owners.all(),
  queryKeys.investments.all(),
] as const;

export function expectFinanceInvalidated(
  invalidateSpy: jest.SpyInstance
): void {
  expect(invalidateSpy).toHaveBeenCalledTimes(financePrefixes.length);
  for (const queryKey of financePrefixes) {
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey });
  }
}
