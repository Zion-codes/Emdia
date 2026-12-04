import { type JSX, useEffect, useRef, useState } from "react";
import { Platform, ScrollView, TouchableOpacity, View } from "react-native";
import {
  advanceRecurringInstallment,
  deleteTransactionWithUndo,
  getTransactionDeletionSummary,
  type InstallmentPayment,
  listInstallmentPayments,
  reactivateRecurrence,
  stopRecurrence,
  type TransactionListItem,
  undoDeletion,
} from "../../../database";
import { Icon } from "../../../shared/components/Icon";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { useSnackbar, type SnackbarUndo } from "../../../state/snackbar";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import {
  extractErrorMessage,
  formatDueDateLabel,
  getTransactionStatusBadge,
} from "../utils/transactionHelpers";

type ConfirmActionType = "stop_recurrence" | "delete" | null;

type TransactionActionsModalProps = {
  visible: boolean;
  item: TransactionListItem | null;
  onClose: () => void;
  onPay: (item: TransactionListItem) => void;
  onRevert: (item: TransactionListItem) => void;
  onEdit: (item: TransactionListItem) => void;
  onOpenPurchase?: (item: TransactionListItem) => void;
  onMutated: () => void;
};

export function TransactionActionsModal({
  visible,
  item,
  onClose,
  onPay,
  onRevert,
  onEdit,
  onOpenPurchase,
  onMutated,
}: TransactionActionsModalProps): JSX.Element {
  const pendingAction = useRef<(() => void) | null>(null);
  const pendingSuccess = useRef<{ message: string; undo: SnackbarUndo } | null>(
    null
  );
  const { showSuccess } = useSnackbar();
  const afterDismiss = (): void => {
    const action = pendingAction.current;
    pendingAction.current = null;
    action?.();
    if (pendingSuccess.current) {
      showSuccess(pendingSuccess.current);
      pendingSuccess.current = null;
    }
  };
  const openNext = (
    action: (next: TransactionListItem) => void,
    next: TransactionListItem
  ): void => {
    if (Platform.OS === "ios") {
      pendingAction.current = () => action(next);
      onClose();
    } else {
      action(next);
    }
  };
  return (
    <ModalSheet
      onDismiss={afterDismiss}
      visible={visible}
      onClose={onClose}
      title={item?.name ?? "Ações"}
      testID="transaction-actions-modal"
    >
      {visible && item ? (
        <TransactionActionsContent
          item={item}
          onClose={onClose}
          onPay={(next) => openNext(onPay, next)}
          onRevert={(next) => openNext(onRevert, next)}
          onEdit={(next) => openNext(onEdit, next)}
          onOpenPurchase={
            onOpenPurchase && ((next) => openNext(onOpenPurchase, next))
          }
          onMutated={onMutated}
          onCommitted={(message, undo) => {
            pendingSuccess.current = { message, undo };
          }}
        />
      ) : null}
    </ModalSheet>
  );
}

type TransactionActionsContentProps = {
  item: TransactionListItem;
  onClose: () => void;
  onPay: (item: TransactionListItem) => void;
  onRevert: (item: TransactionListItem) => void;
  onEdit: (item: TransactionListItem) => void;
  onOpenPurchase?: (item: TransactionListItem) => void;
  onMutated: () => void;
  onCommitted: (message: string, undo: SnackbarUndo) => void;
};

