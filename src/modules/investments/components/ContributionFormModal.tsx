import { useQueryClient } from "@tanstack/react-query";
import { type JSX, useCallback, useRef, useState } from "react";
import { ScrollView, TextInput, TouchableOpacity, View } from "react-native";
import {
  createContribution,
  deleteContribution,
  type InvestmentContribution,
  updateContribution,
} from "../../../database";
import { DateField } from "../../../shared/components/DateField";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { Text } from "../../../shared/components/Text";
import { queryKeys } from "../../../shared/query/queryKeys";
import { useColors, useThemedStyles } from "../../../shared/theme";
import { formatAmountInput, parseAmount } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { useSnackbar } from "../../../state/snackbar";
import { opacity } from "../../../theme/tokens";
import { useCloseGuard } from "../hooks/useCloseGuard";
import {
  dateToKey,
  extractErrorMessage,
  formatContributionDate,
  keyToDate,
  optionalText,
} from "../utils/investmentHelpers";
import { DeleteConfirmBox } from "./DeleteConfirmBox";
import { formStyles } from "./formStyles";
import { GuardedModal } from "./GuardedModal";

type ContributionFormModalProps = {
  visible: boolean;
  investmentId: string;
  contribution: InvestmentContribution | null;
  onClose: () => void;
};

export function ContributionFormModal({
  visible,
  investmentId,
  contribution,
  onClose,
}: ContributionFormModalProps): JSX.Element {
  return (
    <GuardedModal
      visible={visible}
      title={contribution ? "Editar aporte" : "Registrar aporte"}
      testID="contribution-form-modal"
      onClose={onClose}
    >
      {(register) => (
        <ContributionFormContent
          investmentId={investmentId}
          contribution={contribution}
          onClose={onClose}
          register={register}
        />
      )}
    </GuardedModal>
  );
}

type ContributionFormContentProps = {
  investmentId: string;
  contribution: InvestmentContribution | null;
  onClose: () => void;
  register: (handler: () => void) => void;
};

