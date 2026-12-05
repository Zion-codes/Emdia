import { useQueryClient } from "@tanstack/react-query";
import { type JSX, useCallback, useRef, useState } from "react";
import { ScrollView, TextInput, TouchableOpacity, View } from "react-native";
import {
  createInvestment,
  deleteInvestment,
  type Investment,
  updateInvestment,
} from "../../../database";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { Text } from "../../../shared/components/Text";
import { queryKeys } from "../../../shared/query/queryKeys";
import { useColors, useThemedStyles } from "../../../shared/theme";
import { formatAmountInput, parseAmount } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { usePrivacy } from "../../../state/privacy";
import { useSnackbar } from "../../../state/snackbar";
import { opacity } from "../../../theme/tokens";
import { useCloseGuard } from "../hooks/useCloseGuard";
import { extractErrorMessage, optionalText } from "../utils/investmentHelpers";
import { DeleteConfirmBox } from "./DeleteConfirmBox";
import { formStyles } from "./formStyles";
import { GuardedModal } from "./GuardedModal";

type InvestmentFormModalProps = {
  visible: boolean;
  investment: Investment | null;
  onClose: () => void;
  onDeleted?: () => void;
};

export function InvestmentFormModal({
  visible,
  investment,
  onClose,
  onDeleted,
}: InvestmentFormModalProps): JSX.Element {
  return (
    <GuardedModal
      visible={visible}
      title={investment ? "Editar investimento" : "Novo investimento"}
      testID="investment-form-modal"
      onClose={onClose}
    >
      {(register) => (
        <InvestmentFormContent
          investment={investment}
          onClose={onClose}
          onDeleted={onDeleted}
          register={register}
        />
      )}
    </GuardedModal>
  );
}

type InvestmentFormContentProps = {
  investment: Investment | null;
  onClose: () => void;
  onDeleted?: () => void;
  register: (handler: () => void) => void;
};

function deleteQuestion(investment: Investment): string {
  const question = `Excluir o investimento ${investment.name}?`;
  if (investment.contributionsCount === 0) return question;
  const consequence =
    investment.contributionsCount === 1
      ? "O aporte registrado também será excluído."
      : `${investment.contributionsCount} aportes registrados também serão excluídos.`;
  return `${question} ${consequence}`;
}

