import {
  buildOwnerShareSummary,
  MAX_SHARE_DETAIL_ITEMS,
  ownerShareTitle,
  type Owner,
  type OwnerStatement,
} from "./owners";

const owner: Owner = {
  id: "o1",
  name: "Carlos",
  isSelf: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function statement(itemCount: number, base: Owner = owner): OwnerStatement {
  return {
    owner: base,
    period: "all",
    page: 1,
    pageSize: itemCount,
    totalPages: 1,
    items: Array.from({ length: itemCount }, (_, index) => ({
      installmentId: `i${index}`,
      transactionId: `t${index}`,
      transactionName: `Item ${index}`,
      type: "EXPENSE" as const,
      number: 1,
      installmentsCount: 1,
      amount: 10,
      paidAmount: 0,
      dueDate: "2026-05-10",
      paidAt: null,
      status: "PENDING" as const,
      isOverdue: false,
      categoryName: null,
      invoiceName: null,
    })),
    totals: {
      incomeTotal: 0,
      expenseTotal: 10 * itemCount,
      netTotal: -10 * itemCount,
      incomePendingTotal: 0,
      incomePaidTotal: 0,
      expensePendingTotal: 10 * itemCount,
      expensePaidTotal: 0,
      expenseOverdueTotal: 0,
      totalCount: itemCount,
    },
  };
}

describe("buildOwnerShareSummary share rules", () => {
  it("titles the statement for another owner and for the user", () => {
    expect(ownerShareTitle(owner)).toBe("Extrato de Carlos");
    expect(ownerShareTitle({ ...owner, isSelf: true })).toBe("Seu extrato");
    const summary = buildOwnerShareSummary(
      statement(1, { ...owner, isSelf: true }),
      {
        mode: "total",
        periodLabel: "maio de 2026",
      }
    );
    expect(summary.startsWith("Seu extrato (maio de 2026)")).toBe(true);
  });

  it("includes the net balance only without a type filter", () => {
    const base = { mode: "total", periodLabel: "x" } as const;
    expect(buildOwnerShareSummary(statement(1), base)).toContain(
      "Saldo líquido"
    );
    expect(
      buildOwnerShareSummary(statement(1), { ...base, type: "EXPENSE" })
    ).not.toContain("Saldo líquido");
  });

  it("uses the provided money formatter", () => {
    const summary = buildOwnerShareSummary(statement(1), {
      mode: "detailed",
      periodLabel: "x",
      formatMoney: () => "<$>",
    });
    expect(summary).toContain("Saídas: <$>");
    expect(summary).toContain("-<$> (Pendente)");
  });

  it("lists every item up to the limit with no remainder line", () => {
    const summary = buildOwnerShareSummary(statement(MAX_SHARE_DETAIL_ITEMS), {
      mode: "detailed",
      periodLabel: "x",
    });
    expect(summary.split("\n").filter((l) => l.startsWith("•"))).toHaveLength(
      200
    );
    expect(summary).not.toContain("e mais");
  });

  it("caps the detailed list and reports the remainder in singular and plural", () => {
    const options = { mode: "detailed", periodLabel: "x" } as const;
    const one = buildOwnerShareSummary(statement(201), options);
    expect(one.split("\n").filter((l) => l.startsWith("•"))).toHaveLength(200);
    expect(one.endsWith("… e mais 1 lançamento.")).toBe(true);
    const many = buildOwnerShareSummary(statement(250), options);
    expect(many.endsWith("… e mais 50 lançamentos.")).toBe(true);
  });

  it("counts the remainder from the total, even when the loaded items are stale", () => {
    const stale = statement(MAX_SHARE_DETAIL_ITEMS);
    stale.totals.totalCount = 250;
    const summary = buildOwnerShareSummary(stale, {
      mode: "detailed",
      periodLabel: "x",
    });
    expect(summary.split("\n").filter((l) => l.startsWith("•"))).toHaveLength(
      200
    );
    expect(summary.endsWith("… e mais 50 lançamentos.")).toBe(true);
  });

  it("uses dd/mm when every item is in one year and the period is not all", () => {
    const monthly = statement(2);
    monthly.period = "current_month";
    const summary = buildOwnerShareSummary(monthly, {
      mode: "detailed",
      periodLabel: "x",
    });
    expect(summary).toContain("• 10/05 - Item 0");
    expect(summary).not.toContain("10/05/2026");
  });

  it("uses dd/mm/yyyy when items span more than one year", () => {
    const multi = statement(2);
    multi.period = "range";
    multi.items[0].dueDate = "2025-12-28";
    multi.items[1].dueDate = "2026-01-05T00:00:00.000Z";
    const summary = buildOwnerShareSummary(multi, {
      mode: "detailed",
      periodLabel: "x",
    });
    expect(summary).toContain("• 28/12/2025 - Item 0");
    expect(summary).toContain("• 05/01/2026 - Item 1");
  });

  it("uses dd/mm/yyyy for the whole period even within a single year", () => {
    const all = statement(1);
    all.period = "all";
    const summary = buildOwnerShareSummary(all, {
      mode: "detailed",
      periodLabel: "x",
    });
    expect(summary).toContain("• 10/05/2026 - Item 0");
  });
});
