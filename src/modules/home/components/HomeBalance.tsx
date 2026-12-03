import { Pressable, View } from "react-native";
import type { MonthlySummary } from "../../../database";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { formatMonth } from "../../../shared/utils/format";
import { useMoney, usePrivacy } from "../../../state/privacy";

type BalanceProps = {
  summary: MonthlySummary;
  month: string;
  ownerLabel: string;
};

type BalancePillTone = "due" | "done" | "neutral";

function resolveBalancePill(
  toPayAmount: number,
  hasEntries: boolean,
  hasPreviousOverdue: boolean,
  monthName: string,
  formattedToPay: string
): {
  tone: BalancePillTone;
  icon:
    "alert-circle-outline" | "checkmark-circle-outline" | "calendar-outline";
  text: string;
} {
  if (toPayAmount > 0) {
    return {
      tone: "due",
      icon: "alert-circle-outline",
      text: "Falta pagar " + formattedToPay,
    };
  }
  if (!hasEntries) {
    return {
      tone: "neutral",
      icon: "calendar-outline",
      text: "Nenhum lançamento em " + monthName,
    };
  }
  if (hasPreviousOverdue) {
    return {
      tone: "neutral",
      icon: "calendar-outline",
      text: "Nenhuma pendência em " + monthName,
    };
  }
  return {
    tone: "done",
    icon: "checkmark-circle-outline",
    text: "Tudo pago",
  };
}

