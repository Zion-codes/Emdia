import {
  capitalizeFirst,
  formatAmountInput,
  formatCurrency,
  formatDate,
  formatDayMonth,
  formatFullDate,
  formatMonth,
  formatMonthYear,
  HIDDEN_MONEY,
  normalizeSpokenMoney,
  parseAmount,
  toMonthKey,
} from "./format";

describe("format utilities", () => {
  it("formats currency and hidden money constant", () => {
    expect(HIDDEN_MONEY).toBe("R$ ••••");
    expect(formatCurrency(1234.56)).toContain("1.234,56");
  });

  it("normalizes masked amounts in spoken text only", () => {
    expect(normalizeSpokenMoney(`Falta pagar: ${HIDDEN_MONEY}`)).toBe(
      "Falta pagar: valor oculto"
    );
    expect(normalizeSpokenMoney(`${HIDDEN_MONEY} e ${HIDDEN_MONEY}`)).toBe(
      "valor oculto e valor oculto"
    );
    expect(normalizeSpokenMoney("Pago R$ 0,00 e saldo -R$ 2,00")).toBe(
      "Pago R$ 0,00 e saldo -R$ 2,00"
    );
  });

  it("formats dates in pt-BR", () => {
    const date = new Date(2026, 2, 15, 12, 0, 0);
    const iso = date.toISOString();

    expect(formatDate(iso)).toMatch(/15/);
    expect(formatDayMonth(iso)).toBe("15/03");
    expect(formatFullDate(date)).toBe("15/03/2026");
    expect(formatMonth(date).toLowerCase()).toBe("março");
    expect(formatMonthYear(date).toLowerCase()).toContain("2026");
    expect(toMonthKey(date)).toBe("2026-03");
  });

  it("formats and parses amounts and text", () => {
    expect(capitalizeFirst("em dia")).toBe("Em dia");
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount(" 99,90 ")).toBe(99.9);
    expect(formatAmountInput(42.5)).toBe("42,50");
  });

  it.each([
    ["12,50", 12.5],
    ["12.50", 12.5],
    ["1.234,56", 1234.56],
    ["1234.5", 1234.5],
    ["1234", 1234],
    ["1.234,00", 1234],
    ["0", 0],
  ])("parses %s as %s", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each([
    "1.234",
    "12.345",
    "12,345",
    "1234.567",
    "1.234,567",
    "12.34,56",
    "1,234.56",
    "1 2",
    "1e3",
  ])("rejects ambiguous or invalid amount %s", (input) => {
    expect(parseAmount(input)).toBeNaN();
  });
});
