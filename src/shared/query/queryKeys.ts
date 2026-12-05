export const queryKeys = {
  transactions: {
    all: () => ["transactions"] as const,
    list: (
      month: string,
      search: string,
      type: string | undefined,
      status: string | undefined,
      categoryId: string | undefined,
      ownerId: string | undefined,
      includeOverdue: boolean,
      sortBy: string
    ) =>
      [
        "transactions",
        month,
        search.trim(),
        type,
        status,
        categoryId,
        ownerId,
        includeOverdue,
        sortBy,
      ] as const,
    purchaseDetail: (transactionId: string) =>
      ["transactions", "purchase-detail", transactionId] as const,
    ownerStatement: (
      ownerId: string,
      period: string,
      type: string | undefined,
      page: number
    ) =>
      ["transactions", "owner-statement", ownerId, period, type, page] as const,
    recurringExpenses: (dateKey: string) =>
      ["transactions", "recurring-expenses", dateKey] as const,
  },
  monthlySummary: {
    all: () => ["monthly-summary"] as const,
    dashboard: (
      month: string,
      categoryId: string | null,
      ownerId: string | null
    ) => ["monthly-summary", "dashboard", month, categoryId, ownerId] as const,
  },
  invoices: {
    all: () => ["invoices"] as const,
    byMonth: (month: string) => ["invoices", month] as const,
  },
  invoiceSummary: {
    all: () => ["invoice-summary"] as const,
    detail: (invoiceId: string | null, month: string) =>
      ["invoice-summary", invoiceId, month] as const,
  },
  categories: {
    all: () => ["categories"] as const,
    byMonth: (month: string) => ["categories", month] as const,
  },
  owners: {
    all: () => ["owners"] as const,
  },
  investments: {
    all: () => ["investments"] as const,
    detail: (investmentId: string) =>
      ["investments", "detail", investmentId] as const,
    contributions: (investmentId: string) =>
      ["investments", "contributions", investmentId] as const,
  },
} as const;