export function HomeBalance({ summary, month, ownerLabel }: BalanceProps) {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const money = useMoney();
  const { isHidden, toggle } = usePrivacy();
  const hasPreviousOverdue = summary.previousMonthsOverdueCount > 0;
  const hasEntries =
    summary.totals.incomeTotal > 0 || summary.totals.expenseTotal > 0;
  const balance = money(summary.totals.cashFlow);
  const monthName = formatMonth(new Date(month + "-01T12:00:00"));
  const previousMonthName = formatMonth(
    new Date(summary.comparison.previousMonth + "-01T12:00:00")
  );
  const pill = resolveBalancePill(
    summary.toPayAmount,
    hasEntries,
    hasPreviousOverdue,
    monthName,
    money(summary.toPayAmount)
  );
  const pillStyleByTone: Record<BalancePillTone, object> = {
    due: styles.pillDue,
    done: styles.pillDone,
    neutral: styles.pillNeutral,
  };
  const pillColorByTone: Record<BalancePillTone, string> = {
    due: colors.dangerOnPrimary,
    done: colors.successOnPrimary,
    neutral: colors.textOnPrimaryMuted,
  };
  const entries = [
    {
      label: "Entradas",
      icon: "arrow-down",
      id: "home-income-total",
      amount: summary.totals.incomeTotal,
      change: summary.comparison.incomeChangePercent,
      color: colors.income,
    },
    {
      label: "Saídas",
      icon: "arrow-up",
      id: "home-expense-total",
      amount: summary.totals.expenseTotal,
      change: summary.comparison.expenseChangePercent,
      color: colors.expense,
    },
  ] as const;
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={styles.label}>Fluxo de caixa de {monthName}</Text>
          <Text style={styles.scope}>Responsável: {ownerLabel}</Text>
        </View>
        <Pressable
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={isHidden ? "Mostrar valores" : "Ocultar valores"}
          onPress={toggle}
          style={styles.privacyButton}
        >
          <Icon
            name={isHidden ? "eye-off-outline" : "eye-outline"}
            size={20}
            color={colors.textOnPrimaryMuted}
          />
        </Pressable>
      </View>
      <Text
        style={[
          styles.value,
          {
            fontSize:
              balance.length <= 13 ? 32 : balance.length <= 16 ? 28 : 24,
          },
        ]}
        testID="home-cash-flow"
      >
        {balance}
      </Text>
      <View style={[styles.pill, pillStyleByTone[pill.tone]]}>
        <Icon name={pill.icon} size={14} color={pillColorByTone[pill.tone]} />
        <Text style={styles.pillText} testID="home-to-pay-amount">
          {pill.text}
        </Text>
      </View>
      {hasPreviousOverdue && (
        <View
          style={styles.previousOverdue}
          testID="home-previous-overdue-alert"
        >
          <View style={styles.previousOverdueHeader}>
            <Icon
              name="alert-circle"
              size={15}
              color={colors.dangerOnPrimary}
            />
            <Text
              accessibilityRole="header"
              style={styles.previousOverdueTitle}
            >
              Atrasado de meses anteriores
            </Text>
          </View>
          <View style={styles.previousOverdueDetails}>
            <Text
              style={styles.previousOverdueAmount}
              testID="home-previous-overdue-amount"
            >
              {money(summary.previousMonthsOverdueAmount)}
            </Text>
            <Text style={styles.previousOverdueCount}>
              {summary.previousMonthsOverdueCount === 1
                ? "1 conta atrasada"
                : `${summary.previousMonthsOverdueCount} contas atrasadas`}
            </Text>
          </View>
        </View>
      )}
      <View style={styles.summaryRow}>
        {entries.map((entry) => {
          const change =
            entry.change === null ? null : Math.round(entry.change);
          const income = entry.icon === "arrow-down";
          return (
            <View style={styles.summaryItem} key={entry.id}>
              <View style={styles.summaryIcon}>
                <Icon name={entry.icon} size={14} color={entry.color} />
              </View>
              <View style={styles.summaryText}>
                <Text style={styles.summaryLabel}>{entry.label}</Text>
                <Text style={styles.summaryValue} testID={entry.id}>
                  {money(entry.amount)}
                </Text>
                {change !== null && !isHidden && (
                  <Text
                    style={[
                      styles.change,
                      change === 0
                        ? styles.neutral
                        : change > 0 === income
                          ? styles.good
                          : styles.bad,
                    ]}
                  >
                    {change === 0
                      ? "Igual a " + previousMonthName
                      : (change > 0 ? "+" : "−") +
                        Math.abs(change) +
                        "% vs. " +
                        previousMonthName}
                  </Text>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}
const themedStyles = createThemedStyles((colors) => ({
  card: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 20,
    backgroundColor: colors.primary,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  heading: {
    flex: 1,
  },
  label: {
    fontSize: 14,
    color: colors.textOnPrimaryMuted,
  },
  scope: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textOnPrimary,
    marginTop: 2,
  },
  value: {
    fontSize: 32,
    fontWeight: "bold",
    color: colors.textOnPrimary,
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillDue: {
    backgroundColor: colors.dangerSubtle,
  },
  pillDone: {
    backgroundColor: colors.successSubtle,
  },
  pillNeutral: {
    backgroundColor: colors.dividerOnPrimary,
  },
  pillText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.textOnPrimary,
  },
  previousOverdue: {
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.dividerOnPrimary,
    backgroundColor: colors.dangerSubtle,
    gap: 4,
  },
  previousOverdueHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  previousOverdueTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    color: colors.dangerOnPrimary,
  },
  previousOverdueDetails: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  previousOverdueAmount: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.textOnPrimary,
    fontVariant: ["tabular-nums"],
  },
  previousOverdueCount: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textOnPrimary,
  },
  summaryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 16,
    rowGap: 12,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.dividerOnPrimary,
  },
  summaryItem: {
    flexGrow: 1,
    flexBasis: 136,
    flexDirection: "row",
    alignItems: "flex-start",
  },
  summaryIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 8,
    backgroundColor: colors.surface,
  },
  summaryText: {
    flex: 1,
  },
  summaryLabel: {
    fontSize: 12,
    color: colors.textOnPrimaryMuted,
  },
  summaryValue: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.textOnPrimary,
    fontVariant: ["tabular-nums"],
  },
  change: {
    fontSize: 12,
    marginTop: 2,
  },
  good: {
    color: colors.successOnPrimary,
  },
  bad: {
    color: colors.dangerOnPrimary,
  },
  neutral: {
    color: colors.textOnPrimaryMuted,
  },
  privacyButton: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
}));
