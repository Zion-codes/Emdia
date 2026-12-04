import { type JSX, useRef, useState } from "react";
import { ScrollView, TouchableOpacity, View } from "react-native";
import {
  type Invoice,
  isDatabaseError,
  payInvoice,
  toLocalDateKey,
} from "../../../database";
import { DateField } from "../../../shared/components/DateField";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { AccessibleFinancialText } from "../../../shared/components/AccessibleFinancialText";
import { Text } from "../../../shared/components/Text";
import { createThemedStyles, useThemedStyles } from "../../../shared/theme";
import {
  formatAmountInput,
  INVALID_AMOUNT_FORMAT_MESSAGE,
  parseAmount,
} from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { useSnackbar } from "../../../state/snackbar";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import {
  extractErrorMessage,
  formatInvoiceMonthLabel,
} from "../utils/invoiceHelpers";

type InvoicePaymentMode = "full" | "partial";

type InvoicePaymentModalProps = {
  visible: boolean;
  invoice: Invoice | null;
  month: string;
  pendingAmount: number;
  onClose: () => void;
  onSuccess: () => void;
  onConflict?: () => void;
};

export function InvoicePaymentModal({
  visible,
  invoice,
  month,
  pendingAmount,
  onClose,
  onSuccess,
  onConflict,
}: InvoicePaymentModalProps): JSX.Element {
  const pendingSuccess = useRef(false);
  const { showSuccess } = useSnackbar();
  return (
    <ModalSheet
      visible={visible}
      onClose={onClose}
      onDismiss={() => {
        if (pendingSuccess.current) {
          showSuccess({ message: "Fatura paga" });
          pendingSuccess.current = false;
        }
      }}
      title="Pagar fatura"
      testID="invoice-payment-modal"
    >
      {visible && invoice ? (
        <InvoicePaymentContent
          invoice={invoice}
          month={month}
          pendingAmount={pendingAmount}
          onClose={onClose}
          onSuccess={onSuccess}
          onCommitted={() => {
            pendingSuccess.current = true;
          }}
          onConflict={onConflict}
        />
      ) : null}
    </ModalSheet>
  );
}

type InvoicePaymentContentProps = {
  invoice: Invoice;
  month: string;
  pendingAmount: number;
  onClose: () => void;
  onSuccess: () => void;
  onCommitted: () => void;
  onConflict?: () => void;
};

