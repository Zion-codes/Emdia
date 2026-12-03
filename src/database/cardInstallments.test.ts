import {
  computeCardFirstDueDate,
  computeCardInstallmentDueDates,
  isValidCardDay,
} from "./cardInstallments";

function dueDates(
  purchaseDate: string,
  closingDay: number,
  dueDay: number,
  installmentsCount = 1
): string[] {
  return computeCardInstallmentDueDates({
    purchaseDate,
    closingDay,
    dueDay,
    installmentsCount,
  });
}

describe("computeCardInstallmentDueDates", () => {
  describe("fecha dia 25 e vence dia 5 (due_day < closing_day)", () => {
    it("compra antes do fechamento vai para a fatura que vence no mês seguinte", () => {
      expect(dueDates("2026-11-20", 25, 5)).toEqual(["2026-12-05"]);
    });

    it("compra no dia do fechamento ainda entra na fatura que fecha", () => {
      expect(dueDates("2026-11-25", 25, 5)).toEqual(["2026-12-05"]);
    });

    it("compra depois do fechamento vai para a fatura seguinte", () => {
      expect(dueDates("2026-11-28", 25, 5)).toEqual(["2027-01-05"]);
    });
  });

  describe("fecha dia 3 e vence dia 10 (due_day > closing_day)", () => {
    it("compra antes do fechamento vence no mesmo mês", () => {
      expect(dueDates("2026-05-02", 3, 10)).toEqual(["2026-05-10"]);
    });

    it("compra no dia do fechamento vence no mesmo mês", () => {
      expect(dueDates("2026-05-03", 3, 10)).toEqual(["2026-05-10"]);
    });

    it("compra depois do fechamento vence no mês seguinte", () => {
      expect(dueDates("2026-05-04", 3, 10)).toEqual(["2026-06-10"]);
    });
  });

  it("trata due_day igual a closing_day como vencimento no mês seguinte ao fechamento", () => {
    expect(dueDates("2026-05-10", 10, 10)).toEqual(["2026-06-10"]);
    expect(dueDates("2026-05-11", 10, 10)).toEqual(["2026-07-10"]);
  });

  it("vira o ano quando o vencimento cai em janeiro ou depois", () => {
    expect(dueDates("2026-12-28", 25, 5)).toEqual(["2027-02-05"]);
    expect(dueDates("2026-12-30", 25, 28)).toEqual(["2027-01-28"]);
    expect(dueDates("2026-12-20", 25, 5)).toEqual(["2027-01-05"]);
  });

  it("ajusta o dia 31 ao último dia de meses curtos, sem acumular o ajuste", () => {
    expect(dueDates("2026-01-05", 3, 31, 5)).toEqual([
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
      "2026-06-30",
    ]);
    expect(dueDates("2028-01-05", 3, 31, 2)).toEqual([
      "2028-02-29",
      "2028-03-31",
    ]);
  });

  it("aceita fechamento no dia 31 em meses mais curtos", () => {
    expect(dueDates("2026-02-28", 31, 10)).toEqual(["2026-03-10"]);
    expect(dueDates("2026-04-30", 31, 5)).toEqual(["2026-05-05"]);
  });

  it("gera uma parcela por mês a partir do vencimento da primeira (3x)", () => {
    expect(dueDates("2026-11-28", 25, 5, 3)).toEqual([
      "2027-01-05",
      "2027-02-05",
      "2027-03-05",
    ]);
    expect(dueDates("2026-11-20", 25, 5, 3)).toEqual([
      "2026-12-05",
      "2027-01-05",
      "2027-02-05",
    ]);
  });

  it("aceita data com sufixo de horário ISO", () => {
    expect(dueDates("2026-11-28T10:00:00.000Z", 25, 5)).toEqual(["2027-01-05"]);
  });

  it("rejeita entradas inválidas", () => {
    expect(() => dueDates("2026-13-01", 25, 5)).toThrow("Data inválida");
    expect(() => dueDates("2026-11-20", 0, 5)).toThrow(
      "dias de fechamento e vencimento"
    );
    expect(() => dueDates("2026-11-20", 25, 32)).toThrow(
      "dias de fechamento e vencimento"
    );
    expect(() => dueDates("2026-11-20", 25, 5, 0)).toThrow(
      "quantidade de parcelas"
    );
    expect(() => dueDates("2026-11-20", 25, 5, 1.5)).toThrow(
      "quantidade de parcelas"
    );
  });
});

describe("computeCardFirstDueDate", () => {
  it("retorna só o vencimento da primeira parcela", () => {
    expect(
      computeCardFirstDueDate({
        purchaseDate: "2026-11-28",
        closingDay: 25,
        dueDay: 5,
      })
    ).toBe("2027-01-05");
  });
});

describe("isValidCardDay", () => {
  it("aceita só inteiros entre 1 e 31", () => {
    expect(isValidCardDay(1)).toBe(true);
    expect(isValidCardDay(31)).toBe(true);
    expect(isValidCardDay(0)).toBe(false);
    expect(isValidCardDay(32)).toBe(false);
    expect(isValidCardDay(2.5)).toBe(false);
    expect(isValidCardDay(null)).toBe(false);
    expect(isValidCardDay(undefined)).toBe(false);
  });
});
