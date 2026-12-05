import { DatabaseError } from "../../../database/errors";
import {
  contributionsLabel,
  dateToKey,
  extractErrorMessage,
  formatContributionDate,
  joinMeta,
  keyToDate,
  optionalText,
  totalFontSize,
} from "./investmentHelpers";

describe("investmentHelpers", () => {
  it("uses the database error message and falls back for other errors", () => {
    expect(
      extractErrorMessage(
        new DatabaseError("VALIDATION_ERROR", "Nome inválido."),
        "Falha"
      )
    ).toBe("Nome inválido.");
    expect(
      extractErrorMessage(new DatabaseError("NOT_FOUND", "   "), "Falha")
    ).toBe("Falha");
    expect(extractErrorMessage(new Error("boom"), "Falha")).toBe("Falha");
  });

  it("trims optional text and turns blanks into null", () => {
    expect(optionalText("  Renda fixa ")).toBe("Renda fixa");
    expect(optionalText("   ")).toBeNull();
  });

  it("joins only the metadata that exists", () => {
    expect(joinMeta("Renda fixa", "Banco")).toBe("Renda fixa · Banco");
    expect(joinMeta("Renda fixa", null)).toBe("Renda fixa");
    expect(joinMeta(null, "Banco")).toBe("Banco");
    expect(joinMeta(" ", null)).toBeNull();
    expect(joinMeta(null, null)).toBeNull();
  });

  it("describes the contributions count", () => {
    expect(contributionsLabel(0)).toBe("Nenhum aporte registrado");
    expect(contributionsLabel(1)).toBe("1 aporte");
    expect(contributionsLabel(3)).toBe("3 aportes");
  });

  it("converts between local dates and date keys", () => {
    expect(dateToKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    const date = keyToDate("2026-11-04T10:00:00.000Z");
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([
      2026, 10, 4,
    ]);
    expect(formatContributionDate("2026-11-04")).toBe("04/11/2026");
  });

  it("reduces the total font size as the text grows", () => {
    expect(totalFontSize("R$ 1.000,00")).toBe(32);
    expect(totalFontSize("R$ 100.000,00")).toBe(32);
    expect(totalFontSize("R$ 1.000.000,00")).toBe(28);
    expect(totalFontSize("R$ 1.000.000.000,00")).toBe(24);
  });
});