function InvoicePaymentContent({
  invoice,
  month,
  pendingAmount,
  onClose,
  onSuccess,
  onCommitted,
  onConflict,
}: InvoicePaymentContentProps): JSX.Element {
  const styles = useThemedStyles(themedStyles);
  const db = useDatabase();
  const formatMoney = useMoney();
  const { isHidden } = usePrivacy();

  const [mode, setMode] = useState<InvoicePaymentMode>("full");
  const [displayedPendingAmount, setDisplayedPendingAmount] =
    useState(pendingAmount);
  const [amountInput, setAmountInput] = useState(() =>
    isHidden ? "" : formatAmountInput(pendingAmount)
  );
  const [paidAt, setPaidAt] = useState<Date>(() => new Date());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSubmitDisabled =
    isSubmitting || (mode === "full" && displayedPendingAmount <= 0);

  const handleSubmit = async (): Promise<void> => {
    let resolvedAmount: number | undefined;

    if (mode === "partial") {
      const parsedAmount = parseAmount(amountInput);
      if (!Number.isFinite(parsedAmount)) {
        setErrorMessage(INVALID_AMOUNT_FORMAT_MESSAGE);
        return;
      }

      const paymentCents = Math.round((parsedAmount + Number.EPSILON) * 100);

      if (paymentCents <= 0 || !Number.isSafeInteger(paymentCents)) {
        setErrorMessage("Informe um valor válido maior que zero.");
        return;
      }

      const pendingCents = Math.round(
        (displayedPendingAmount + Number.EPSILON) * 100
      );
      if (paymentCents > pendingCents) {
        setErrorMessage("O valor informado excede o saldo pendente da fatura.");
        return;
      }

      resolvedAmount = parsedAmount;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await payInvoice(db, {
        invoiceId: invoice.id,
        month,
        amount: resolvedAmount,
        expectedPendingAmount:
          mode === "full" ? displayedPendingAmount : undefined,
        paidAt: toLocalDateKey(paidAt),
      });
      onCommitted();
      onSuccess();
      onClose();
    } catch (error) {
      if (!isDatabaseError(error) || error.code !== "CONFLICT") {
        setErrorMessage(
          extractErrorMessage(error, "Não foi possível pagar a fatura.")
        );
        return;
      }

      onConflict?.();
      const currentPending = error.data?.currentPendingAmount;
      if (
        typeof currentPending !== "number" ||
        !Number.isFinite(currentPending)
      ) {
        setErrorMessage(
          extractErrorMessage(error, "Não foi possível pagar a fatura.")
        );
        return;
      }

      setDisplayedPendingAmount(currentPending);
      if (mode === "full" && !isHidden) {
        setAmountInput(formatAmountInput(currentPending));
      }

      setErrorMessage(
        currentPending > 0
          ? `O valor da fatura mudou para ${formatMoney(currentPending)}. Confira e confirme novamente.`
          : extractErrorMessage(
              error,
              "Não há parcelas pendentes nesta fatura para o mês informado."
            )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.summaryBox}>
        <Text style={styles.itemName}>
          {invoice.name} • {formatInvoiceMonthLabel(month)}
        </Text>
        <Text style={styles.helperText} testID="invoice-payment-pending-label">
          Saldo pendente: {formatMoney(displayedPendingAmount)}
        </Text>
      </View>

      <View style={styles.modeRow}>
        <TouchableOpacity
          onPress={() => {
            setMode("full");
            setErrorMessage(null);
          }}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID="invoice-payment-mode-full"
          style={[
            styles.modeButton,
            mode === "full" && styles.modeButtonSelected,
          ]}
        >
          <Text
            style={[
              styles.modeButtonText,
              mode === "full" && styles.modeButtonTextSelected,
            ]}
          >
            Pagamento total
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => {
            setMode("partial");
            setErrorMessage(null);
          }}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID="invoice-payment-mode-partial"
          style={[
            styles.modeButton,
            mode === "partial" && styles.modeButtonSelected,
          ]}
        >
          <Text
            style={[
              styles.modeButtonText,
              mode === "partial" && styles.modeButtonTextSelected,
            ]}
          >
            Pagamento parcial
          </Text>
        </TouchableOpacity>
      </View>

      {mode === "partial" ? (
        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Valor do pagamento (R$)</Text>
          <MoneyInput
            value={amountInput}
            onChangeValue={setAmountInput}
            accessibilityLabel="Valor do pagamento (R$)"
            testID="invoice-payment-amount-input"
          />
        </View>
      ) : null}

      <DateField
        label="Data do pagamento"
        value={paidAt}
        onChange={setPaidAt}
        testID="invoice-payment-date-field"
      />

      {errorMessage ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.errorText}
          testID="invoice-payment-error"
        >
          {errorMessage}
        </Text>
      ) : null}

      <TouchableOpacity
        onPress={() => {
          void handleSubmit();
        }}
        disabled={isSubmitDisabled}
        activeOpacity={opacity.pressed}
        accessibilityRole="button"
        testID="invoice-payment-submit-button"
        style={[
          styles.primaryButton,
          isSubmitDisabled && styles.primaryButtonDisabled,
        ]}
      >
        <AccessibleFinancialText
          style={styles.primaryButtonText}
          accessibilityLabel={
            mode === "full"
              ? `Quitar ${formatMoney(displayedPendingAmount)}`
              : "Registrar pagamento"
          }
        >
          {mode === "full"
            ? `Quitar ${formatMoney(displayedPendingAmount)}`
            : "Registrar pagamento"}
        </AccessibleFinancialText>
      </TouchableOpacity>
    </ScrollView>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  scroll: {
    maxHeight: 440,
  },
  container: {
    gap: spacing.s16,
    paddingBottom: spacing.s6,
  },
  summaryBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    gap: spacing.s4,
  },
  itemName: {
    ...typography.label,
    color: colors.text,
  },
  helperText: {
    ...typography.meta,
    color: colors.textMuted,
  },
  modeRow: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  modeButton: {
    flex: 1,
    minHeight: controlHeight.button,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s10,
  },
  modeButtonSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  modeButtonText: {
    ...typography.meta,
    fontWeight: "600",
    color: colors.textMuted,
  },
  modeButtonTextSelected: {
    color: colors.accent,
  },
  fieldGroup: {
    gap: spacing.s6,
  },
  label: {
    ...typography.label,
    color: colors.text,
  },
  primaryButton: {
    minHeight: controlHeight.dialogButton,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s12,
  },
  primaryButtonDisabled: {
    opacity: opacity.disabled,
  },
  primaryButtonText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
  errorText: {
    ...typography.meta,
    color: colors.danger,
    fontWeight: "600",
  },
}));
