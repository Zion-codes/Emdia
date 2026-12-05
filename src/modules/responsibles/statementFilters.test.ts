import { buildStatementPeriodLabel } from "./statementFilters";

describe("buildStatementPeriodLabel", () => {
  const may = new Date(2026, 4, 15, 12);
  const january = new Date(2026, 0, 15, 12);

  it("names the current and the next month", () => {
    expect(buildStatementPeriodLabel("current_month", undefined, may)).toBe(
      "maio de 2026"
    );
    expect(buildStatementPeriodLabel("next_month", undefined, may)).toBe(
      "junho de 2026"
    );
  });

  it("spans three months inside one year or across two", () => {
    expect(buildStatementPeriodLabel("last_3_months", undefined, may)).toBe(
      "março a maio de 2026"
    );
    expect(buildStatementPeriodLabel("last_3_months", undefined, january)).toBe(
      "novembro de 2025 a janeiro de 2026"
    );
  });

  it("describes the whole period", () => {
    expect(buildStatementPeriodLabel("all", undefined, may)).toBe(
      "todo o período"
    );
  });

  it("appends the type filter", () => {
    expect(buildStatementPeriodLabel("all", "INCOME", may)).toBe(
      "todo o período · só entradas"
    );
    expect(buildStatementPeriodLabel("current_month", "EXPENSE", may)).toBe(
      "maio de 2026 · só saídas"
    );
  });
});
