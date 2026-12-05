import { useQuery } from "@tanstack/react-query";
import { type JSX, useState } from "react";
import { Pressable, TouchableOpacity, View } from "react-native";
import { type Investment, listInvestments } from "../../../database";
import { BackButton } from "../../../shared/components/BackButton";
import { Icon } from "../../../shared/components/Icon";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import { queryKeys } from "../../../shared/query/queryKeys";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { normalizeSpokenMoney } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { useColumns } from "../../../theme/breakpoints";
import { layout } from "../../../theme/layout";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import { InvestmentFormModal } from "../components/InvestmentFormModal";
import {
  contributionsLabel,
  joinMeta,
  totalFontSize,
} from "../utils/investmentHelpers";

type InvestmentsScreenProps = {
  onBack?: () => void;
  onOpenInvestment: (investmentId: string) => void;
};

export function InvestmentsScreen({
  onBack,
  onOpenInvestment,
}: InvestmentsScreenProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const db = useDatabase();
  const money = useMoney();
  const { isHidden, toggle } = usePrivacy();
  const columns = Math.min(useColumns(), 2);
  const [formVisible, setFormVisible] = useState(false);

  const query = useQuery<Investment[]>({
    queryKey: queryKeys.investments.all(),
    queryFn: () => listInvestments(db),
  });
  const investments = query.data ?? [];
  const totalContributed = investments.reduce(
    (sum, item) => sum + item.totalContributed,
    0
  );
  const currentBalance = investments.reduce(
    (sum, item) => sum + item.currentBalance,
    0
  );
  const totalText = money(totalContributed);
  const balanceText = money(currentBalance);

  const openForm = (): void => setFormVisible(true);

  const renderItem = (item: Investment): JSX.Element => {
    const meta = joinMeta(item.type, item.institution);
    const invested =
      item.contributionsCount === 0
        ? contributionsLabel(0)
        : `Investido ${money(item.totalContributed)} · ${contributionsLabel(item.contributionsCount)}`;
    const spokenInvested =
      item.contributionsCount === 0
        ? contributionsLabel(0)
        : `Investido ${money(item.totalContributed)} em ${contributionsLabel(item.contributionsCount)}`;
    return (
      <Pressable
        key={item.id}
        onPress={() => onOpenInvestment(item.id)}
        accessibilityRole="button"
        accessibilityLabel={normalizeSpokenMoney(
          `${item.name}. Saldo atual ${money(item.currentBalance)}. ${spokenInvested}. Abrir detalhes.`
        )}
        testID={`investment-card-${item.id}`}
        style={({ pressed }) => [
          styles.card,
          columns === 2 ? styles.cardColumn : undefined,
          pressed && styles.cardPressed,
        ]}
      >
        <View style={styles.cardTop}>
          <Text style={styles.cardName}>{item.name}</Text>
          <View style={styles.cardBalance}>
            <Text style={styles.meta}>Saldo atual</Text>
            <Text style={styles.amount}>{money(item.currentBalance)}</Text>
          </View>
        </View>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
        <Text style={styles.meta}>{invested}</Text>
      </Pressable>
    );
  };

  return (
    <ScreenContainer
      scrollable
      testID="investments-screen"
      contentContainerStyle={styles.frame}
    >
      <View style={styles.container}>
        {onBack ? (
          <BackButton onPress={onBack} testID="investments-back-button" />
        ) : null}
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>
            Investimentos
          </Text>
          <TouchableOpacity
            onPress={openForm}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Novo investimento"
            testID="investments-add-button"
            style={styles.addButton}
          >
            <Icon name="add" size={22} color={colors.textOnPrimary} />
          </TouchableOpacity>
        </View>

        {query.isPending ? (
          <View
            style={styles.stateBox}
            accessibilityState={{ busy: true }}
            testID="investments-loading"
          >
            <Text style={styles.helper}>Carregando investimentos…</Text>
          </View>
        ) : query.isError && query.data === undefined ? (
          <View style={styles.stateBox} testID="investments-error">
            <Text accessibilityRole="alert" style={styles.errorText}>
              Não foi possível carregar seus investimentos.
            </Text>
            <TouchableOpacity
              onPress={() => {
                void query.refetch();
              }}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="investments-retry-button"
              style={styles.textButton}
            >
              <Text style={styles.textButtonLabel}>Tentar novamente</Text>
            </TouchableOpacity>
          </View>
        ) : investments.length === 0 ? (
          <View style={styles.stateBox} testID="investments-empty">
            <Icon
              name="trending-up-outline"
              size={32}
              color={colors.textMuted}
            />
            <Text style={styles.emptyTitle}>
              Nenhum investimento cadastrado
            </Text>
            <Text style={styles.helper}>
              Cadastre seus investimentos para acompanhar quanto você já aportou
              e o saldo de cada um.
            </Text>
            <TouchableOpacity
              onPress={openForm}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="investments-empty-add-button"
              style={styles.primaryButton}
            >
              <Text style={styles.primaryButtonText}>
                Cadastrar investimento
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.summary} testID="investments-summary">
              <View style={styles.summaryRow}>
                <View
                  accessible
                  accessibilityLabel={normalizeSpokenMoney(
                    `Total investido ${totalText}. Saldo atual ${balanceText}.`
                  )}
                  style={styles.summaryFigures}
                >
                  <Text style={styles.summaryCaption}>Total investido</Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.total,
                      { fontSize: totalFontSize(totalText) },
                    ]}
                    testID="investments-total"
                  >
                    {totalText}
                  </Text>
                  <Text style={styles.summaryCaption}>Saldo atual</Text>
                  <Text
                    style={styles.summaryFigure}
                    testID="investments-balance"
                  >
                    {balanceText}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    isHidden ? "Mostrar valores" : "Ocultar valores"
                  }
                  onPress={toggle}
                  testID="investments-privacy-toggle"
                  style={styles.privacyButton}
                >
                  <Icon
                    name={isHidden ? "eye-off-outline" : "eye-outline"}
                    size={20}
                    color={colors.textOnPrimaryMuted}
                  />
                </Pressable>
              </View>
            </View>
            <Text style={styles.helper}>
              Total investido soma os aportes registrados. Saldo atual é o valor
              que você informa em cada investimento.
            </Text>
            <View style={styles.list} testID="investments-list">
              {investments.map(renderItem)}
            </View>
          </>
        )}
      </View>

      <InvestmentFormModal
        visible={formVisible}
        investment={null}
        onClose={() => setFormVisible(false)}
      />
    </ScreenContainer>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  frame: {
    width: "100%",
    maxWidth: layout.maxWideWidth,
    alignSelf: "center",
  },
  container: { gap: spacing.s16 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  title: { ...typography.headline, color: colors.text, flexShrink: 1 },
  addButton: {
    flexShrink: 0,
    width: controlHeight.touch,
    height: controlHeight.touch,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  summary: {
    backgroundColor: colors.primary,
    borderRadius: radii.button,
    padding: spacing.s20,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  summaryFigures: { flex: 1, gap: spacing.s4 },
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
  privacyButton: {
    width: controlHeight.touch,
    height: controlHeight.touch,
    alignItems: "center",
    justifyContent: "center",
  },
  list: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s12 },
  card: {
    flexGrow: 1,
    flexBasis: "100%",
    minHeight: controlHeight.touch,
    backgroundColor: colors.surface,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.s16,
    gap: spacing.s4,
  },
  cardColumn: { flexGrow: 0, flexBasis: "48%" },
  cardPressed: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  cardTop: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.s6,
  },
  cardName: {
    ...typography.label,
    color: colors.text,
    flexGrow: 1,
    flexShrink: 1,
  },
  cardBalance: { alignItems: "flex-end" },
  amount: {
    ...typography.button,
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  meta: { ...typography.meta, color: colors.textMuted },
  stateBox: {
    alignItems: "center",
    gap: spacing.s10,
    padding: spacing.s20,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  emptyTitle: { ...typography.title, color: colors.text, textAlign: "center" },
  helper: { ...typography.body, color: colors.textMuted },
  errorText: { ...typography.body, color: colors.danger },
  textButton: {
    minHeight: controlHeight.touch,
    justifyContent: "center",
    paddingHorizontal: spacing.s12,
  },
  textButtonLabel: { ...typography.label, color: colors.accent },
  primaryButton: {
    minHeight: controlHeight.touch,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s20,
  },
  primaryButtonText: { ...typography.label, color: colors.textOnPrimary },
}));