function TransactionActionsContent({
  item,
  onClose,
  onPay,
  onRevert,
  onEdit,
  onOpenPurchase,
  onMutated,
  onCommitted,
}: TransactionActionsContentProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const db = useDatabase();
  const formatMoney = useMoney();

  const [confirmAction, setConfirmAction] = useState<ConfirmActionType>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [payments, setPayments] = useState<InstallmentPayment[]>([]);
  const [deletionSummary, setDeletionSummary] = useState<{
    paidInstallments: number;
    partiallyPaidInstallments: number;
    unpaidInstallments: number;
    totalInstallments: number;
  } | null>(null);

  const isPartial =
    !item.isProjected && item.status !== "PAID" && item.paidAmount > 0;

  useEffect(() => {
    if (!isPartial) return;
    let cancelled = false;
    void listInstallmentPayments(db, item.installmentId).then(
      (rows) => {
        if (!cancelled) setPayments(rows);
      },
      () => {}
    );
    return () => {
      cancelled = true;
    };
  }, [db, isPartial, item.installmentId, item.paidAmount]);

  const getDeletionConfirmationMessage = (): string => {
    const summary = deletionSummary!;
    if (
      summary.paidInstallments === 0 &&
      summary.partiallyPaidInstallments === 0
    ) {
      return `Excluir "${item.name}"? O lançamento e suas ${summary.unpaidInstallments} parcelas serão removidos.`;
    }
    if (
      summary.totalInstallments > 0 &&
      summary.paidInstallments === summary.totalInstallments
    ) {
      return "Todas as parcelas já foram pagas. Estorne os pagamentos para excluir o lançamento.";
    }

    const partiallyPaidMessage = summary.partiallyPaidInstallments
      ? ` e ${summary.partiallyPaidInstallments} com pagamento parcial`
      : "";

    return `${summary.paidInstallments} parcelas pagas${partiallyPaidMessage} serão mantidas no histórico. ${summary.unpaidInstallments} parcelas em aberto serão excluídas.`;
  };

  const handleRequestDeleteConfirmation = async (): Promise<void> => {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const summary = await getTransactionDeletionSummary(
        db,
        item.transactionId
      );
      setDeletionSummary(summary);
      setConfirmAction("delete");
    } catch (error) {
      setErrorMessage(
        extractErrorMessage(error, "Não foi possível verificar as parcelas.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdvanceRecurrence = async (): Promise<void> => {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await advanceRecurringInstallment(db, item.transactionId);
      onMutated();
      onClose();
    } catch (error) {
      setErrorMessage(
        extractErrorMessage(
          error,
          "Não foi possível adiantar a próxima parcela."
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmStopRecurrence = async (): Promise<void> => {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await stopRecurrence(db, item.transactionId);
      onMutated();
      onClose();
    } catch (error) {
      setErrorMessage(
        extractErrorMessage(error, "Não foi possível encerrar a recorrência.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReactivateRecurrence = async (): Promise<void> => {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      await reactivateRecurrence(db, item.transactionId);
      onMutated();
      onClose();
    } catch (error) {
      setErrorMessage(
        extractErrorMessage(error, "Não foi possível reativar a recorrência.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const receipt = await deleteTransactionWithUndo(db, item.transactionId);
      onCommitted(
        deletionSummary!.paidInstallments > 0 ||
          deletionSummary!.partiallyPaidInstallments > 0
          ? "Parcelas em aberto excluídas"
          : "Lançamento excluído",
        { kind: "deletion", run: () => undoDeletion(db, receipt) }
      );
      onMutated();
      onClose();
    } catch (error) {
      setErrorMessage(
        extractErrorMessage(error, "Não foi possível excluir o lançamento.")
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const badge = getTransactionStatusBadge(item);
  const partialPayments = isPartial ? payments : [];

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <View style={styles.summaryCard}>
        {[
          ["Valor da parcela", formatMoney(item.amount)],
          ["Vencimento", formatDueDateLabel(item.dueDate)],
          ["Situação", badge.label],
          ["Categoria", item.categoryName ?? "Sem categoria"],
        ].map(([label, value]) => (
          <View key={label} style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>{label}</Text>
            <Text style={styles.amountText}>{value}</Text>
          </View>
        ))}
      </View>

      {partialPayments.length > 0 ? (
        <View style={styles.paymentsBox} testID="actions-partial-payments">
          <Text style={styles.paymentsTitle}>
            {item.type === "INCOME"
              ? "Recebimentos parciais"
              : "Pagamentos parciais"}
          </Text>
          {partialPayments.map((entry) => (
            <View key={entry.id} style={styles.paymentRow}>
              <Text style={styles.paymentDate}>
                {formatDueDateLabel(entry.paidAt)}
              </Text>
              <Text style={styles.paymentAmount}>
                {formatMoney(entry.amount)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {confirmAction ? (
        <View style={styles.confirmBox} testID="actions-confirm-box">
          <Text style={styles.confirmText}>
            {confirmAction === "stop_recurrence"
              ? "Encerrar a recorrência? Parcelas futuras não serão mais geradas."
              : getDeletionConfirmationMessage()}
          </Text>
          <View style={styles.row}>
            <TouchableOpacity
              onPress={() => setConfirmAction(null)}
              disabled={isSubmitting}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="actions-confirm-cancel-button"
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Voltar</Text>
            </TouchableOpacity>
            {confirmAction === "stop_recurrence" ||
            !deletionSummary ||
            deletionSummary.totalInstallments === 0 ||
            deletionSummary.paidInstallments <
              deletionSummary.totalInstallments ? (
              <TouchableOpacity
                onPress={() => {
                  if (confirmAction === "stop_recurrence") {
                    void handleConfirmStopRecurrence();
                  } else {
                    void handleConfirmDelete();
                  }
                }}
                disabled={isSubmitting}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                testID="actions-confirm-execute-button"
                style={styles.dangerButton}
              >
                <Text style={styles.dangerButtonText}>
                  {confirmAction === "stop_recurrence"
                    ? "Confirmar encerramento"
                    : "Confirmar exclusão"}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : (
        <View style={styles.actionsList}>
          {onOpenPurchase &&
            item.type === "EXPENSE" &&
            !item.recurrence &&
            (item.installmentsCount > 1 || item.groupId) && (
              <TouchableOpacity
                onPress={() => onOpenPurchase(item)}
                accessibilityRole="button"
                activeOpacity={opacity.pressed}
                style={styles.actionRow}
              >
                <Icon name="receipt-outline" size={20} color={colors.accent} />
                <Text style={styles.actionText}>Ver detalhes da compra</Text>
              </TouchableOpacity>
            )}
          {item.isProjected ? (
            <View style={styles.noticeBox} testID="actions-projected-notice">
              <Icon name="time-outline" size={18} color={colors.accent} />
              <Text style={styles.noticeText}>
                Parcela projetada. Adiante a próxima parcela para registrar o
                pagamento antecipadamente.
              </Text>
            </View>
          ) : (
            <>
              {item.status !== "PAID" ? (
                <TouchableOpacity
                  onPress={() => onPay(item)}
                  disabled={isSubmitting}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  testID="action-pay-button"
                  style={styles.actionRow}
                >
                  <Icon
                    name="checkmark-circle-outline"
                    size={20}
                    color={colors.success}
                  />
                  <Text style={styles.actionText}>
                    {item.type === "INCOME"
                      ? "Registrar recebimento"
                      : "Registrar pagamento"}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {item.paidAmount > 0 ? (
                <TouchableOpacity
                  onPress={() => onRevert(item)}
                  disabled={isSubmitting}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  testID="action-revert-button"
                  style={styles.actionRow}
                >
                  <Icon
                    name="arrow-undo-outline"
                    size={20}
                    color={colors.warning}
                  />
                  <Text style={styles.actionText}>Estornar pagamento</Text>
                </TouchableOpacity>
              ) : null}
            </>
          )}

          <TouchableOpacity
            onPress={() => onEdit(item)}
            disabled={isSubmitting}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            testID="action-edit-button"
            style={styles.actionRow}
          >
            <Icon name="create-outline" size={20} color={colors.text} />
            <Text style={styles.actionText}>Editar lançamento</Text>
          </TouchableOpacity>

          {item.recurrence && item.active ? (
            <>
              <TouchableOpacity
                onPress={() => {
                  void handleAdvanceRecurrence();
                }}
                disabled={isSubmitting}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                testID="action-advance-recurrence-button"
                style={styles.actionRow}
              >
                <Icon name="repeat" size={20} color={colors.accent} />
                <Text style={styles.actionText}>Adiantar próxima parcela</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setConfirmAction("stop_recurrence")}
                disabled={isSubmitting}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                testID="action-stop-recurrence-button"
                style={styles.actionRow}
              >
                <Icon
                  name="stop-circle-outline"
                  size={20}
                  color={colors.warning}
                />
                <Text style={styles.actionText}>Encerrar recorrência</Text>
              </TouchableOpacity>
            </>
          ) : item.recurrence && !item.active ? (
            <TouchableOpacity
              onPress={() => {
                void handleReactivateRecurrence();
              }}
              disabled={isSubmitting}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="action-reactivate-recurrence-button"
              style={styles.actionRow}
            >
              <Icon name="repeat" size={20} color={colors.accent} />
              <Text style={styles.actionText}>Reativar recorrência</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={() => void handleRequestDeleteConfirmation()}
            disabled={isSubmitting}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            testID="action-delete-button"
            style={styles.actionRow}
          >
            <Icon name="trash-outline" size={20} color={colors.danger} />
            <Text style={[styles.actionText, styles.dangerText]}>
              Excluir lançamento
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {errorMessage ? (
        <Text style={styles.errorText} testID="actions-error">
          {errorMessage}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  scroll: { flexGrow: 0 },
  container: {
    gap: spacing.s16,
  },
  summaryCard: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 20,
    rowGap: 12,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.primary,
  },
  summaryItem: { flexGrow: 1, minWidth: 88 },
  summaryLabel: { ...typography.meta, color: colors.textOnPrimaryMuted },
  amountText: {
    ...typography.label,
    fontSize: 15,
    color: colors.textOnPrimary,
    marginTop: 2,
  },
  paymentsBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: spacing.s6,
  },
  paymentsTitle: {
    ...typography.label,
    color: colors.text,
  },
  paymentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s10,
  },
  paymentDate: {
    ...typography.meta,
    color: colors.textMuted,
  },
  paymentAmount: {
    ...typography.meta,
    color: colors.text,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  noticeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s10,
    padding: spacing.s12,
    borderRadius: radii.control,
    backgroundColor: colors.accentMuted,
  },
  noticeText: {
    flex: 1,
    ...typography.meta,
    color: colors.accent,
  },
  actionsList: {
    gap: spacing.s6,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s12,
    minHeight: controlHeight.target,
    paddingHorizontal: spacing.s12,
    paddingVertical: spacing.s10,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  actionText: {
    ...typography.label,
    color: colors.text,
  },
  dangerText: {
    color: colors.danger,
  },
  confirmBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    gap: spacing.s12,
  },
  confirmText: {
    ...typography.body,
    color: colors.text,
  },
  row: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  secondaryButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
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
  dangerButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
    borderRadius: radii.button,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s10,
  },
  dangerButtonText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
  errorText: {
    ...typography.meta,
    color: colors.danger,
    fontWeight: "600",
  },
}));
