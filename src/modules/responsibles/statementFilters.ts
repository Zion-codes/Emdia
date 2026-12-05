import { addMonthsToMonthKey, getMonthDateRange } from "../../database/dates";
import type {
  OwnerStatementFilter,
  OwnerStatementTypeFilter,
} from "../../database/repositories/owners";
import { formatMonthYear, toMonthKey } from "../../shared/utils/format";

export type StatementPeriodId =
  "current_month" | "next_month" | "last_3_months" | "all";

export type StatementTypeId = "ALL" | OwnerStatementTypeFilter;

export const DEFAULT_STATEMENT_PERIOD: StatementPeriodId = "current_month";
export const DEFAULT_STATEMENT_TYPE: StatementTypeId = "ALL";

export const STATEMENT_PERIOD_OPTIONS: {
  id: StatementPeriodId;
  label: string;
}[] = [
  { id: "current_month", label: "Mês atual" },
  { id: "next_month", label: "Próximo mês" },
  { id: "last_3_months", label: "Últimos 3 meses" },
  { id: "all", label: "Tudo" },
];

export const STATEMENT_TYPE_OPTIONS: { id: StatementTypeId; label: string }[] =
  [
    { id: "ALL", label: "Todos" },
    { id: "INCOME", label: "Entradas" },
    { id: "EXPENSE", label: "Saídas" },
  ];

/**
 * Traduz a escolha de período da tela para o filtro do repositório. O mês é
 * resolvido na hora da consulta, então o filtro acompanha a virada de mês.
 */
export function buildStatementPeriodFilter(
  period: StatementPeriodId,
  referenceDate: Date
): Pick<OwnerStatementFilter, "period" | "from" | "to"> {
  if (period !== "last_3_months") {
    return { period };
  }

  const currentMonth = toMonthKey(referenceDate);
  return {
    period: "range",
    from: getMonthDateRange(addMonthsToMonthKey(currentMonth, -2)).start,
    to: getMonthDateRange(currentMonth).end,
  };
}

const TYPE_LABEL_SUFFIX: Record<OwnerStatementTypeFilter, string> = {
  INCOME: " · só entradas",
  EXPENSE: " · só saídas",
};

function monthOffset(referenceDate: Date, offset: number): Date {
  return new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth() + offset,
    1
  );
}

function buildPeriodText(
  period: StatementPeriodId,
  referenceDate: Date
): string {
  if (period === "all") {
    return "todo o período";
  }
  if (period === "current_month") {
    return formatMonthYear(referenceDate);
  }
  if (period === "next_month") {
    return formatMonthYear(monthOffset(referenceDate, 1));
  }
  const start = monthOffset(referenceDate, -2);
  if (start.getFullYear() !== referenceDate.getFullYear()) {
    return `${formatMonthYear(start)} a ${formatMonthYear(referenceDate)}`;
  }
  const startMonth = start.toLocaleDateString("pt-BR", { month: "long" });
  return `${startMonth} a ${formatMonthYear(referenceDate)}`;
}

export function buildStatementPeriodLabel(
  period: StatementPeriodId,
  type: OwnerStatementTypeFilter | undefined,
  referenceDate: Date
): string {
  const text = buildPeriodText(period, referenceDate);
  return type === undefined ? text : `${text}${TYPE_LABEL_SUFFIX[type]}`;
}
