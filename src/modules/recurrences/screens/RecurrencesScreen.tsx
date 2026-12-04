import { useQuery } from "@tanstack/react-query";
import { type ReactNode } from "react";
import { TouchableOpacity, View } from "react-native";
import {
  getRecurringExpensesOverview,
  toLocalDateKey,
} from "../../../database";
import { BackButton } from "../../../shared/components/BackButton";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import { createThemedStyles, useThemedStyles } from "../../../shared/theme";
import { formatFullDate, formatMonthYear } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { useIsWide } from "../../../theme/breakpoints";
import { queryKeys } from "../../../shared/query/queryKeys";
import { layout } from "../../../theme/layout";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";

export function RecurrencesScreen({
  desktopAction,
  onBack,
}: {
  desktopAction?: ReactNode;
  onBack?: () => void;
}) {
  const db = useDatabase();
  const styles = useThemedStyles(themedStyles);
  const money = useMoney();
  const wide = useIsWide();
  const today = new Date();
  // A data é lida na hora da consulta: um refetch após a virada do dia usa o
  // dia novo mesmo que a tela ainda não tenha sido renderizada de novo.
  const query = useQuery({
    queryKey: queryKeys.transactions.recurringExpenses(toLocalDateKey(today)),
    queryFn: () => getRecurringExpensesOverview(db, new Date()),
  });
  const overview = query.data;

  return (
    <ScreenContainer
      scrollable
      testID="recurrences-screen"
      contentContainerStyle={styles.content}
    >
      {onBack && (
        <BackButton onPress={onBack} testID="recurrences-back-button" />
      )}
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.heading}>
          Recorrências
        </Text>
        {desktopAction}
      </View>
      {query.isPending && (
        <Text style={styles.body}>Carregando recorrências…</Text>
      )}
      {query.isError && (
        <View style={styles.message}>
          <Text style={styles.body}>
            Não foi possível carregar as recorrências.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={opacity.pressed}
            style={styles.retry}
            onPress={() => void query.refetch()}
          >
            <Text style={styles.retryLabel}>Tentar novamente</Text>
          </TouchableOpacity>
        </View>
      )}
      {overview && (
        <View style={[styles.sections, wide && styles.columns]}>
          <View style={[styles.totalCard, wide && styles.totalColumn]}>
            <Text style={styles.totalLabel}>
              Comprometido em{" "}
              {formatMonthYear(new Date(overview.nextMonth + "-01T12:00:00"))}
            </Text>
            <Text style={styles.total}>{money(overview.nextMonthTotal)}</Text>
          </View>
          <View style={[styles.listCard, wide && styles.listColumn]}>
            {overview.items.length ? (
              <>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Próximas cobranças
                </Text>
                {overview.items.map((item) => (
                  <View key={item.transactionId} style={styles.row} accessible>
                    <View style={styles.rowInfo}>
                      <Text style={styles.name}>{item.name}</Text>
                      <Text style={styles.body}>
                        Vence em{" "}
                        {formatFullDate(
                          new Date(item.nextDueDate + "T12:00:00")
                        )}
                      </Text>
                    </View>
                    <Text style={styles.amount}>{money(item.amount)}</Text>
                  </View>
                ))}
              </>
            ) : (
              <>
                <Text style={styles.sectionTitle}>
                  Nenhuma despesa recorrente ativa
                </Text>
                <Text style={styles.body}>
                  Ao criar uma despesa em Novo lançamento, ative “Recorrência
                  mensal”.
                </Text>
              </>
            )}
          </View>
        </View>
      )}
    </ScreenContainer>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  content: {
    width: "100%",
    maxWidth: layout.maxWideWidth,
    alignSelf: "center",
    gap: spacing.s20,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  heading: { ...typography.headline, color: colors.text, flex: 1 },
  sections: { gap: spacing.s16 },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  totalCard: {
    backgroundColor: colors.primary,
    borderRadius: radii.button,
    padding: spacing.s20,
    gap: spacing.s6,
  },
  totalColumn: { flex: 2 },
  totalLabel: { ...typography.label, color: colors.textOnPrimaryMuted },
  total: {
    ...typography.headline,
    color: colors.textOnPrimary,
    fontVariant: ["tabular-nums"],
  },
  listCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.s16,
    gap: spacing.s12,
  },
  listColumn: { flex: 3 },
  sectionTitle: { ...typography.title, color: colors.text },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.s6,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: spacing.s12,
  },
  rowInfo: { flexBasis: 140, flexGrow: 1, flexShrink: 1, gap: spacing.s4 },
  name: { ...typography.button, color: colors.text },
  body: { ...typography.body, color: colors.textMuted },
  amount: {
    ...typography.button,
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  message: { gap: spacing.s6 },
  retry: {
    minHeight: controlHeight.target,
    alignSelf: "flex-start",
    justifyContent: "center",
  },
  retryLabel: { ...typography.label, color: colors.accent },
}));
