import {
  distributeCents,
  type Owner,
  type RemainderDistribution,
  type SplitPartInput,
} from "../../../database";
import { parseAmount } from "../../../shared/utils/format";

export const MAX_SPLIT_OWNERS = 10;

export type SplitMode = "equal" | "custom";

export type SplitOwner = { id: string; name: string; isSelf: boolean };

export type SplitErrors = {
  owners?: string;
  parts: Record<string, string>;
  sum?: string;
};

export const SPLIT_OWNERS_FOCUS_KEY = "split-owners";

export const SPLIT_SUM_FOCUS_KEY = "split-sum";

export function splitPartFocusKey(ownerId: string): string {
  return `split-part-${ownerId}`;
}

export function orderSplitOwners(owners: Owner[]): SplitOwner[] {
  return [
    ...owners.filter((owner) => owner.isSelf),
    ...owners.filter((owner) => !owner.isSelf),
  ].map((owner) => ({
    id: owner.id,
    name: owner.isSelf ? "Você" : owner.name,
    isSelf: owner.isSelf,
  }));
}

function partReference(owner: SplitOwner): string {
  return owner.isSelf ? "sua parte" : `parte de ${owner.name}`;
}

export function partLabel(owner: SplitOwner): string {
  return owner.isSelf ? "Sua parte" : `Parte de ${owner.name}`;
}

export function remainderName(owner: SplitOwner): string {
  return owner.isSelf ? "você" : owner.name;
}

export function defaultSplitOwnerIds(
  owners: SplitOwner[],
  ownerId: string
): string[] {
  return owners.length === 2 ? owners.map((owner) => owner.id) : [ownerId];
}

export function computeEqualShares(
  totalCents: number,
  count: number
): number[] {
  if (count === 0 || totalCents < count) {
    return Array.from({ length: count }, (_, index) =>
      index < totalCents ? 1 : 0
    );
  }
  return distributeCents(totalCents, count, "first");
}

export function formatNameList(names: string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

export function remainderMessage(
  names: string[],
  perInstallment: boolean
): string {
  const scope = perInstallment ? " por parcela" : "";
  return `1 centavo a mais${scope} para ${formatNameList(names)}.`;
}

export function partInstallmentsText(
  cents: number,
  installmentsCount: number,
  remainderDistribution: RemainderDistribution,
  formatMoney: (value: number) => string
): string {
  if (cents < installmentsCount) {
    return `${installmentsCount}x de ${formatMoney(0)}`;
  }
  const baseCents = Math.floor(cents / installmentsCount);
  const remainder = cents % installmentsCount;
  const regular = `${installmentsCount}x de ${formatMoney(baseCents / 100)}`;
  if (remainder === 0) return regular;
  const edge = remainderDistribution === "first" ? "primeira" : "última";
  const position = remainder === 1 ? edge : `${edge}s ${remainder}`;
  return `${regular}, ${position} de ${formatMoney((baseCents + 1) / 100)}`;
}

export function parseInputCents(value: string): number {
  const parsed = parseAmount(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0;
}

export function validateSplit({
  owners,
  cents,
  mode,
  installmentsCount,
  totalCents,
}: {
  owners: SplitOwner[];
  cents: number[];
  mode: SplitMode;
  installmentsCount: number;
  totalCents: number;
}): SplitErrors {
  const errors: SplitErrors = { parts: {} };
  if (owners.length < 2) {
    errors.owners = "Selecione pelo menos 2 responsáveis para dividir.";
  }
  owners.forEach((owner, index) => {
    if (mode === "custom" && cents[index] === 0) {
      errors.parts[owner.id] = `Informe a ${partReference(owner)}.`;
    } else if (cents[index] < installmentsCount) {
      errors.parts[owner.id] =
        `A ${partReference(owner)} precisa ter pelo menos 1 centavo por parcela. Reduza as parcelas ou aumente o total.`;
    }
  });
  const sum = cents.reduce((total, value) => total + value, 0);
  if (mode === "custom" && sum !== totalCents) {
    errors.sum = "A soma das partes precisa ser igual ao total.";
  }
  return errors;
}

export function firstSplitFocusKey(
  errors: SplitErrors,
  owners: SplitOwner[]
): string | null {
  if (errors.owners) return SPLIT_OWNERS_FOCUS_KEY;
  const invalidOwner = owners.find((owner) => errors.parts[owner.id]);
  if (invalidOwner) return splitPartFocusKey(invalidOwner.id);
  if (errors.sum) return SPLIT_SUM_FOCUS_KEY;
  return null;
}

export function buildSplitParts({
  owners,
  cents,
  installmentsCount,
  remainderDistribution,
  perInstallmentCents,
}: {
  owners: SplitOwner[];
  cents: number[];
  installmentsCount: number;
  remainderDistribution: RemainderDistribution;
  perInstallmentCents: number[] | null;
}): SplitPartInput[] {
  return owners.map((owner, index) => ({
    ownerId: owner.id,
    amount: (perInstallmentCents?.[index] ?? cents[index]) / 100,
    installmentsCount,
    amountMode: perInstallmentCents ? "per_installment" : "total",
    remainderDistribution,
  }));
}
