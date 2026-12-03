import { addMonthsToMonthKey, normalizeDateKey } from "./dates";
import { DatabaseError } from "./errors";

export interface CardInstallmentDueDatesInput {
  /** Data da compra (AAAA-MM-DD). */
  purchaseDate: string;
  /** Dia de fechamento da fatura (1 a 31). */
  closingDay: number;
  /** Dia de vencimento da fatura (1 a 31). */
  dueDay: number;
  /** Quantidade de parcelas (>= 1). */
  installmentsCount: number;
}

export function isValidCardDay(day: number | null | undefined): day is number {
  return (
    typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 31
  );
}

function dateKeyInMonth(monthKey: string, day: number): string {
  const [year, month] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${monthKey}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/**
 * Calcula o vencimento de cada parcela de uma compra no cartão.
 *
 * - Compra até o dia de fechamento (inclusive) cai na fatura que fecha no mês
 *   da compra; depois dele, na fatura que fecha no mês seguinte.
 * - O vencimento fica no mês do fechamento quando `dueDay > closingDay`; caso
 *   contrário, no mês seguinte ao fechamento.
 * - Dias inexistentes no mês são ajustados para o último dia do mês.
 * - A parcela k vence k-1 meses depois da primeira.
 */
export function computeCardInstallmentDueDates(
  input: CardInstallmentDueDatesInput
): string[] {
  const purchaseDate = normalizeDateKey(input.purchaseDate);
  if (!isValidCardDay(input.closingDay) || !isValidCardDay(input.dueDay)) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "Os dias de fechamento e vencimento devem estar entre 1 e 31."
    );
  }
  if (
    !Number.isInteger(input.installmentsCount) ||
    input.installmentsCount < 1
  ) {
    throw new DatabaseError(
      "VALIDATION_ERROR",
      "A quantidade de parcelas deve ser um inteiro maior que zero."
    );
  }

  const purchaseMonth = purchaseDate.slice(0, 7);
  const purchaseDay = Number(purchaseDate.slice(8, 10));
  const closingMonth =
    purchaseDay <= input.closingDay
      ? purchaseMonth
      : addMonthsToMonthKey(purchaseMonth, 1);
  const firstDueMonth =
    input.dueDay > input.closingDay
      ? closingMonth
      : addMonthsToMonthKey(closingMonth, 1);

  return Array.from({ length: input.installmentsCount }, (_, index) =>
    dateKeyInMonth(addMonthsToMonthKey(firstDueMonth, index), input.dueDay)
  );
}

export function computeCardFirstDueDate(
  input: Omit<CardInstallmentDueDatesInput, "installmentsCount">
): string {
  return computeCardInstallmentDueDates({ ...input, installmentsCount: 1 })[0];
}