function InvestmentFormContent({
  investment,
  onClose,
  onDeleted,
  register,
}: InvestmentFormContentProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(formStyles);
  const db = useDatabase();
  const queryClient = useQueryClient();
  const { showSuccess } = useSnackbar();
  const { isHidden } = usePrivacy();
  const isEditing = investment !== null;

  const [initial] = useState(() => ({
    name: investment?.name ?? "",
    type: investment?.type ?? "",
    institution: investment?.institution ?? "",
    balance:
      !investment || isHidden
        ? ""
        : formatAmountInput(investment.currentBalance),
    notes: investment?.notes ?? "",
  }));
  const [name, setName] = useState(initial.name);
  const [type, setType] = useState(initial.type);
  const [institution, setInstitution] = useState(initial.institution);
  const [balance, setBalance] = useState(initial.balance);
  const [notes, setNotes] = useState(initial.notes);
  const [nameError, setNameError] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const nameRef = useRef<TextInput>(null);

  const isDirty =
    name !== initial.name ||
    type !== initial.type ||
    institution !== initial.institution ||
    balance !== initial.balance ||
    notes !== initial.notes;

  const isBusy = useCallback((): boolean => submitting.current, []);
  useCloseGuard({
    subject: "investimento",
    isDirty,
    isBusy,
    onClose,
    register,
  });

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
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setNameError("Informe o nome do investimento.");
      nameRef.current?.focus();
      return;
    }
    const trimmedBalance = balance.trim();
    const currentBalance =
      trimmedBalance.length > 0
        ? parseAmount(trimmedBalance)
        : isEditing && isHidden
          ? undefined
          : 0;
    const input = {
      name: trimmedName,
      type: optionalText(type),
      institution: optionalText(institution),
      currentBalance,
      notes: optionalText(notes),
    };
    await run(async () => {
      if (investment) await updateInvestment(db, investment.id, input);
      else await createInvestment(db, input);
      invalidate();
      showSuccess({
        message: investment ? "Investimento atualizado" : "Investimento criado",
      });
      onClose();
    }, "Não foi possível salvar o investimento. Tente novamente.");
  };

  const handleDelete = async (): Promise<void> => {
    await run(async () => {
      const deletedId = investment!.id;
      await deleteInvestment(db, deletedId);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.investments.all(),
        predicate: (query) =>
          query.queryKey[1] === undefined || query.queryKey[2] !== deletedId,
      });
      showSuccess({ message: "Investimento excluído" });
      onClose();
      onDeleted?.();
    }, "Não foi possível excluir o investimento. Tente novamente.");
  };

  return (
    <ScrollView
      testID="investment-form-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Nome *</Text>
        <TextInput
          ref={nameRef}
          value={name}
          onChangeText={(value) => {
            setName(value);
            setNameError(null);
          }}
          maxLength={120}
          placeholder="Ex.: Tesouro Selic 2029"
          placeholderTextColor={colors.placeholder}
          accessibilityLabel="Nome"
          aria-required
          aria-invalid={nameError ? true : undefined}
          testID="investment-name-input"
          style={[styles.input, nameError ? styles.invalidInput : undefined]}
        />
        {nameError ? (
          <Text
            accessibilityLiveRegion="polite"
            style={styles.fieldError}
            testID="investment-name-error"
          >
            {nameError}
          </Text>
        ) : null}
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Tipo (opcional)</Text>
        <TextInput
          value={type}
          onChangeText={setType}
          maxLength={60}
          placeholder="Ex.: Renda fixa, Ações"
          placeholderTextColor={colors.placeholder}
          accessibilityLabel="Tipo"
          testID="investment-type-input"
          style={styles.input}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Instituição (opcional)</Text>
        <TextInput
          value={institution}
          onChangeText={setInstitution}
          maxLength={80}
          placeholder="Ex.: banco ou corretora"
          placeholderTextColor={colors.placeholder}
          accessibilityLabel="Instituição"
          testID="investment-institution-input"
          style={styles.input}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Saldo atual (R$)</Text>
        <MoneyInput
          value={balance}
          onChangeValue={setBalance}
          placeholder={
            isEditing && isHidden ? "Deixe vazio para manter" : "0,00"
          }
          accessibilityLabel="Saldo atual (R$)"
          testID="investment-balance-input"
        />
        <Text style={styles.hint}>
          Valor atual do investimento. Os aportes não alteram este valor;
          atualize quando quiser.
        </Text>
      </View>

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
          testID="investment-notes-input"
          style={[styles.input, styles.multiline]}
        />
      </View>

      {operationError ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.operationError}
          testID="investment-form-error"
        >
          {operationError}
        </Text>
      ) : null}

      {confirmingDelete ? (
        <DeleteConfirmBox
          message={deleteQuestion(investment!)}
          confirmLabel="Excluir investimento"
          busyLabel="Excluindo investimento…"
          isBusy={isSubmitting}
          testID="investment-delete-confirm-box"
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
            testID="investment-submit-button"
            style={[styles.primaryButton, isSubmitting && styles.busy]}
          >
            <Text style={styles.primaryButtonText}>
              {isSubmitting
                ? isEditing
                  ? "Salvando investimento…"
                  : "Cadastrando investimento…"
                : isEditing
                  ? "Salvar investimento"
                  : "Cadastrar investimento"}
            </Text>
          </TouchableOpacity>
          {isEditing ? (
            <TouchableOpacity
              onPress={() => setConfirmingDelete(true)}
              disabled={isSubmitting}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityState={{ disabled: isSubmitting }}
              testID="investment-delete-button"
              style={[styles.dangerOutlineButton, isSubmitting && styles.busy]}
            >
              <Text style={styles.dangerOutlineText}>Excluir investimento</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}
