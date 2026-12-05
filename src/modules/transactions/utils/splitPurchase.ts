import {
  distributeCents,
  type Owner,
  type RemainderDistribution,
  type SplitPartInput,
} from "../../../database";
import { parseAmount } from "../../../shared/utils/format";

export const MAX_SPLIT_OWNERS = 10;

export type SplitMode = "equal" | "custom";

export type SplitOwner = { id: string; name: string };

export type SplitErrors = {
  owners?: string;
  parts: Record<string, string>;
  sum?: string;
};

export const SPLIT_OWNERS_FOCUS_KEY = "split-owners";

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
  }));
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

export function remainderMessage(names: string[]): string {
  return `1 centavo a mais para ${formatNameList(names)}.`;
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
      errors.parts[owner.id] = `Informe a parte de ${owner.name}.`;
    } else if (cents[index] < installmentsCount) {
      errors.parts[owner.id] =
        `A parte de ${owner.name} precisa ter pelo menos 1 centavo por parcela.`;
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
  if (errors.sum) return splitPartFocusKey(owners[0].id);
  return null;
}

export function buildSplitParts(
  owners: SplitOwner[],
  cents: number[],
  installmentsCount: number,
  remainderDistribution: RemainderDistribution
): SplitPartInput[] {
  return owners.map((owner, index) => ({
    ownerId: owner.id,
    amount: cents[index] / 100,
    installmentsCount,
    amountMode: "total",
    remainderDistribution,
  }));
}
