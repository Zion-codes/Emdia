import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { type ReactNode, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import type { TransactionListItem } from "../../../database";
import type { TabParamList } from "../../../navigation/types";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { toMonthKey } from "../../../shared/utils/format";
import { useProfile } from "../../../state/profile";
import { useIsWide } from "../../../theme/breakpoints";
import { layout } from "../../../theme/layout";
import { typography } from "../../../theme/tokens";
import { HomeBalance } from "../components/HomeBalance";
import { HomeBills } from "../components/HomeBills";
import { HomeExpenses } from "../components/HomeExpenses";
import { HomeGoal, HomeBudgets } from "../components/HomeGoalBudgets";
import { HomeFilters } from "../components/HomeFilters";
import { useHomeDashboard } from "../useHomeDashboard";

function headline(failed: boolean, overdue: number | undefined) {
  if (failed) return "Não foi possível carregar suas contas";
  if (overdue === undefined) return "Carregando suas contas";
  if (overdue === 0) return "Nenhuma conta atrasada, você está em dia";
  return overdue === 1
    ? "Você tem 1 conta atrasada"
    : `Você tem ${overdue} contas atrasadas`;
}

export function HomeScreen({ desktopAction }: { desktopAction?: ReactNode }) {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const navigation = useNavigation<NavigationProp<TabParamList>>();
  const { profile } = useProfile();
  const wide = useIsWide();
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState(() => toMonthKey(new Date()));
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<string | null>(null);
  const request = useRef(0);
  const query = useHomeDashboard(month, categoryId, ownerFilter);
  const data = query.data;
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
  const chart = data && (
    <HomeExpenses
      expenses={data.expenses}
      month={month}
      onSelect={setCategoryId}
      onCreate={create}
    />
  );
  const budgets = data && <HomeBudgets summary={data.summary} />;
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
        onOpen={open}
      />
      {categoryId === null && <HomeGoal summary={data.summary} month={month} />}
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
                Olá, {profile.name.trim().split(/\s+/)[0]}
              </Text>
              <Text style={styles.subtitle} testID="home-status">
                {headline(query.isError, data?.summary.overdueCount)}
              </Text>
            </View>
            {wide ? (
              desktopAction
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Novo lançamento"
                onPress={create}
                style={styles.add}
              >
                <Icon name="add" size={26} color={colors.textOnPrimary} />
              </Pressable>
            )}
          </View>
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
        </View>
        {data ? (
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
  add: {
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.primary,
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
  retry: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  retryLabel: { ...typography.label, color: colors.accent },
}));
