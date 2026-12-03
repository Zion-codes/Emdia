import { type JSX, useEffect, useState } from "react";
import {
  ScrollView,
  Switch,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  type AmountMode,
  type Category,
  computeCardFirstDueDate,
  createTransaction,
  getTransactionDeletionSummary,
  getTransactionById,
  type Invoice,
  isDatabaseError,
  isValidCardDay,
  type Owner,
  type RemainderDistribution,
  type TransactionListItem,
  type TransactionType,
  toLocalDateKey,
  updateTransaction,
} from "../../../database";
import { DateField } from "../../../shared/components/DateField";
import { Icon } from "../../../shared/components/Icon";
import { TransactionSelect } from "./TransactionSelect";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import {
  formatAmountInput,
  INVALID_AMOUNT_FORMAT_MESSAGE,
  parseAmount,
} from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import {
  extractErrorMessage,
  getInstallmentPreview,
  parseDateKeyToLocalDate,
} from "../utils/transactionHelpers";

type TransactionFormModalProps = {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
  editingItem: TransactionListItem | null;
  categories: Category[];
  owners: Owner[];
  invoices: Invoice[];
};

export function TransactionFormModal({
  visible,
  onClose,
  onSuccess,
  editingItem,
  categories,
  owners,
  invoices,
}: TransactionFormModalProps): JSX.Element {
  return (
    <ModalSheet
      visible={visible}
      onClose={onClose}
      title={editingItem ? "Editar lançamento" : undefined}
      testID="transaction-form-modal"
    >
      {visible ? (
        <TransactionFormContent
          onClose={onClose}
          onSuccess={onSuccess}
          editingItem={editingItem}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      ) : null}
    </ModalSheet>
  );
}