function ContributionFormContent({
  investmentId,
  contribution,
  onClose,
  register,
}: ContributionFormContentProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(formStyles);
  const db = useDatabase();
  const queryClient = useQueryClient();
  const money = useMoney();
  const { showSuccess } = useSnackbar();
  const { isHidden } = usePrivacy();
  const isEditing = contribution !== null;

  const [today] = useState(() => new Date());
  const [initial] = useState(() => ({
    amount:
      !contribution || isHidden ? "" : formatAmountInput(contribution.amount),
    dateKey: contribution
      ? contribution.contributedAt.slice(0, 10)
      : dateToKey(today),
    notes: contribution?.notes ?? "",
  }));
  const [amount, setAmount] = useState(initial.amount);
  const [dateKey, setDateKey] = useState(initial.dateKey);
  const [notes, setNotes] = useState(initial.notes);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const amountRef = useRef<TextInput>(null);

  const isDirty =
    amount !== initial.amount ||
    dateKey !== initial.dateKey ||
    notes !== initial.notes;

  const isBusy = useCallback((): boolean => submitting.current, []);
  useCloseGuard({ subject: "aporte", isDirty, isBusy, onClose, register });

  const run = async (
    action: () => Promise<void>,
    fallback: string
  ): Promise<void> => {
    if (submitting.current) return;
    submitting.current = true;
    setIsSubmitting(true);
    setOperationError(null);
    try {
      await action();
    } catch (error) {
      setOperationError(extractErrorMessage(error, fallback));
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const invalidate = (): void => {
    void queryClient.invalidateQueries({
      queryKey: queryKeys.investments.all(),
    });
  };

  const handleSave = async (): Promise<void> => {
    const trimmedAmount = amount.trim();
    const parsedAmount =
      trimmedAmount.length > 0 ? parseAmount(trimmedAmount) : undefined;
    const keepsHiddenAmount = isEditing && isHidden;
    const isValid =
      parsedAmount === undefined ? keepsHiddenAmount : parsedAmount > 0;
    if (!isValid) {
      setAmountError("Informe um valor maior que zero.");
      amountRef.current?.focus();
      return;
    }
    const notesValue = optionalText(notes);
    await run(async () => {
      if (contribution) {
        await updateContribution(db, contribution.id, {
          amount: parsedAmount,
          contributedAt: dateKey,
          notes: notesValue,
        });
      } else {
        await createContribution(db, {
          investmentId,
          amount: parsedAmount!,
          contributedAt: dateKey,
          notes: notesValue,
        });
      }
      invalidate();
      showSuccess({
        message: contribution ? "Aporte atualizado" : "Aporte registrado",
      });
      onClose();
    }, "Não foi possível salvar o aporte. Tente novamente.");
  };

  const handleDelete = async (): Promise<void> => {
    await run(async () => {
      await deleteContribution(db, contribution!.id);
      invalidate();
      showSuccess({ message: "Aporte excluído" });
      onClose();
    }, "Não foi possível excluir o aporte. Tente novamente.");
  };

  const deleteMessage = contribution
    ? isHidden
      ? `Excluir o aporte de ${formatContributionDate(contribution.contributedAt)}? O total investido será recalculado.`
      : `Excluir o aporte de ${money(contribution.amount)} de ${formatContributionDate(contribution.contributedAt)}? O total investido será recalculado.`
    : "";

  return (
    <ScrollView
      testID="contribution-form-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Valor do aporte (R$) *</Text>
        <MoneyInput
          ref={amountRef}
          value={amount}
          onChangeValue={(value) => {
            setAmount(value);
            setAmountError(null);
          }}
          placeholder={
            isEditing && isHidden ? "Deixe vazio para manter" : "0,00"
          }
          accessibilityLabel="Valor do aporte (R$)"
          errorMessage={amountError ?? undefined}
          errorID="contribution-amount-error"
          testID="contribution-amount-input"
        />
      </View>

      <DateField
        label="Data do aporte *"
        value={keyToDate(dateKey)}
        onChange={(date) => setDateKey(dateToKey(date))}
        maximumDate={today}
        testID="contribution-date-field"
      />

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Observações (opcional)</Text>
        <TextInput
          value={notes}
          onChangeText={setNotes}
          maxLength={500}
          multiline
          textAlignVertical="top"
          placeholderTextColor={colors.placeholder}
          accessibilityLabel="Observações"
          testID="contribution-notes-input"
          style={[styles.input, styles.multiline]}
        />
      </View>

      {operationError ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.operationError}
          testID="contribution-form-error"
        >
          {operationError}
        </Text>
      ) : null}

      {confirmingDelete ? (
        <DeleteConfirmBox
          message={deleteMessage}
          confirmLabel="Excluir aporte"
          busyLabel="Excluindo aporte…"
          isBusy={isSubmitting}
          testID="contribution-delete-confirm-box"
          onBack={() => setConfirmingDelete(false)}
          onConfirm={() => {
            void handleDelete();
          }}
        />
      ) : (
        <View style={styles.actions}>
          <TouchableOpacity
            onPress={() => {
              void handleSave();
            }}
            disabled={isSubmitting}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
            testID="contribution-submit-button"
            style={[styles.primaryButton, isSubmitting && styles.busy]}
          >
            <Text style={styles.primaryButtonText}>
              {isSubmitting
                ? isEditing
                  ? "Salvando aporte…"
                  : "Registrando aporte…"
                : isEditing
                  ? "Salvar aporte"
                  : "Registrar aporte"}
            </Text>
          </TouchableOpacity>
          {isEditing ? (
            <TouchableOpacity
              onPress={() => setConfirmingDelete(true)}
              disabled={isSubmitting}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityState={{ disabled: isSubmitting }}
              testID="contribution-delete-button"
              style={[styles.dangerOutlineButton, isSubmitting && styles.busy]}
            >
              <Text style={styles.dangerOutlineText}>Excluir aporte</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}
