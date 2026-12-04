import {
  INVALID_AMOUNT_FORMAT_MESSAGE,
  parseAmount,
} from "../../../shared/utils/format";

export type TransactionFormField = "name" | "installments" | "amount" | "owner";
export type FieldErrors = Partial<Record<TransactionFormField, string>>;

export type TransactionFormValidationInput = {
  name: string;
  amount: string;
  installments: string;
  owner: string;
  amountLocked?: boolean;
  installmentsLocked?: boolean;
  validateName?: boolean;
  validateAmount?: boolean;
  validateInstallments?: boolean;
  validateOwner?: boolean;
};

export function validateTransactionForm({
  name,
  amount,
  installments,
  owner,
  amountLocked = false,
  installmentsLocked = false,
  validateName = true,
  validateAmount = true,
  validateInstallments = true,
  validateOwner = true,
}: TransactionFormValidationInput): FieldErrors {
  const errors: FieldErrors = {};
  if (validateName && !name.trim())
    errors.name = "Informe o nome do lançamento.";

  if (validateInstallments && !installmentsLocked) {
    const count = Number(installments.trim() || "0");
    if (!Number.isInteger(count) || count < 1 || count > 360) {
      errors.installments = "Informe entre 1 e 360 parcelas.";
    }
  }

  if (validateAmount && !amountLocked) {
    const parsed = parseAmount(amount);
    if (!Number.isFinite(parsed)) {
      errors.amount = INVALID_AMOUNT_FORMAT_MESSAGE;
    } else {
      const cents = Math.round((parsed + Number.EPSILON) * 100);
      if (cents <= 0 || !Number.isSafeInteger(cents)) {
        errors.amount = "Informe um valor válido maior que zero.";
      }
    }
  }

  if (validateOwner && !owner) errors.owner = "Selecione um responsável.";
  return errors;
}

export function firstTransactionFormError(
  errors: FieldErrors
): TransactionFormField | null {
  return (
    (["name", "installments", "amount", "owner"] as const).find(
      (field) => errors[field] !== undefined
    ) ?? null
  );
}