function TransactionFormContent({
  onClose,
  onSuccess,
  editingItem,
  categories,
  owners,
  invoices,
}: Omit<TransactionFormModalProps, "visible">): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const db = useDatabase();
  const formatMoney = useMoney();

  const defaultOwner = owners.find((item) => item.isSelf) ?? owners[0];

  const [type, setType] = useState<TransactionType>(
    editingItem ? editingItem.type : "EXPENSE"
  );
  const [name, setName] = useState(editingItem ? editingItem.name : "");
  const [amountInput, setAmountInput] = useState(
    editingItem ? formatAmountInput(editingItem.amount) : ""
  );
  // Em cartão com fechamento, o lançamento guarda a data da compra, que é a
  // data exibida no formulário (o vencimento da parcela é calculado).
  const [showsPurchaseDate] = useState(
    () =>
      editingItem !== null &&
      editingItem.purchaseDate !== null &&
      !editingItem.recurrence &&
      invoices.some(
        (item) =>
          item.id === editingItem.invoiceId && isValidCardDay(item.closingDay)
      )
  );
  const [dueDate, setDueDate] = useState<Date>(() =>
    editingItem
      ? parseDateKeyToLocalDate(
          showsPurchaseDate && editingItem.purchaseDate !== null
            ? editingItem.purchaseDate
            : editingItem.dueDate
        )
      : new Date()
  );
  const [installmentsInput, setInstallmentsInput] = useState(
    editingItem ? String(editingItem.installmentsCount) : "1"
  );
  const [amountMode, setAmountMode] = useState<AmountMode>("total");
  const [remainderDistribution, setRemainderDistribution] =
    useState<RemainderDistribution>("last");
  const [recurrence, setRecurrence] = useState(
    editingItem ? editingItem.recurrence : false
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    editingItem ? editingItem.categoryId : null
  );
  const [selectedOwnerId, setOwnerId] = useState(editingItem?.ownerId);
  const ownerId = selectedOwnerId ?? defaultOwner?.id ?? "";
  const [invoiceId, setInvoiceId] = useState<string | null>(
    editingItem ? editingItem.invoiceId : null
  );
  const [notes, setNotes] = useState(editingItem?.notes ?? "");
  const [baseline, setBaseline] = useState(() => ({
    amount: editingItem?.amount ?? 0,
    dueDateKey: editingItem?.dueDate ?? "",
  }));
  const purchaseDateKey = editingItem?.purchaseDate ?? null;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paidInstallmentCount, setPaidInstallmentCount] = useState(0);
  const [partiallyPaidInstallmentCount, setPartiallyPaidInstallmentCount] =
    useState(0);
  const [paidAmountTotal, setPaidAmountTotal] = useState(0);
  const [recurrenceScope, setRecurrenceScope] = useState<
    "this" | "this_and_future" | "all"
  >("this");

  const [step, setStep] = useState(1);
  const isEditing = editingItem !== null;
  const isPaidSingle =
    editingItem !== null &&
    !editingItem.recurrence &&
    editingItem.installmentsCount === 1 &&
    editingItem.status === "PAID";
  const isSplitEntry = editingItem !== null && editingItem.groupId !== null;
  const isProjectedEntry = editingItem?.isProjected === true;
  const valuesLocked = isPaidSingle || isSplitEntry || isProjectedEntry;
  const installmentsLocked = valuesLocked || editingItem?.recurrence === true;
  // Lançamentos antigos (sem data da compra) só usam o ciclo ao trocar de
  // cartão; nos demais casos a data é o vencimento.
  const isCardCycleInvoice = (id: string | null): boolean => {
    const invoice = invoices.find((item) => item.id === id);
    return (
      invoice !== undefined &&
      isValidCardDay(invoice.closingDay) &&
      !recurrence &&
      editingItem?.recurrence !== true &&
      (editingItem === null ||
        purchaseDateKey !== null ||
        id !== editingItem.invoiceId)
    );
  };
  const selectedInvoice = invoices.find((item) => item.id === invoiceId);
  const usesCardCycle = isCardCycleInvoice(invoiceId);
  const dateFieldLabel = usesCardCycle
    ? "Data da compra"
    : "Primeiro vencimento";
  const dateHelperText = ((): string | null => {
    if (selectedInvoice === undefined) return null;
    if (recurrence || editingItem?.recurrence === true) {
      return "Em lançamentos recorrentes, a data informada é o vencimento.";
    }
    if (!isValidCardDay(selectedInvoice.closingDay)) {
      return "Este cartão não tem dia de fechamento: a data informada é o vencimento da 1ª parcela.";
    }
    if (!usesCardCycle) {
      return "Lançamento criado antes do uso do fechamento: a data informada é o vencimento da 1ª parcela em aberto.";
    }
    const purchaseKey = toLocalDateKey(dueDate);
    let firstDueKey: string;
    try {
      firstDueKey = computeCardFirstDueDate({
        purchaseDate: purchaseKey,
        closingDay: selectedInvoice.closingDay,
        dueDay: selectedInvoice.dueDay,
      });
    } catch {
      // Datas no limite do calendário (ano 9999) não têm fatura calculável.
      return "Não foi possível calcular a fatura para esta data.";
    }
    const dueLabel =
      firstDueKey.slice(0, 4) === purchaseKey.slice(0, 4)
        ? `${firstDueKey.slice(8, 10)}/${firstDueKey.slice(5, 7)}`
        : `${firstDueKey.slice(8, 10)}/${firstDueKey.slice(5, 7)}/${firstDueKey.slice(0, 4)}`;
    return `1ª parcela na fatura que vence em ${dueLabel}`;
  })();

  useEffect(() => {
    if (!editingItem) return;
    let isActive = true;
    void Promise.all([
      getTransactionDeletionSummary(db, editingItem.transactionId),
      getTransactionById(db, editingItem.transactionId),
    ])
      .then(([summary, transaction]) => {
        if (isActive) {
          setPaidInstallmentCount(summary.paidInstallments);
          setPartiallyPaidInstallmentCount(summary.partiallyPaidInstallments);
          if (transaction && !editingItem.recurrence) {
            setAmountInput(formatAmountInput(transaction.amount));
            const firstOpenInstallment = transaction.installments.find(
              (installment) =>
                installment.status !== "PAID" && installment.paidAmount === 0
            );
            setBaseline((current) => ({
              amount: transaction.amount,
              dueDateKey: firstOpenInstallment?.dueDate ?? current.dueDateKey,
            }));
            if (firstOpenInstallment && !showsPurchaseDate) {
              setDueDate(parseDateKeyToLocalDate(firstOpenInstallment.dueDate));
            }
          }
          setPaidAmountTotal(
            transaction?.installments
              .filter((installment) => installment.status === "PAID")
              .reduce((total, installment) => total + installment.amount, 0) ??
              0
          );
        }
      })
      .catch(() => {
        if (!isActive) return;
        if (editingItem.status === "PAID") {
          setPaidInstallmentCount(1);
          setPaidAmountTotal(editingItem.paidAmount);
        } else if (editingItem.paidAmount > 0) {
          setPartiallyPaidInstallmentCount(1);
        }
      });
    return () => {
      isActive = false;
    };
  }, [db, editingItem, showsPurchaseDate]);

  const parsedInstallments = Number(installmentsInput.trim() || "0");
  const isInstallmentsMultiple =
    Number.isInteger(parsedInstallments) &&
    parsedInstallments > 1 &&
    parsedInstallments <= 360;

  const amountLabel = recurrence
    ? "Valor mensal"
    : isInstallmentsMultiple && amountMode === "per_installment"
      ? "Valor de cada parcela"
      : "Valor total";
  const parsedAmount = parseAmount(amountInput);
  const preview = getInstallmentPreview({
    amount: parsedAmount,
    installmentsCount: isInstallmentsMultiple ? parsedInstallments : 1,
    amountMode,
    remainderDistribution,
  });

  const handleInstallmentsChange = (value: string): void => {
    const digitsOnly = value.replace(/[^0-9]/g, "");
    setInstallmentsInput(digitsOnly);
    const nextCount = Number(digitsOnly || "0");
    if (nextCount > 1 && recurrence) {
      setRecurrence(false);
    }
  };

  const handleInvoiceChange = (id: string): void => {
    const nextUsesCardCycle = isCardCycleInvoice(id || null);
    if (purchaseDateKey !== null && nextUsesCardCycle !== usesCardCycle) {
      // Ao mudar entre "data da compra" e "vencimento", a data exibida volta
      // para a que corresponde ao novo modo.
      setDueDate(
        parseDateKeyToLocalDate(
          nextUsesCardCycle ? purchaseDateKey : baseline.dueDateKey
        )
      );
    }
    setInvoiceId(id || null);
  };

  const handleRecurrenceToggle = (nextValue: boolean): void => {
    setRecurrence(nextValue);
  };

  function validateAmount(): string | null {
    if (!Number.isFinite(parsedAmount)) {
      return INVALID_AMOUNT_FORMAT_MESSAGE;
    }

    const amountCents = Math.round((parsedAmount + Number.EPSILON) * 100);
    if (amountCents <= 0 || !Number.isSafeInteger(amountCents)) {
      return "Informe um valor válido maior que zero.";
    }

    if (
      !Number.isInteger(parsedInstallments) ||
      parsedInstallments < 1 ||
      parsedInstallments > 360
    ) {
      return "Informe entre 1 e 360 parcelas.";
    }
    return null;
  }

  function changeStep(next: number) {
    setErrorMessage(null);
    setDuplicateConflict(false);
    setStep(next);
  }

  function advance() {
    const error =
      step === 1
        ? !name.trim()
          ? "Informe o nome do lançamento."
          : null
        : validateAmount();
    if (error) {
      setErrorMessage(error);
      return;
    }
    changeStep(step + 1);
  }

  const submitForm = async (allowDuplicate: boolean): Promise<void> => {
    if (isProjectedEntry) {
      setErrorMessage(
        "Ocorrência futura ainda não gerada: edite uma ocorrência já gerada"
      );
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMessage("Informe o nome do lançamento.");
      return;
    }

    if (!ownerId) {
      setErrorMessage("Selecione um responsável.");
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const normalizedNotes = notes.trim() ? notes.trim() : null;

      if (editingItem) {
        const dueDateKey = toLocalDateKey(dueDate);
        const amountChanged =
          Math.round(parsedAmount * 100) !== Math.round(baseline.amount * 100);
        const baselineDateKey =
          usesCardCycle && purchaseDateKey !== null
            ? purchaseDateKey
            : baseline.dueDateKey;
        const dateChanged = dueDateKey !== baselineDateKey.slice(0, 10);
        const nameChanged = trimmedName !== editingItem.name;
        const typeChanged = type !== editingItem.type;
        const categoryChanged = categoryId !== editingItem.categoryId;
        const ownerChanged = ownerId !== editingItem.ownerId;
        const invoiceChanged = invoiceId !== editingItem.invoiceId;
        const notesChanged = normalizedNotes !== (editingItem.notes ?? null);
        const nextRecurrence =
          editingItem.installmentsCount > 1 ? false : recurrence;
        const recurrenceChanged = nextRecurrence !== editingItem.recurrence;
        const scopedFieldChanged =
          nameChanged ||
          categoryChanged ||
          ownerChanged ||
          amountChanged ||
          dateChanged;
        const countChanged =
          parsedInstallments !== editingItem.installmentsCount;
        await updateTransaction(db, editingItem.transactionId, {
          name: nameChanged ? trimmedName : undefined,
          type: typeChanged ? type : undefined,
          categoryId: categoryChanged ? categoryId : undefined,
          ownerId: ownerChanged ? ownerId : undefined,
          invoiceId: invoiceChanged ? invoiceId : undefined,
          recurrence:
            !editingItem.recurrence || recurrenceChanged
              ? nextRecurrence
              : undefined,
          notes: notesChanged ? normalizedNotes : undefined,
          amount: amountChanged ? parsedAmount : undefined,
          dueDate: dateChanged ? dueDateKey : undefined,
          installmentsCount: countChanged ? parsedInstallments : undefined,
          recurrenceScope:
            editingItem.recurrence && scopedFieldChanged
              ? recurrenceScope
              : undefined,
          occurrenceNumber: editingItem.recurrence
            ? editingItem.number
            : undefined,
        });
      } else {
        await createTransaction(db, {
          name: trimmedName,
          type,
          amount: parsedAmount,
          dueDate: toLocalDateKey(dueDate),
          ownerId,
          categoryId,
          invoiceId,
          installmentsCount: parsedInstallments,
          amountMode,
          remainderDistribution,
          recurrence: parsedInstallments > 1 ? false : recurrence,
          notes: normalizedNotes,
          allowDuplicate,
        });
      }

      onSuccess();
      onClose();
    } catch (error) {
      if (!isEditing && isDatabaseError(error) && error.code === "CONFLICT") {
        setDuplicateConflict(true);
        setErrorMessage(error.message);
      } else {
        setErrorMessage(
          extractErrorMessage(error, "Não foi possível salvar o lançamento.")
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      {!isEditing && (
        <>
          <View style={styles.wizardHeader}>
            <View style={styles.heading}>
              <Text style={styles.stepCounter}>Passo {step} de 3</Text>
              <Text accessibilityRole="header" style={styles.stepTitle}>
                {
                  ["Dados da transação", "Valor e prazo", "Classificação"][
                    step - 1
                  ]
                }
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Fechar"
              onPress={onClose}
              style={styles.close}
            >
              <Icon name="close" size={24} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={styles.progress}>
            {[1, 2, 3].map((index) => (
              <View
                key={index}
                style={[styles.bar, index <= step && styles.activeBar]}
              />
            ))}
          </View>
        </>
      )}
      <ScrollView
        key={step}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {(isEditing || step === 1) && (
          <>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Nome</Text>
              <TextInput
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  setDuplicateConflict(false);
                }}
                placeholder="Ex: Supermercado, Salário"
                placeholderTextColor={colors.placeholder}
                maxLength={120}
                accessibilityLabel="Nome"
                testID="tx-form-name-input"
                style={styles.input}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Tipo</Text>
              <View style={styles.row}>
                <TouchableOpacity
                  onPress={() => setType("EXPENSE")}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  accessibilityState={{ selected: type === "EXPENSE" }}
                  testID="tx-form-type-expense"
                  style={[
                    styles.segmentButton,
                    type === "EXPENSE" ? styles.segmentSelected : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      type === "EXPENSE" ? styles.segmentTextSelected : null,
                    ]}
                  >
                    Saída
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setType("INCOME")}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  accessibilityState={{ selected: type === "INCOME" }}
                  testID="tx-form-type-income"
                  style={[
                    styles.segmentButton,
                    type === "INCOME" ? styles.segmentSelected : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      type === "INCOME" ? styles.segmentTextSelected : null,
                    ]}
                  >
                    Entrada
                  </Text>
                </TouchableOpacity>
              </View>
              {isEditing ? (
                <Text
                  accessible
                  accessibilityRole="text"
                  style={styles.helperText}
                  testID="tx-form-type-edit-hint"
                >
                  Para alterar o tipo, estorne todos os pagamentos e salve a
                  desvinculação da fatura antes.
                </Text>
              ) : null}
            </View>

            {!isEditing && (
              <Text style={styles.helperText}>
                {type === "EXPENSE"
                  ? "Conta ou compra que você paga."
                  : "Dinheiro que entra, como salário."}
              </Text>
            )}
          </>
        )}
        {(!isEditing && step === 2) || isEditing ? (
          <>
            {!isEditing && (
              <View style={styles.switchRow}>
                <View style={styles.switchTextGroup}>
                  <Text style={styles.label}>Repete todo mês</Text>
                  <Text style={styles.helperText}>
                    {isInstallmentsMultiple
                      ? "Indisponível para lançamentos parcelados."
                      : "Gera automaticamente os próximos meses."}
                  </Text>
                </View>
                <Switch
                  value={recurrence}
                  onValueChange={handleRecurrenceToggle}
                  disabled={isInstallmentsMultiple}
                  trackColor={{ false: colors.border, true: colors.accent }}
                  thumbColor={colors.surface}
                  accessibilityLabel="Repete todo mês"
                  testID="tx-form-recurrence-switch"
                />
              </View>
            )}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Parcelas</Text>
              <TextInput
                value={installmentsInput}
                onChangeText={handleInstallmentsChange}
                editable={!installmentsLocked}
                accessibilityState={{ disabled: installmentsLocked }}
                placeholder="1"
                placeholderTextColor={colors.placeholder}
                keyboardType="number-pad"
                accessibilityLabel="Parcelas"
                testID="tx-form-installments-input"
                style={styles.input}
              />
              {isEditing && !installmentsLocked && paidInstallmentCount > 0 ? (
                <Text
                  style={styles.helperText}
                  testID="tx-form-min-installments"
                >
                  {`${paidInstallmentCount} parcela${paidInstallmentCount === 1 ? " já paga" : "s já pagas"}: mínimo ${paidInstallmentCount + 1}.`}
                </Text>
              ) : null}
              {isEditing && editingItem?.recurrence ? (
                <Text style={styles.helperText}>
                  Lançamentos recorrentes não têm parcelas: use o escopo abaixo.
                </Text>
              ) : null}
            </View>

            {isInstallmentsMultiple && !isEditing ? (
              <View
                style={styles.previewBox}
                testID="tx-form-installment-options"
              >
                <Text style={styles.label}>Modo do valor</Text>
                <View style={styles.row}>
                  <TouchableOpacity
                    onPress={() => setAmountMode("total")}
                    activeOpacity={opacity.pressed}
                    accessibilityRole="button"
                    accessibilityState={{ selected: amountMode === "total" }}
                    testID="tx-form-amount-mode-total"
                    style={[
                      styles.segmentButton,
                      amountMode === "total" ? styles.segmentSelected : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        amountMode === "total"
                          ? styles.segmentTextSelected
                          : null,
                      ]}
                    >
                      Valor total
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setAmountMode("per_installment")}
                    activeOpacity={opacity.pressed}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: amountMode === "per_installment",
                    }}
                    testID="tx-form-amount-mode-per"
                    style={[
                      styles.segmentButton,
                      amountMode === "per_installment"
                        ? styles.segmentSelected
                        : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        amountMode === "per_installment"
                          ? styles.segmentTextSelected
                          : null,
                      ]}
                    >
                      Por parcela
                    </Text>
                  </TouchableOpacity>
                </View>

                {amountMode === "total" ? (
                  <>
                    <Text style={styles.label}>Diferença de centavos</Text>
                    <View style={styles.row}>
                      <TouchableOpacity
                        onPress={() => setRemainderDistribution("last")}
                        activeOpacity={opacity.pressed}
                        accessibilityRole="button"
                        accessibilityState={{
                          selected: remainderDistribution === "last",
                        }}
                        testID="tx-form-remainder-last"
                        style={[
                          styles.segmentButton,
                          remainderDistribution === "last"
                            ? styles.segmentSelected
                            : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            remainderDistribution === "last"
                              ? styles.segmentTextSelected
                              : null,
                          ]}
                        >
                          Última parcela
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setRemainderDistribution("first")}
                        activeOpacity={opacity.pressed}
                        accessibilityRole="button"
                        accessibilityState={{
                          selected: remainderDistribution === "first",
                        }}
                        testID="tx-form-remainder-first"
                        style={[
                          styles.segmentButton,
                          remainderDistribution === "first"
                            ? styles.segmentSelected
                            : null,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            remainderDistribution === "first"
                              ? styles.segmentTextSelected
                              : null,
                          ]}
                        >
                          Primeira parcela
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : null}

                <Text
                  style={styles.previewText}
                  testID="tx-form-installment-preview"
                >
                  Prévia: {parsedInstallments}x de{" "}
                  {formatMoney(preview.firstAmount)} (Total:{" "}
                  {formatMoney(preview.totalAmount)})
                </Text>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{amountLabel}</Text>
              <MoneyInput
                value={amountInput}
                disabled={valuesLocked}
                onChangeValue={(value) => {
                  setAmountInput(value);
                  setDuplicateConflict(false);
                }}
                accessibilityLabel={amountLabel}
                testID="tx-form-amount-input"
              />
            </View>

            {invoices.length > 0 && (
              <View testID="tx-form-invoice-section">
                <TransactionSelect
                  label="Cartão (opcional)"
                  testID="tx-form-invoice"
                  value={invoiceId ?? ""}
                  options={[{ id: "", name: "Sem fatura" }, ...invoices]}
                  onChange={handleInvoiceChange}
                />
              </View>
            )}
            <DateField
              label={dateFieldLabel}
              value={dueDate}
              onChange={setDueDate}
              disabled={valuesLocked}
              testID="tx-form-due-date"
            />
            {dateHelperText !== null ? (
              <Text
                style={styles.helperText}
                accessibilityLiveRegion="polite"
                testID="tx-form-due-date-helper"
              >
                {dateHelperText}
              </Text>
            ) : null}
            {isSplitEntry ? (
              <Text style={styles.helperText}>
                Valor, data e parcelas não podem ser alterados em lançamentos
                divididos entre responsáveis.
              </Text>
            ) : null}
            {isPaidSingle ? (
              <Text style={styles.helperText}>
                Estorne o pagamento para alterar valor ou data.
              </Text>
            ) : null}
            {isProjectedEntry && !errorMessage ? (
              <Text style={styles.helperText} testID="tx-form-projected-notice">
                Ocorrência futura ainda não gerada: edite uma ocorrência já
                gerada
              </Text>
            ) : null}
            {isEditing && editingItem?.recurrence && !valuesLocked ? (
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Aplicar alteração a</Text>
                {(
                  [
                    ["this", "Só esta"],
                    ["this_and_future", "Esta e as próximas"],
                    ["all", "Todas"],
                  ] as const
                ).map(([scope, label]) => (
                  <TouchableOpacity
                    key={scope}
                    onPress={() => setRecurrenceScope(scope)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: recurrenceScope === scope }}
                    testID={`tx-form-scope-${scope}`}
                    style={[
                      styles.segmentButton,
                      recurrenceScope === scope ? styles.segmentSelected : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        recurrenceScope === scope
                          ? styles.segmentTextSelected
                          : null,
                      ]}
                    >
                      {label}
                    </Text>
                  </TouchableOpacity>
                ))}
                {paidInstallmentCount > 0 ||
                partiallyPaidInstallmentCount > 0 ? (
                  <Text
                    style={styles.helperText}
                    testID="tx-form-paid-occurrences-hint"
                  >
                    Ocorrências pagas ou parcialmente pagas serão mantidas.
                  </Text>
                ) : null}
              </View>
            ) : null}
            {isEditing &&
            !valuesLocked &&
            parsedAmount > 0 &&
            parsedInstallments > 0 ? (
              <Text style={styles.helperText} testID="tx-form-edit-summary">
                {editingItem?.recurrence
                  ? `${paidInstallmentCount} ocorrência${paidInstallmentCount === 1 ? " paga" : "s pagas"} mantida${paidInstallmentCount === 1 ? "" : "s"}; ${formatMoney(parsedAmount)} por ocorrência.`
                  : `${paidInstallmentCount} parcela${paidInstallmentCount === 1 ? " paga" : "s pagas"} mantida${paidInstallmentCount === 1 ? "" : "s"}; restante ${formatMoney(Math.max(0, parsedAmount - paidAmountTotal))} em ${Math.max(0, parsedInstallments - paidInstallmentCount)} parcelas.`}
              </Text>
            ) : null}
          </>
        ) : null}

        {(isEditing || step === 3) && (
          <>
            <TransactionSelect
              label="Responsável"
              testID="tx-form-owner"
              value={ownerId}
              options={owners.map((owner) => ({
                ...owner,
                name: owner.isSelf ? "Você" : owner.name,
              }))}
              onChange={(id) => {
                setOwnerId(id);
                setDuplicateConflict(false);
              }}
            />
            <TransactionSelect
              label="Categoria"
              testID="tx-form-category"
              value={categoryId ?? ""}
              options={[{ id: "", name: "Sem categoria" }, ...categories]}
              onChange={(id) => setCategoryId(id || null)}
            />
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Observações (opcional)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Detalhes adicionais"
                placeholderTextColor={colors.placeholder}
                maxLength={500}
                accessibilityLabel="Observações (opcional)"
                testID="tx-form-notes-input"
                style={styles.input}
              />
            </View>
          </>
        )}
        {errorMessage ? (
          <View style={styles.errorBox} testID="tx-form-error">
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.errorText}
            >
              {errorMessage}
            </Text>
            {duplicateConflict ? (
              <TouchableOpacity
                onPress={() => {
                  void submitForm(true);
                }}
                disabled={isSubmitting}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                testID="tx-form-confirm-duplicate-button"
                style={styles.duplicateButton}
              >
                <Text style={styles.duplicateButtonText}>
                  Salvar mesmo assim
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {(isEditing || step > 1) && (
          <TouchableOpacity
            onPress={isEditing ? onClose : () => changeStep(step - 1)}
            disabled={isSubmitting}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            testID="tx-form-cancel-button"
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>
              {isEditing ? "Cancelar" : "Voltar"}
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={() => {
            if (!isEditing && step < 3) advance();
            else void submitForm(false);
          }}
          disabled={isSubmitting}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID={
            !isEditing && step < 3
              ? "tx-form-next-button"
              : "tx-form-save-button"
          }
          style={styles.primaryButton}
        >
          <Text style={styles.primaryButtonText}>
            {!isEditing && step < 3 ? "Continuar" : "Salvar"}
          </Text>
        </TouchableOpacity>
      </View>
    </>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  wizardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  heading: { flex: 1 },
  stepCounter: { ...typography.meta, fontWeight: "600", color: colors.accent },
  stepTitle: { ...typography.title, color: colors.text, marginTop: 2 },
  close: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  progress: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border },
  activeBar: { backgroundColor: colors.accent },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    gap: spacing.s16,
    paddingBottom: spacing.s6,
  },
  fieldGroup: {
    gap: spacing.s6,
  },
  label: {
    ...typography.label,
    color: colors.text,
  },
  helperText: {
    ...typography.meta,
    color: colors.textMuted,
  },
  input: {
    minHeight: controlHeight.input,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s12,
    color: colors.text,
    ...typography.body,
  },
  row: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  segmentButton: {
    flex: 1,
    minHeight: controlHeight.target,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s10,
  },
  segmentSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  segmentText: {
    ...typography.label,
    color: colors.textMuted,
  },
  segmentTextSelected: {
    color: colors.accent,
  },
  previewBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    gap: spacing.s10,
  },
  previewText: {
    ...typography.meta,
    color: colors.text,
    fontWeight: "600",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  switchTextGroup: {
    flex: 1,
    gap: spacing.s4,
  },
  errorBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerMuted,
    gap: spacing.s10,
  },
  errorText: {
    ...typography.meta,
    color: colors.danger,
    fontWeight: "600",
  },
  duplicateButton: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.s12,
    paddingVertical: spacing.s6,
    borderRadius: radii.controlSm,
    backgroundColor: colors.danger,
  },
  duplicateButtonText: {
    ...typography.meta,
    color: colors.textOnPrimary,
    fontWeight: "700",
  },
  footer: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  secondaryButton: {
    paddingHorizontal: 24,
    minHeight: controlHeight.button,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    ...typography.label,
    color: colors.text,
  },
  primaryButton: {
    flex: 1,
    minHeight: controlHeight.button,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
}));
