import {
  type ElementRef,
  type JSX,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { getSwitchTrackColors } from "../../../theme/colors";
import {
  AccessibilityInfo,
  Alert,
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
  createSplitTransaction,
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
import { describedBy, invalid } from "../../../shared/a11y";
import { useColors, useThemedStyles } from "../../../shared/theme";
import { formatAmountInput, parseAmount } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { useSnackbar } from "../../../state/snackbar";
import { opacity } from "../../../theme/tokens";
import {
  extractErrorMessage,
  getInstallmentPreview,
  parseDateKeyToLocalDate,
} from "../utils/transactionHelpers";
import {
  firstTransactionFormError,
  type FieldErrors,
  validateTransactionForm,
} from "../utils/transactionFormValidation";
import {
  buildSplitParts,
  computeEqualShares,
  defaultSplitOwnerIds,
  firstSplitFocusKey,
  orderSplitOwners,
  parseInputCents,
  partInstallmentsText,
  remainderMessage,
  remainderName,
  SPLIT_OWNERS_FOCUS_KEY,
  type SplitErrors,
  type SplitMode,
  splitPartFocusKey,
  validateSplit,
} from "../utils/splitPurchase";
import { SplitPurchaseStep } from "./SplitPurchaseStep";
import { transactionFormStyles } from "./transactionFormStyles";

type TransactionFormModalProps = {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
  editingItem: TransactionListItem | null;
  categories: Category[];
  owners: Owner[];
  invoices: Invoice[];
};

type TransactionDraftSnapshot = {
  type: TransactionType;
  name: string;
  amountInput: string;
  dueDateKey: string;
  installmentsInput: string;
  recurrence: boolean;
  categoryId: string | null;
  ownerId: string;
  invoiceId: string | null;
  notes: string;
  amountMode: AmountMode;
  remainderDistribution: RemainderDistribution;
  recurrenceScope: "this" | "this_and_future" | "all";
  split: {
    ownerIds: string[];
    mode: SplitMode;
    amounts: (string | null)[];
  } | null;
};

type FocusTarget = { focus: () => void };

export function TransactionFormModal({
  visible,
  onClose,
  onSuccess,
  editingItem,
  categories,
  owners,
  invoices,
}: TransactionFormModalProps): JSX.Element {
  const requestCloseRef = useRef(onClose);
  const pendingSuccess = useRef<string | null>(null);
  const { showSuccess } = useSnackbar();
  return (
    <ModalSheet
      visible={visible}
      onClose={onClose}
      requestClose={() => requestCloseRef.current()}
      onDismiss={() => {
        if (pendingSuccess.current) {
          showSuccess({ message: pendingSuccess.current });
          pendingSuccess.current = null;
        }
      }}
      title={editingItem ? "Editar lançamento" : undefined}
      testID="transaction-form-modal"
    >
      {visible ? (
        <TransactionFormContent
          onClose={onClose}
          onSuccess={onSuccess}
          onCommitted={(message) => {
            pendingSuccess.current = message;
          }}
          editingItem={editingItem}
          categories={categories}
          owners={owners}
          invoices={invoices}
          registerRequestClose={(handler) => {
            requestCloseRef.current = handler;
          }}
        />
      ) : null}
    </ModalSheet>
  );
}

function TransactionFormContent({
  onClose,
  onSuccess,
  onCommitted,
  editingItem,
  categories,
  owners,
  invoices,
  registerRequestClose,
}: Omit<TransactionFormModalProps, "visible"> & {
  registerRequestClose: (handler: () => void) => void;
  onCommitted: (message: string) => void;
}): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(transactionFormStyles);
  const db = useDatabase();
  const formatMoney = useMoney();
  const { isHidden } = usePrivacy();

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
  // Contagem real de parcelas ativas: excluir parcelas abertas não atualiza o
  // total gravado na compra, então ela é recarregada ao abrir a edição.
  const [installmentsBaseline, setInstallmentsBaseline] = useState(
    editingItem?.installmentsCount ?? 1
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
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitOwnerIds, setSplitOwnerIds] = useState<string[] | null>(null);
  const [splitMode, setSplitMode] = useState<SplitMode>("equal");
  const [splitAmounts, setSplitAmounts] = useState<Record<string, string>>({});
  const [splitErrors, setSplitErrors] = useState<SplitErrors>({ parts: {} });
  const [splitOffSnapshot, setSplitOffSnapshot] = useState<string | null>(null);

  const [initialSnapshot, setInitialSnapshot] =
    useState<TransactionDraftSnapshot>(() => ({
      type,
      name,
      amountInput,
      dueDateKey: toLocalDateKey(dueDate),
      installmentsInput,
      recurrence,
      categoryId,
      ownerId,
      invoiceId,
      notes,
      amountMode,
      remainderDistribution,
      recurrenceScope,
      split: null,
    }));
  const touchedFields = useRef(new Set<string>());
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const discardDialogOpenRef = useRef(false);
  const submitInProgress = useRef(false);
  const scrollRef = useRef<ScrollView>(null);
  const nameRef = useRef<TextInput>(null);
  const installmentsRef = useRef<TextInput>(null);
  const amountRef = useRef<TextInput>(null);
  const ownerRef = useRef<ElementRef<typeof TouchableOpacity>>(null);
  const splitFocusRefs = useRef<Record<string, FocusTarget | null>>({});
  const fieldPositions = useRef<Partial<Record<string, number>>>({});
  const pendingFocus = useRef<string | null>(null);
  const focusFrame = useRef<number | null>(null);

  const [step, setStep] = useState(1);
  const isEditing = editingItem !== null;
  const isPaidSingle =
    editingItem !== null &&
    !editingItem.recurrence &&
    installmentsBaseline === 1 &&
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

  const splitOwners = orderSplitOwners(owners);
  const splitAvailable = !recurrence && owners.length >= 2;
  const splitSelectedIds =
    splitOwnerIds ?? defaultSplitOwnerIds(splitOwners, ownerId);
  const splitSelected = splitOwners.filter((owner) =>
    splitSelectedIds.includes(owner.id)
  );
  const totalSteps = splitEnabled ? 4 : 3;
  const isLastStep = isEditing || step >= totalSteps;

  const currentSnapshot: TransactionDraftSnapshot = {
    type,
    name,
    amountInput,
    dueDateKey: toLocalDateKey(dueDate),
    installmentsInput,
    recurrence,
    categoryId,
    ownerId,
    invoiceId,
    notes,
    amountMode,
    remainderDistribution,
    recurrenceScope,
    split: splitEnabled
      ? {
          ownerIds: splitSelected.map((owner) => owner.id),
          mode: splitMode,
          amounts: splitSelected.map((owner) => splitAmounts[owner.id] ?? null),
        }
      : null,
  };
  const currentSnapshotKey = JSON.stringify(currentSnapshot);
  const isDirty = currentSnapshotKey !== JSON.stringify(initialSnapshot);
  const showsSplitOffNotice = splitOffSnapshot === currentSnapshotKey;
  if (splitOffSnapshot !== null && !showsSplitOffNotice) {
    setSplitOffSnapshot(null);
  }

  useEffect(() => {
    if (
      selectedOwnerId === undefined &&
      !touchedFields.current.has("ownerId")
    ) {
      setInitialSnapshot((current) => ({
        ...current,
        ownerId,
      }));
    }
  }, [ownerId, selectedOwnerId]);

  const focusField = (field: string): void => {
    pendingFocus.current = field;
    const targetStep =
      field === "name"
        ? 1
        : field === "owner"
          ? 3
          : field.startsWith("split-")
            ? 4
            : 2;
    if (!isEditing) setStep(targetStep);
    else setStep(1);
  };

  useEffect(() => {
    const field = pendingFocus.current;
    if (!field) return;
    const input =
      field === "name"
        ? nameRef.current
        : field === "installments"
          ? installmentsRef.current
          : field === "amount"
            ? amountRef.current
            : field === "owner"
              ? ownerRef.current
              : (splitFocusRefs.current[field] ?? null);
    if (!input) {
      pendingFocus.current = null;
      return;
    }
    focusFrame.current = requestAnimationFrame(() => {
      if (pendingFocus.current !== field) return;
      scrollRef.current?.scrollTo({
        y: Math.max(0, (fieldPositions.current[field] ?? 0) - 16),
        animated: true,
      });
      input.focus();
      pendingFocus.current = null;
      focusFrame.current = null;
    });
    return () => {
      if (focusFrame.current !== null) {
        cancelAnimationFrame(focusFrame.current);
        focusFrame.current = null;
      }
    };
  }, [fieldErrors, splitErrors, step]);

  const requestClose = useCallback((): void => {
    if (submitInProgress.current || discardDialogOpenRef.current) return;
    pendingFocus.current = null;
    if (focusFrame.current !== null) {
      cancelAnimationFrame(focusFrame.current);
      focusFrame.current = null;
    }
    if (!isDirty) {
      onClose();
      return;
    }
    discardDialogOpenRef.current = true;
    Alert.alert(
      "Descartar alterações?",
      "As alterações não salvas serão perdidas.",
      [
        {
          text: "Continuar editando",
          style: "cancel",
          onPress: () => {
            discardDialogOpenRef.current = false;
          },
        },
        {
          text: "Descartar",
          style: "destructive",
          onPress: () => {
            discardDialogOpenRef.current = false;
            onClose();
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          discardDialogOpenRef.current = false;
        },
      }
    );
  }, [isDirty, onClose]);
  useEffect(() => {
    registerRequestClose(requestClose);
  }, [registerRequestClose, requestClose]);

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
            const activeCount = String(transaction.installmentsCount);
            setInstallmentsBaseline(transaction.installmentsCount);
            if (!touchedFields.current.has("installments")) {
              setInstallmentsInput(activeCount);
              setInitialSnapshot((current) => ({
                ...current,
                installmentsInput: activeCount,
              }));
            }
            const hydratedAmount = formatAmountInput(transaction.amount);
            if (!touchedFields.current.has("amount")) {
              setAmountInput(hydratedAmount);
              setInitialSnapshot((current) => ({
                ...current,
                amountInput: hydratedAmount,
              }));
            }
            const firstOpenInstallment = transaction.installments.find(
              (installment) =>
                installment.status !== "PAID" && installment.paidAmount === 0
            );
            setBaseline((current) => ({
              amount: touchedFields.current.has("amount")
                ? current.amount
                : transaction.amount,
              dueDateKey:
                firstOpenInstallment && !touchedFields.current.has("dueDate")
                  ? firstOpenInstallment.dueDate
                  : current.dueDateKey,
            }));
            if (
              firstOpenInstallment &&
              !showsPurchaseDate &&
              !touchedFields.current.has("dueDate")
            ) {
              setDueDate(parseDateKeyToLocalDate(firstOpenInstallment.dueDate));
              setInitialSnapshot((current) => ({
                ...current,
                dueDateKey: firstOpenInstallment.dueDate.slice(0, 10),
              }));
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
    touchedFields.current.add("installments");
    const nextErrors = validateTransactionForm({
      name,
      amount: amountInput,
      installments: digitsOnly,
      owner: ownerId,
      validateName: false,
      validateAmount: false,
      validateOwner: false,
    });
    setFieldErrors((current) => ({
      ...current,
      ...(nextErrors.installments
        ? { installments: nextErrors.installments }
        : { installments: undefined }),
    }));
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
      touchedFields.current.add("dueDate");
    }
    setInvoiceId(id || null);
    touchedFields.current.add("invoiceId");
  };

  const handleRecurrenceToggle = (nextValue: boolean): void => {
    setRecurrence(nextValue);
    if (nextValue) setSplitEnabled(false);
    setSplitOffSnapshot(
      nextValue && splitEnabled
        ? JSON.stringify({ ...currentSnapshot, recurrence: true, split: null })
        : null
    );
  };

  const splitInstallments = isInstallmentsMultiple ? parsedInstallments : 1;
  const splitTotalCents = Math.round(preview.totalAmount * 100);
  const splitsPerInstallment =
    isInstallmentsMultiple && amountMode === "per_installment";
  const splitRemainderDistribution: RemainderDistribution = splitsPerInstallment
    ? "last"
    : remainderDistribution;
  const splitBaseCents = splitsPerInstallment
    ? Math.round(preview.firstAmount * 100)
    : splitTotalCents;
  const baseShares = computeEqualShares(splitBaseCents, splitSelected.length);
  const perInstallmentShares = splitsPerInstallment ? baseShares : null;
  const equalShares = baseShares.map((cents) =>
    splitsPerInstallment ? cents * splitInstallments : cents
  );
  const remainderNames = splitSelected
    .slice(0, splitBaseCents % splitSelected.length)
    .map(remainderName);
  const splitValues = splitSelected.map(
    (owner, index) =>
      splitAmounts[owner.id] ?? formatAmountInput(equalShares[index] / 100)
  );
  const splitCents =
    splitMode === "equal" ? equalShares : splitValues.map(parseInputCents);
  const splitParts = splitSelected.map((owner, index) => ({
    owner,
    cents: splitCents[index],
    value: splitValues[index],
    meta: partInstallmentsText(
      splitCents[index],
      splitInstallments,
      splitRemainderDistribution,
      formatMoney
    ),
    error: splitErrors.parts[owner.id],
  }));

  const handleSplitOwnerToggle = (id: string): void => {
    const currentIds = splitSelected.map((owner) => owner.id);
    setSplitOwnerIds(
      currentIds.includes(id)
        ? currentIds.filter((item) => item !== id)
        : [...currentIds, id]
    );
    setSplitErrors((current) => ({ ...current, owners: undefined }));
    setDuplicateConflict(false);
  };

  const handleSplitModeChange = (mode: SplitMode): void => {
    setSplitMode(mode);
    setSplitErrors((current) => ({ ...current, parts: {}, sum: undefined }));
    setDuplicateConflict(false);
  };

  const handleSplitPartChange = (id: string, value: string): void => {
    setSplitAmounts((current) => ({ ...current, [id]: value }));
    setSplitErrors((current) => ({
      ...current,
      parts: Object.fromEntries(
        Object.entries(current.parts).filter(([key]) => key !== id)
      ),
      sum: undefined,
    }));
    setDuplicateConflict(false);
  };

  function changeStep(next: number) {
    setErrorMessage(null);
    setDuplicateConflict(false);
    setStep(next);
  }

  function advance() {
    const errors = validateTransactionForm({
      name,
      amount: amountInput,
      installments: installmentsInput,
      owner: ownerId,
      amountLocked: valuesLocked,
      installmentsLocked,
      validateName: step === 1,
      validateAmount: step === 2,
      validateInstallments: step === 2,
      validateOwner: false,
    });
    setFieldErrors((current) => ({ ...current, ...errors }));
    const firstError = firstTransactionFormError(errors);
    if (firstError) {
      focusField(firstError);
      return;
    }
    setErrorMessage(null);
    changeStep(step + 1);
  }

  const submitForm = async (allowDuplicate: boolean): Promise<void> => {
    if (submitInProgress.current) return;
    submitInProgress.current = true;
    try {
      await saveForm(allowDuplicate);
    } finally {
      submitInProgress.current = false;
    }
  };

  const saveForm = async (allowDuplicate: boolean): Promise<void> => {
    const validationErrors = validateTransactionForm({
      name,
      amount: amountInput,
      installments: installmentsInput,
      owner: ownerId,
      amountLocked: valuesLocked,
      installmentsLocked,
      validateOwner: !splitEnabled,
    });
    setFieldErrors(validationErrors);
    const firstError = firstTransactionFormError(validationErrors);
    if (firstError) {
      focusField(firstError);
      setErrorMessage(null);
      return;
    }

    if (splitEnabled) {
      const nextSplitErrors = validateSplit({
        owners: splitSelected,
        cents: splitCents,
        mode: splitMode,
        installmentsCount: splitInstallments,
        totalCents: splitTotalCents,
      });
      setSplitErrors(nextSplitErrors);
      const splitFocusKey = firstSplitFocusKey(nextSplitErrors, splitSelected);
      if (splitFocusKey) {
        focusField(splitFocusKey);
        setErrorMessage(null);
        return;
      }
    }

    if (isProjectedEntry) {
      setErrorMessage(
        "Ocorrência futura ainda não gerada: edite uma ocorrência já gerada"
      );
      return;
    }

    const trimmedName = name.trim();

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
        const nextRecurrence = installmentsBaseline > 1 ? false : recurrence;
        const recurrenceChanged = nextRecurrence !== editingItem.recurrence;
        const scopedFieldChanged =
          nameChanged ||
          categoryChanged ||
          ownerChanged ||
          amountChanged ||
          dateChanged;
        const countChanged = parsedInstallments !== installmentsBaseline;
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
      } else if (splitEnabled) {
        await createSplitTransaction(db, {
          name: trimmedName,
          type,
          totalAmount: splitTotalCents / 100,
          dueDate: toLocalDateKey(dueDate),
          categoryId,
          invoiceId,
          notes: normalizedNotes,
          allowDuplicate,
          parts: buildSplitParts({
            owners: splitSelected,
            cents: splitCents,
            installmentsCount: splitInstallments,
            remainderDistribution: splitRemainderDistribution,
            perInstallmentCents:
              splitMode === "equal" ? perInstallmentShares : null,
          }),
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

      onCommitted(
        isEditing
          ? "Lançamento atualizado"
          : splitEnabled
            ? "Lançamento criado e dividido"
            : "Lançamento criado"
      );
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
              <Text style={styles.stepCounter}>
                Passo {step} de {totalSteps}
              </Text>
              <Text accessibilityRole="header" style={styles.stepTitle}>
                {
                  [
                    "Dados da transação",
                    "Valor e prazo",
                    "Classificação",
                    "Divisão",
                  ][step - 1]
                }
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Fechar"
              testID="tx-form-close"
              onPress={requestClose}
              style={styles.close}
            >
              <Icon name="close" size={24} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={styles.progress}>
            {Array.from({ length: totalSteps }, (_, index) => index + 1).map(
              (index) => (
                <View
                  key={index}
                  style={[styles.bar, index <= step && styles.activeBar]}
                />
              )
            )}
          </View>
        </>
      )}
      <ScrollView
        ref={scrollRef}
        key={step}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {(isEditing || step === 1) && (
          <>
            <View
              style={styles.fieldGroup}
              onLayout={(event) => {
                fieldPositions.current.name = event.nativeEvent.layout.y;
              }}
            >
              <Text style={styles.label}>Nome</Text>
              <TextInput
                ref={nameRef}
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  touchedFields.current.add("name");
                  setDuplicateConflict(false);
                  const errors = validateTransactionForm({
                    name: value,
                    amount: amountInput,
                    installments: installmentsInput,
                    owner: ownerId,
                    validateAmount: false,
                    validateInstallments: false,
                    validateOwner: false,
                  });
                  setFieldErrors((current) => ({
                    ...current,
                    ...(errors.name
                      ? { name: errors.name }
                      : { name: undefined }),
                  }));
                }}
                placeholder="Ex: Supermercado, Salário"
                placeholderTextColor={colors.placeholder}
                maxLength={120}
                accessibilityLabel="Nome"
                accessibilityHint={fieldErrors.name}
                {...invalid(Boolean(fieldErrors.name))}
                {...describedBy(
                  fieldErrors.name ? "tx-form-name-error" : undefined
                )}
                testID="tx-form-name-input"
                style={[
                  styles.input,
                  fieldErrors.name ? styles.invalidInput : undefined,
                ]}
              />
              {fieldErrors.name ? (
                <Text
                  nativeID="tx-form-name-error"
                  accessibilityLiveRegion="polite"
                  style={styles.fieldErrorText}
                  testID="tx-form-name-error"
                >
                  {fieldErrors.name}
                </Text>
              ) : null}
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
                  trackColor={getSwitchTrackColors(colors)}
                  thumbColor={colors.surface}
                  accessibilityLabel="Repete todo mês"
                  testID="tx-form-recurrence-switch"
                />
              </View>
            )}
            {showsSplitOffNotice ? (
              <Text
                accessibilityLiveRegion="polite"
                style={styles.helperText}
                testID="tx-form-split-off-notice"
              >
                A divisão foi desligada porque lançamentos recorrentes não podem
                ser divididos.
              </Text>
            ) : null}
            <View
              style={styles.fieldGroup}
              onLayout={(event) => {
                fieldPositions.current.installments =
                  event.nativeEvent.layout.y;
              }}
            >
              <Text style={styles.label}>Parcelas</Text>
              <TextInput
                ref={installmentsRef}
                value={installmentsInput}
                onChangeText={handleInstallmentsChange}
                editable={!installmentsLocked}
                accessibilityState={{ disabled: installmentsLocked }}
                placeholder="1"
                placeholderTextColor={colors.placeholder}
                keyboardType="number-pad"
                accessibilityLabel="Parcelas"
                accessibilityHint={fieldErrors.installments}
                {...invalid(Boolean(fieldErrors.installments))}
                {...describedBy(
                  fieldErrors.installments
                    ? "tx-form-installments-error"
                    : undefined
                )}
                testID="tx-form-installments-input"
                style={[
                  styles.input,
                  fieldErrors.installments ? styles.invalidInput : undefined,
                ]}
              />
              {fieldErrors.installments ? (
                <Text
                  nativeID="tx-form-installments-error"
                  accessibilityLiveRegion="polite"
                  style={styles.fieldErrorText}
                  testID="tx-form-installments-error"
                >
                  {fieldErrors.installments}
                </Text>
              ) : null}
              {isEditing && !installmentsLocked && paidInstallmentCount > 0 ? (
                <Text
                  style={styles.helperText}
                  testID="tx-form-min-installments"
                >
                  {paidInstallmentCount >= installmentsBaseline
                    ? `Todas as parcelas restantes já foram pagas: para alterar o valor, use no mínimo ${paidInstallmentCount + 1} parcelas.`
                    : `${paidInstallmentCount} parcela${paidInstallmentCount === 1 ? " já paga" : "s já pagas"}: mínimo ${paidInstallmentCount + 1}.`}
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

            <View
              style={styles.fieldGroup}
              onLayout={(event) => {
                fieldPositions.current.amount = event.nativeEvent.layout.y;
              }}
            >
              <Text style={styles.label}>{amountLabel}</Text>
              <MoneyInput
                value={amountInput}
                ref={amountRef}
                disabled={valuesLocked}
                onChangeValue={(value) => {
                  setAmountInput(value);
                  touchedFields.current.add("amount");
                  setDuplicateConflict(false);
                  const errors = validateTransactionForm({
                    name,
                    amount: value,
                    installments: installmentsInput,
                    owner: ownerId,
                    validateName: false,
                    validateInstallments: false,
                    validateOwner: false,
                  });
                  setFieldErrors((current) => ({
                    ...current,
                    ...(errors.amount
                      ? { amount: errors.amount }
                      : { amount: undefined }),
                  }));
                }}
                accessibilityLabel={amountLabel}
                errorMessage={fieldErrors.amount}
                errorID="tx-form-amount-error"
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
              onChange={(date) => {
                setDueDate(date);
                touchedFields.current.add("dueDate");
              }}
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
                    accessibilityState={{
                      selected: recurrenceScope === scope,
                    }}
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
            {splitEnabled ? null : (
              <View
                onLayout={(event) => {
                  fieldPositions.current.owner = event.nativeEvent.layout.y;
                }}
              >
                <TransactionSelect
                  label="Responsável"
                  testID="tx-form-owner"
                  value={ownerId}
                  ref={ownerRef}
                  errorMessage={fieldErrors.owner}
                  options={owners.map((owner) => ({
                    ...owner,
                    name: owner.isSelf ? "Você" : owner.name,
                  }))}
                  onChange={(id) => {
                    setOwnerId(id);
                    touchedFields.current.add("ownerId");
                    setDuplicateConflict(false);
                    const errors = validateTransactionForm({
                      name,
                      amount: amountInput,
                      installments: installmentsInput,
                      owner: id,
                      validateName: false,
                      validateAmount: false,
                      validateInstallments: false,
                    });
                    setFieldErrors((current) => ({
                      ...current,
                      ...(errors.owner
                        ? { owner: errors.owner }
                        : { owner: undefined }),
                    }));
                  }}
                />
              </View>
            )}
            {isEditing ? null : (
              <View style={styles.switchRow}>
                <View style={styles.switchTextGroup}>
                  <Text style={styles.label}>
                    Dividir com outros responsáveis
                  </Text>
                  <Text style={styles.helperText} testID="tx-form-split-helper">
                    {recurrence
                      ? "Indisponível para lançamentos recorrentes."
                      : owners.length < 2
                        ? "Cadastre outro responsável em Pessoas para dividir."
                        : "Cada pessoa fica com uma parte do valor."}
                  </Text>
                </View>
                <Switch
                  value={splitEnabled}
                  onValueChange={setSplitEnabled}
                  disabled={!splitAvailable}
                  trackColor={getSwitchTrackColors(colors)}
                  thumbColor={colors.surface}
                  accessibilityLabel="Dividir com outros responsáveis"
                  testID="tx-form-split-switch"
                />
              </View>
            )}
            <TransactionSelect
              label="Categoria"
              testID="tx-form-category"
              value={categoryId ?? ""}
              options={[{ id: "", name: "Sem categoria" }, ...categories]}
              fallbackLabel={
                editingItem?.categoryName &&
                categoryId === editingItem.categoryId
                  ? editingItem.categoryName
                  : undefined
              }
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
        {!isEditing && step === 4 ? (
          <SplitPurchaseStep
            summary={`Total: ${formatMoney(preview.totalAmount)} · ${splitInstallments}x de ${formatMoney(preview.firstAmount)}`}
            owners={splitOwners}
            selectedIds={splitSelected.map((owner) => owner.id)}
            onToggleOwner={handleSplitOwnerToggle}
            ownersError={splitErrors.owners}
            mode={splitMode}
            onModeChange={handleSplitModeChange}
            parts={splitParts}
            onPartChange={handleSplitPartChange}
            remainderText={
              remainderNames.length > 0
                ? remainderMessage(remainderNames, splitsPerInstallment)
                : null
            }
            totalCents={splitTotalCents}
            sumError={splitErrors.sum}
            isHidden={isHidden}
            formatMoney={formatMoney}
            firstOwnerRef={(node) => {
              splitFocusRefs.current[SPLIT_OWNERS_FOCUS_KEY] = node;
            }}
            registerPartRef={(ownerId, node) => {
              splitFocusRefs.current[splitPartFocusKey(ownerId)] = node;
            }}
            registerAlertRef={(key, node) => {
              splitFocusRefs.current[key] = node
                ? {
                    focus: () =>
                      AccessibilityInfo.sendAccessibilityEvent(node, "focus"),
                  }
                : null;
            }}
            onFieldLayout={(key, y) => {
              fieldPositions.current[key] = y;
            }}
          />
        ) : null}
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
            onPress={isEditing ? requestClose : () => changeStep(step - 1)}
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
            if (!isLastStep) advance();
            else void submitForm(false);
          }}
          disabled={isSubmitting}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID={isLastStep ? "tx-form-save-button" : "tx-form-next-button"}
          style={styles.primaryButton}
        >
          <Text style={styles.primaryButtonText}>
            {isLastStep
              ? step === 4
                ? "Salvar lançamento"
                : "Salvar"
              : "Continuar"}
          </Text>
        </TouchableOpacity>
      </View>
    </>
  );
}
