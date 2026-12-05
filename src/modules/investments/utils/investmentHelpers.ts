import { isDatabaseError } from "../../../database";
import { formatFullDate } from "../../../shared/utils/format";

export function extractErrorMessage(error: unknown, fallback: string): string {
  if (isDatabaseError(error) && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export function optionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function joinMeta(
  type: string | null,
  institution: string | null
): string | null {
  const parts = [type, institution].filter(
    (part): part is string => part !== null && part.trim().length > 0
  );
  return parts.length === 0 ? null : parts.join(" · ");
}

export function contributionsLabel(count: number): string {
  if (count === 0) return "Nenhum aporte registrado";
  return count === 1 ? "1 aporte" : `${count} aportes`;
}

export function dateToKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function keyToDate(dateKey: string): Date {
  const [year, month, day] = dateKey.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

export function formatContributionDate(dateKey: string): string {
  return formatFullDate(keyToDate(dateKey));
}

export function totalFontSize(text: string): number {
  if (text.length <= 13) return 32;
  return text.length <= 16 ? 28 : 24;
}
