import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { TransactionListItem } from "../../../database";
import { Text } from "../../../shared/components/Text";
import { Icon } from "../../../shared/components/Icon";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { formatDate, formatMonth } from "../../../shared/utils/format";
import { useMoney } from "../../../state/privacy";
import { PaymentModal } from "../../transactions/components/PaymentModal";

type BillsProps = {
  bills: TransactionListItem[];
  month: string;
  ownerLabel: string;
  hasPreviousMonthsOverdue?: boolean;
  onOpen: (item?: TransactionListItem) => void;
};
const visibleBillCount = 4;

function isOverdueBill(bill: TransactionListItem) {
  return !bill.isProjected && bill.isOverdue;
}

export function HomeBills({
  bills,
  month,
  ownerLabel,
  hasPreviousMonthsOverdue,
  onOpen,
}: BillsProps) {
  const styles = useThemedStyles(themedStyles);
  const colors = useColors();
  const money = useMoney();
  const client = useQueryClient();
  const [paying, setPaying] = useState<TransactionListItem | null>(null);
  const monthName = formatMonth(new Date(month + "-01T12:00:00"));
  const pending = bills
    .filter((bill) => bill.type === "EXPENSE" && bill.status === "PENDING")
    .sort(
      (a, b) =>
        Number(isOverdueBill(b)) - Number(isOverdueBill(a)) ||
        a.dueDate.localeCompare(b.dueDate)
    );
  const overdue = pending.filter(isOverdueBill).length;
  const hidden = Math.max(0, pending.length - visibleBillCount);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={styles.title} accessibilityRole="header">
            Para pagar
          </Text>
          <Text style={styles.subtitle}>
            Responsável: {ownerLabel} · {monthName}
          </Text>
        </View>
        {overdue > 0 && (
          <View style={styles.overdueBadge} testID="home-overdue-alert">
            <Icon name="alert-circle" size={14} color={colors.danger} />
            <Text style={styles.overdueText}>
              {overdue === 1 ? "1 atrasada" : overdue + " atrasadas"}
            </Text>
          </View>
        )}
      </View>
      {!pending.length && (
        <View style={styles.done}>
          <Icon
            name={
              hasPreviousMonthsOverdue ? "calendar-outline" : "checkmark-circle"
            }
            color={hasPreviousMonthsOverdue ? colors.textMuted : colors.success}
            size={22}
            testID="home-bills-empty-icon"
          />
          <Text style={styles.doneText}>
            Nenhuma conta a pagar pendente em {monthName}.
          </Text>
        </View>
      )}
      {pending.slice(0, visibleBillCount).map((bill) => (
        <View
          style={[
            styles.container,
            styles.row,
            isOverdueBill(bill) && styles.overdueContainer,
          ]}
          key={bill.installmentId}
        >
          {bill.isProjected ? (
            <View style={styles.toggle}>
              <Icon name="repeat" color={colors.textMuted} size={20} />
            </View>
          ) : (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: false }}
              accessibilityLabel={"Quitar " + bill.name}
              style={styles.toggle}
              onPress={() => setPaying(bill)}
            >
              <Icon
                name="radio-button-off"
                color={colors.textMuted}
                size={20}
              />
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpen(bill)}
            style={styles.content}
          >
            <View style={styles.info}>
              <Text style={styles.name} numberOfLines={2}>
                {bill.name}
              </Text>
              <Text numberOfLines={1} style={styles.meta}>
                {bill.isProjected
                  ? "Projetada"
                  : bill.recurrence
                    ? "Recorrente"
                    : bill.installmentsCount > 1
                      ? bill.number + "/" + bill.installmentsCount
                      : "À vista"}{" "}
                · {formatDate(bill.dueDate + "T12:00:00")}
              </Text>
            </View>
            <View style={styles.values}>
              <Text style={[styles.amount, styles.expense]}>
                - {money(bill.amount)}
              </Text>
              {isOverdueBill(bill) && (
                <Text style={styles.overdue}>Atrasada</Text>
              )}
              {bill.paidAmount > 0 && (
                <Text style={styles.partial}>
                  Falta {money(bill.remainingAmount)}
                </Text>
              )}
            </View>
          </Pressable>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={() => onOpen()}
        style={styles.more}
      >
        <Text style={styles.moreText}>
          {hidden > 0
            ? "Ver mais " + hidden + " em Transações"
            : "Ver todas em Transações"}
        </Text>
        <Icon name="chevron-forward" size={16} color={colors.accent} />
      </Pressable>
      <PaymentModal
        visible={paying !== null}
        item={paying}
        mode="pay"
        onClose={() => setPaying(null)}
        onSuccess={() => {
          for (const key of [
            "monthly-summary",
            "transactions",
            "invoice-summary",
            "invoices",
            "categories",
          ]) {
            void client.invalidateQueries({ queryKey: [key] });
          }
        }}
      />
    </View>
  );
}
const themedStyles = createThemedStyles((colors) => ({
  card: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  header: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 12,
  },
  heading: {
    flexShrink: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: "600",
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: colors.placeholder,
    marginTop: 2,
  },
  overdueBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerMuted,
  },
  overdueText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.text,
  },
  done: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  doneText: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
  },
  more: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    minHeight: 44,
  },
  moreText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.accent,
  },
  container: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  overdueContainer: {
    borderColor: colors.danger,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  content: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 8,
    rowGap: 4,
  },
  toggle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  info: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 128,
    minWidth: 0,
  },
  name: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: "600",
    color: colors.text,
  },
  meta: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.placeholder,
  },
  values: {
    flexShrink: 0,
    marginLeft: "auto",
    alignItems: "flex-end",
  },
  amount: {
    fontSize: 15,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  expense: {
    color: colors.expense,
  },
  overdue: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.danger,
  },
  partial: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.accent,
    marginTop: 2,
  },
}));
