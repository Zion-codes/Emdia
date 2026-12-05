import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { type ReactNode, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import {
  DEFAULT_SELF_OWNER_NAME,
  type TransactionListItem,
} from "../../../database";
import type { TabParamList } from "../../../navigation/types";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Icon, type IconName } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { formatMonth, toMonthKey } from "../../../shared/utils/format";
import { useProfile } from "../../../state/profile";
import { useIsWide } from "../../../theme/breakpoints";
import { layout } from "../../../theme/layout";
import {
  controlHeight,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import { HomeBalance } from "../components/HomeBalance";
import { HomeBills } from "../components/HomeBills";
import { HomeExpenses } from "../components/HomeExpenses";
import { HomeGoal, HomeBudgets } from "../components/HomeGoalBudgets";
import { HomeFilters } from "../components/HomeFilters";
import { HomeFirstUse } from "../components/HomeFirstUse";
import { useHomeDashboard } from "../useHomeDashboard";

function headline(
  failed: boolean,
  data:
    | {
        overdue: number;
        hasEntries: boolean;
        firstUse: boolean;
        isCurrentMonth: boolean;
        monthName: string;
      }
    | undefined
) {
  if (failed) return "Não foi possível carregar suas contas";
  if (data === undefined) return "Carregando suas contas";
  if (data.firstUse) return "Vamos organizar suas contas";
  const overdue = data.overdue;
  if (overdue === 0) {
    if (!data.hasEntries) return "Nenhum lançamento neste mês";
    return data.isCurrentMonth
      ? "Nenhuma conta atrasada, você está em dia"
      : `Nenhuma conta atrasada em ${data.monthName}`;
  }
  if (!data.isCurrentMonth) {
    return overdue === 1
      ? `1 conta atrasada em ${data.monthName}`
      : `${overdue} contas atrasadas em ${data.monthName}`;
  }
  return overdue === 1
    ? "Você tem 1 conta atrasada"
    : `Você tem ${overdue} contas atrasadas`;
}

function goalFilterNotice(
  hasCategoryFilter: boolean,
  hasOwnerFilter: boolean
): string | null {
  if (hasCategoryFilter && hasOwnerFilter) {
    return "Meta de gastos oculta enquanto há filtros ativos. Selecione Todas as categorias e Todos os responsáveis para acompanhar a meta mensal.";
  }
  if (hasCategoryFilter) {
    return "Meta de gastos oculta enquanto o filtro de categoria está ativo. Selecione Todas para acompanhar a meta mensal.";
  }
  if (hasOwnerFilter) {
    return "Meta de gastos oculta enquanto o filtro de responsável está ativo. Selecione Todos para acompanhar a meta mensal.";
  }
  return null;
}

const mobileShortcuts: {
  route: "Transactions" | "Invoices" | "Recurrences" | "Investments";
  label: string;
  icon: IconName;
  testID: string;
}[] = [
  {
    route: "Transactions",
    label: "Transações",
    icon: "receipt-outline",
    testID: "home-shortcut-transactions",
  },
  {
    route: "Invoices",
    label: "Faturas",
    icon: "card-outline",
    testID: "home-shortcut-invoices",
  },
  {
    route: "Recurrences",
    label: "Recorrências",
    icon: "repeat",
    testID: "home-shortcut-recurrences",
  },
  {
    route: "Investments",
    label: "Investimentos",
    icon: "trending-up-outline",
    testID: "home-shortcut-investments",
  },
];

export function HomeScreen({ desktopAction }: { desktopAction?: ReactNode }) {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const navigation = useNavigation<NavigationProp<TabParamList>>();
  const { profile } = useProfile();
  const wide = useIsWide();
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale > 1.3;
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState(() => toMonthKey(new Date()));
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<string | null>(null);
  const request = useRef(0);
  const query = useHomeDashboard(month, categoryId, ownerFilter);
  const data = query.data;
  const isCurrentMonth = month === toMonthKey(new Date());
  const monthName = formatMonth(new Date(month + "-01T12:00:00"));
  const firstUse = data !== undefined && !data.firstUse.hasTransaction;
  const firstName = profile.name.trim().split(/\s+/)[0];
  const greeting =
    firstName === DEFAULT_SELF_OWNER_NAME ? "Olá" : "Olá, " + firstName;
  const refresh = () => {
    void query.refetch();
  };
  const create = () => navigation.navigate("Transactions", { create: true });
  const open = (item?: TransactionListItem) =>
    navigation.navigate("Transactions", {
      dashboard: {
        month,
        categoryId,
        ownerId: data?.ownerId,
        installmentId: item?.installmentId,
        request: ++request.current,
      },
    });
  const steps = data && [
    {
      id: "name" as const,
      title: "Defina seu nome",
      done: profile.name.trim() !== DEFAULT_SELF_OWNER_NAME,
      onPress: () => navigation.navigate("Settings"),
    },
    {
      id: "category" as const,
      title: "Crie sua primeira categoria",
      done: data.firstUse.hasCategory,
      onPress: () => navigation.navigate("Categories", { create: true }),
    },
    {
      id: "transaction" as const,
      title: "Registre seu primeiro lançamento",
      done: data.firstUse.hasTransaction,
      onPress: create,
    },
    {
      id: "card" as const,
      title: "Adicione um cartão",
      done: data.firstUse.hasInvoice,
      optional: true,
      onPress: () => navigation.navigate("Invoices", { create: true }),
    },
  ];
  const chart = data && (
    <HomeExpenses
      expenses={data.expenses}
      month={month}
      onSelect={setCategoryId}
      onCreate={create}
    />
  );
  const budgets = data && <HomeBudgets summary={data.summary} />;
  const notice =
    data && goalFilterNotice(categoryId !== null, data.ownerId !== undefined);
  const primary = data && (
    <>
      <HomeBalance
        summary={data.summary}
        month={month}
        ownerLabel={data.ownerLabel}
      />
      <HomeBills
        bills={data.bills}
        month={month}
        ownerLabel={data.ownerLabel}
        hasPreviousMonthsOverdue={data.summary.previousMonthsOverdueCount > 0}
        onOpen={open}
      />
      {notice ? (
        <View style={styles.message}>
          <Text
            testID="home-goal-filter-notice"
            accessible
            accessibilityRole="text"
            style={styles.notice}
          >
            {notice}
          </Text>
        </View>
      ) : (
        <HomeGoal summary={data.summary} month={month} />
      )}
    </>
  );
  const categories = data?.categories ?? [];
  const showUncategorized =
    categoryId === "uncategorized" ||
    data?.expenses.some((option) => option.id === "uncategorized");
  return (
    <ScreenContainer
      testID="home-screen"
      contentContainerStyle={[
        styles.frame,
        wide && [
          styles.wideFrame,
          { paddingBottom: insets.bottom + layout.boardGap },
        ],
      ]}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={refresh}
            tintColor={colors.accent}
          />
        }
        contentContainerStyle={[styles.scroll, wide && styles.wideScroll]}
      >
        <View>
          <View style={styles.header}>
            <View style={styles.heading}>
              <Text
                accessibilityRole="header"
                style={styles.title}
                testID="home-greeting"
              >
                {greeting}
              </Text>
              <Text style={styles.subtitle} testID="home-status">
                {headline(
                  query.isError,
                  data && {
                    overdue:
                      data.summary.overdueCount +
                      data.summary.previousMonthsOverdueCount,
                    hasEntries:
                      data.summary.totals.incomeTotal > 0 ||
                      data.summary.totals.expenseTotal > 0,
                    firstUse,
                    isCurrentMonth,
                    monthName,
                  }
                )}
              </Text>
            </View>
            {desktopAction}
          </View>
          {!wide && (
            <View style={styles.shortcuts} testID="home-shortcuts">
              {mobileShortcuts.map((shortcut) => (
                <Pressable
                  key={shortcut.route}
                  accessibilityRole="button"
                  accessibilityLabel={shortcut.label}
                  testID={shortcut.testID}
                  onPress={() =>
                    shortcut.route === "Transactions"
                      ? navigation.navigate("Transactions", {
                          create: false,
                          dashboard: undefined,
                        })
                      : navigation.navigate(shortcut.route)
                  }
                  style={({ pressed }) => [
                    styles.shortcut,
                    largeText && styles.shortcutFull,
                    pressed && styles.shortcutPressed,
                  ]}
                >
                  <Icon name={shortcut.icon} size={18} color={colors.accent} />
                  <Text
                    numberOfLines={largeText ? 2 : 1}
                    style={styles.shortcutLabel}
                  >
                    {shortcut.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          {!firstUse && (
            <HomeFilters
              wide={wide}
              month={month}
              months={data?.months ?? [month]}
              categories={
                showUncategorized
                  ? [
                      ...categories,
                      { id: "uncategorized", name: "Sem categoria" },
                    ]
                  : categories
              }
              categoryId={categoryId}
              owners={data?.owners ?? []}
              ownerId={data?.ownerId ?? null}
              ownerLabel={data?.ownerLabel ?? "Todos"}
              onOwnerChange={setOwnerFilter}
              onMonthChange={setMonth}
              onCategoryChange={setCategoryId}
            />
          )}
        </View>
        {data && firstUse ? (
          <View testID="home-summary" style={styles.column}>
            <HomeFirstUse steps={steps!} />
          </View>
        ) : data ? (
          <View
            testID="home-summary"
            style={wide ? styles.board : styles.column}
          >
            {wide ? (
              <>
                <View style={styles.boardColumn}>
                  {primary}
                  {budgets}
                </View>
                <View style={styles.boardColumn}>{chart}</View>
              </>
            ) : (
              <>
                {primary}
                {chart}
                {budgets}
              </>
            )}
          </View>
        ) : query.isError ? (
          <View style={styles.message} testID="home-error">
            <Text style={styles.subtitle}>
              Não foi possível carregar o resumo financeiro.
            </Text>
            <Pressable
              accessibilityRole="button"
              testID="home-retry-button"
              onPress={refresh}
              style={styles.retry}
            >
              <Text style={styles.retryLabel}>Tentar novamente</Text>
            </Pressable>
          </View>
        ) : (
          <Text testID="home-loading" style={styles.subtitle}>
            Carregando resumo do mês...
          </Text>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}
const themedStyles = createThemedStyles((colors) => ({
  frame: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
    paddingTop: 16,
  },
  wideFrame: { maxWidth: layout.maxBoardWidth },
  scroll: { gap: 12, paddingBottom: 8 },
  wideScroll: { gap: layout.boardGap, paddingBottom: 24 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  heading: { flex: 1 },
  title: { ...typography.headline, color: colors.text },
  subtitle: { ...typography.body, color: colors.textMuted, marginTop: 4 },
  shortcuts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.s10,
    marginTop: spacing.s10,
  },
  shortcut: {
    flexGrow: 1,
    flexBasis: "45%",
    minHeight: controlHeight.touch,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: spacing.s10,
    paddingVertical: spacing.s6,
    paddingHorizontal: spacing.s12,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  shortcutFull: { flexBasis: "100%" },
  shortcutPressed: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  shortcutLabel: {
    ...typography.label,
    flexShrink: 1,
    color: colors.text,
  },
  column: { gap: 12 },
  board: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: layout.boardGap,
  },
  boardColumn: { flex: 1, minWidth: 0, gap: layout.boardGap },
  message: {
    padding: 16,
    borderWidth: 1,
    borderRadius: 18,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  notice: { ...typography.body, color: colors.textMuted },
  retry: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  retryLabel: { ...typography.label, color: colors.accent },
}));
