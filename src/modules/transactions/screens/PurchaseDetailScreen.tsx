import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import {
  getInstallmentPurchaseDetail,
  type Installment,
} from "../../../database";
import { Icon } from "../../../shared/components/Icon";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { formatFullDate } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { layout } from "../../../theme/layout";
import {
  controlHeight,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import {
  PaymentModal,
  type PaymentModalMode,
} from "../components/PaymentModal";
import { PurchasePaymentActions } from "../components/PurchasePaymentActions";
import { formatDueDateLabel } from "../utils/transactionHelpers";

type Props = {
  transactionId: string;
  onOpenShare: (transactionId: string) => void;
  onBack: () => void;
};

export function PurchaseDetailScreen({
  transactionId,
  onOpenShare,
  onBack,
}: Props) {
  const styles = useThemedStyles(themedStyles);
  const colors = useColors();
  const money = useMoney();
  const db = useDatabase();
  const client = useQueryClient();
  const [payment, setPayment] = useState<{
    installment: Installment;
    mode: PaymentModalMode;
  } | null>(null);
  const query = useQuery({
    queryKey: ["transactions", "purchase-detail", transactionId],
    queryFn: () => getInstallmentPurchaseDetail(db, transactionId),
  });
  const detail = query.data;
  const refresh = () => {
    for (const key of [
      "transactions",
      "monthly-summary",
      "invoices",
      "invoice-summary",
      "categories",
    ]) {
      void client.invalidateQueries({ queryKey: [key] });
    }
  };
  const back = (
    <Pressable accessibilityRole="button" onPress={onBack} style={styles.back}>
      <Icon name="chevron-back" size={18} color={colors.accent} />
      <Text style={styles.actionText}>Voltar</Text>
    </Pressable>
  );
  if (!detail) {
    return (
      <ScreenContainer
        testID="purchase-detail"
        contentContainerStyle={styles.frame}
      >
        {back}
        <Text style={styles.heading}>Detalhe do lançamento</Text>
        <Text style={styles.body}>
          {query.isError
            ? "Não foi possível carregar o lançamento."
            : query.isPending
              ? "Carregando lançamento…"
              : "Lançamento não encontrado."}
        </Text>
        {query.isError && (
          <Pressable
            accessibilityRole="button"
            onPress={() => void query.refetch()}
            style={styles.back}
          >
            <Text style={styles.actionText}>Tentar novamente</Text>
          </Pressable>
        )}
      </ScreenContainer>
    );
  }

  const { transaction } = detail;
  const installmentsCount = transaction.installmentsCount;
  const income = transaction.type === "INCOME";
  const progress = Math.round((detail.settledCount / installmentsCount) * 100);
  const paymentItem = payment && {
    installmentId: payment.installment.id,
    paidAmount: payment.installment.paidAmount,
    remainingAmount: payment.installment.remainingAmount,
    name: transaction.name + " · Parcela " + payment.installment.number,
    type: transaction.type,
  };
  return (
    <ScreenContainer
      testID="purchase-detail"
      contentContainerStyle={styles.frame}
    >
      <FlatList
        data={transaction.installments}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.section}>
            {back}
            <View>
              <Text accessibilityRole="header" style={styles.heading}>
                {transaction.name}
              </Text>
              <Text style={styles.body}>
                {income ? "Receita" : "Despesa"} · {detail.ownerName}
              </Text>
            </View>
            <View style={styles.summary}>
              <Text style={styles.summaryCaption}>Valor total</Text>
              <Text style={styles.total}>{money(transaction.amount)}</Text>
              <View style={styles.figures}>
                <View style={styles.figure}>
                  <Text style={styles.summaryCaption}>
                    {income ? "Recebido" : "Pago"}
                  </Text>
                  <Text style={styles.summaryFigure}>
                    {money(detail.paidAmount)}
                  </Text>
                </View>
                <View style={styles.figure}>
                  <Text style={styles.summaryCaption}>Restante</Text>
                  <Text style={styles.summaryFigure}>
                    {money(detail.remainingAmount)}
                  </Text>
                </View>
              </View>
            </View>
            <View style={styles.progress}>
              <View style={styles.between}>
                <Text style={styles.label}>
                  {detail.settledCount} de {installmentsCount} parcelas{" "}
                  {income ? "recebidas" : "pagas"}
                </Text>
                <Text style={styles.label}>{progress}%</Text>
              </View>
              <View
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel="Progresso das parcelas"
                accessibilityValue={{
                  min: 0,
                  max: installmentsCount,
                  now: detail.settledCount,
                }}
                style={styles.track}
              >
                <View style={[styles.fill, { width: `${progress}%` }]} />
              </View>
            </View>
            {detail.shares.length > 1 && (
              <View style={styles.card}>
                <Text accessibilityRole="header" style={styles.subheading}>
                  Conta dividida · {money(detail.groupTotal)}
                </Text>
                {detail.shares.map((share) => (
                  <Pressable
                    accessibilityRole="button"
                    disabled={share.transactionId === transactionId}
                    key={share.transactionId}
                    onPress={() => onOpenShare(share.transactionId)}
                    style={styles.between}
                  >
                    <Text style={styles.shareName}>{share.ownerName}</Text>
                    <Text style={styles.label}>{money(share.amount)}</Text>
                    {share.transactionId !== transactionId && (
                      <Icon
                        name="chevron-forward"
                        size={16}
                        color={colors.textMuted}
                      />
                    )}
                  </Pressable>
                ))}
              </View>
            )}
            {detail.remainingAmount > 0 && (
              <PurchasePaymentActions
                transactionId={transaction.id}
                name={transaction.name}
                type={transaction.type}
                remainingAmount={detail.remainingAmount}
                groupId={transaction.groupId}
                groupSettlement={detail.groupSettlement}
                onSuccess={refresh}
              />
            )}
            <Text accessibilityRole="header" style={styles.subheading}>
              Parcelas
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const paid = item.status === "PAID";
          const partial = item.paidAmount > 0 && !paid;
          const payments = detail.paymentsByInstallment[item.id] ?? [];
          const status = paid
            ? income
              ? "Recebida"
              : "Paga"
            : partial
              ? "Parcial"
              : "Pendente";
          return (
            <View style={styles.card}>
              <View style={styles.between}>
                <Text style={styles.label}>Parcela {item.number}</Text>
                <Text style={styles.amount}>{money(item.amount)}</Text>
              </View>
              <Text style={styles.body}>
                {status} · Vence em{" "}
                {formatFullDate(
                  new Date(item.dueDate.slice(0, 10) + "T12:00:00")
                )}
              </Text>
              {partial && (
                <>
                  <Text style={styles.body}>
                    {income ? "Recebido" : "Pago"}: {money(item.paidAmount)} ·
                    Restante: {money(item.remainingAmount)}
                  </Text>
                  {payments.length > 0 && (
                    <View
                      style={styles.paymentsList}
                      testID={`installment-payments-${item.number}`}
                    >
                      {payments.map((entry) => (
                        <View key={entry.id} style={styles.paymentRow}>
                          <Text style={styles.paymentMeta}>
                            {formatDueDateLabel(entry.paidAt)}
                          </Text>
                          <Text style={styles.paymentAmount}>
                            {money(entry.amount)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
              <View style={styles.actions}>
                {!paid && (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${income ? "Receber" : "Pagar"} uma parte da parcela ${item.number}`}
                      style={styles.action}
                      onPress={() =>
                        setPayment({ installment: item, mode: "partial" })
                      }
                    >
                      <Text style={styles.actionText}>
                        {income ? "Receber uma parte" : "Pagar uma parte"}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Quitar parcela ${item.number}`}
                      style={styles.action}
                      onPress={() =>
                        setPayment({ installment: item, mode: "settle" })
                      }
                    >
                      <Text style={styles.actionText}>Quitar parcela</Text>
                    </Pressable>
                  </>
                )}
                {item.paidAmount > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Estornar parcela ${item.number}`}
                    style={styles.action}
                    onPress={() =>
                      setPayment({ installment: item, mode: "revert" })
                    }
                  >
                    <Text style={styles.actionText}>Estornar</Text>
                  </Pressable>
                )}
              </View>
            </View>
          );
        }}
      />
      {payment && (
        <PaymentModal
          visible
          item={paymentItem}
          mode={payment.mode}
          onClose={() => setPayment(null)}
          onSuccess={refresh}
        />
      )}
    </ScreenContainer>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  frame: {
    width: "100%",
    maxWidth: layout.maxWideWidth,
    alignSelf: "center",
    gap: spacing.s12,
  },
  list: { gap: spacing.s12, paddingBottom: spacing.s12 },
  section: { gap: spacing.s16 },
  heading: { ...typography.headline, color: colors.text },
  subheading: { ...typography.title, color: colors.text },
  body: { ...typography.body, color: colors.textMuted },
  label: { ...typography.label, color: colors.text },
  summary: {
    backgroundColor: colors.primary,
    borderRadius: radii.button,
    padding: spacing.s20,
    gap: spacing.s4,
  },
  summaryCaption: { ...typography.label, color: colors.textOnPrimaryMuted },
  total: {
    ...typography.headline,
    color: colors.textOnPrimary,
    fontVariant: ["tabular-nums"],
  },
  summaryFigure: {
    ...typography.button,
    color: colors.textOnPrimary,
    fontVariant: ["tabular-nums"],
  },
  figures: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.s16,
    marginTop: spacing.s12,
  },
  figure: { flexGrow: 1, flexBasis: 120 },
  progress: { gap: spacing.s6 },
  track: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.border,
    overflow: "hidden",
  },
  fill: { height: "100%", backgroundColor: colors.accent },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: spacing.s6,
    minHeight: controlHeight.target,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.s16,
    gap: spacing.s4,
  },
  shareName: {
    ...typography.body,
    color: colors.text,
    flexGrow: 1,
    flexShrink: 1,
  },
  amount: {
    ...typography.button,
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  paymentsList: {
    marginTop: spacing.s4,
    paddingTop: spacing.s6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: spacing.s4,
  },
  paymentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s10,
  },
  paymentMeta: { ...typography.meta, color: colors.textMuted },
  paymentAmount: {
    ...typography.meta,
    color: colors.text,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s12 },
  action: { minHeight: controlHeight.target, justifyContent: "center" },
  actionText: { ...typography.label, color: colors.accent },
  back: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.s4,
    minHeight: controlHeight.target,
  },
}));
