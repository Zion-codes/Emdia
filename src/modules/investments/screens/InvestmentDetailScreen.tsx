import { useQuery } from "@tanstack/react-query";
import { type JSX, useState } from "react";
import { FlatList, Pressable, TouchableOpacity, View } from "react-native";
import {
  getInvestmentById,
  type Investment,
  type InvestmentContribution,
  listContributions,
} from "../../../database";
import { BackButton } from "../../../shared/components/BackButton";
import { CatalogAction } from "../../../shared/components/CatalogControls";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import { queryKeys } from "../../../shared/query/queryKeys";
import { createThemedStyles, useThemedStyles } from "../../../shared/theme";
import { normalizeSpokenMoney } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { layout } from "../../../theme/layout";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import { ContributionFormModal } from "../components/ContributionFormModal";
import { InvestmentFormModal } from "../components/InvestmentFormModal";
import {
  contributionsLabel,
  formatContributionDate,
  joinMeta,
} from "../utils/investmentHelpers";

type InvestmentDetailScreenProps = {
  investmentId: string;
  onBack: () => void;
};

type ContributionModalState = {
  visible: boolean;
  contribution: InvestmentContribution | null;
};

export function InvestmentDetailScreen({
  investmentId,
  onBack,
}: InvestmentDetailScreenProps): JSX.Element {
  const styles = useThemedStyles(themedStyles);
  const db = useDatabase();
  const money = useMoney();
  const [deleted, setDeleted] = useState(false);
  const [investmentModalVisible, setInvestmentModalVisible] = useState(false);
  const [contributionModal, setContributionModal] =
    useState<ContributionModalState>({ visible: false, contribution: null });

  const investmentQuery = useQuery<Investment | null>({
    queryKey: queryKeys.investments.detail(investmentId),
    queryFn: () => getInvestmentById(db, investmentId),
    enabled: !deleted,
  });
  const contributionsQuery = useQuery<InvestmentContribution[]>({
    queryKey: queryKeys.investments.contributions(investmentId),
    queryFn: () => listContributions(db, investmentId),
    enabled: !deleted && Boolean(investmentQuery.data),
  });

  const investment = investmentQuery.data;
  const contributions = contributionsQuery.data;
  const back = (
    <BackButton onPress={onBack} testID="investment-detail-back-button" />
  );

  const hasLoadError =
    (investmentQuery.isError && investmentQuery.data === undefined) ||
    (contributionsQuery.isError && contributionsQuery.data === undefined);

  if (hasLoadError) {
    return (
      <ScreenContainer
        testID="investment-detail"
        contentContainerStyle={styles.frame}
      >
        {back}
        <Text
          accessibilityRole="alert"
          style={styles.body}
          testID="investment-detail-error"
        >
          Não foi possível carregar o investimento.
        </Text>
        <TouchableOpacity
          onPress={() => {
            void investmentQuery.refetch();
            void contributionsQuery.refetch();
          }}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID="investment-detail-retry-button"
          style={styles.textButton}
        >
          <Text style={styles.textButtonLabel}>Tentar novamente</Text>
        </TouchableOpacity>
      </ScreenContainer>
    );
  }

  if (investment === null) {
    return (
      <ScreenContainer
        testID="investment-detail"
        contentContainerStyle={styles.frame}
      >
        {back}
        <Text style={styles.body} testID="investment-detail-not-found">
          Investimento não encontrado.
        </Text>
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID="investment-detail-not-found-back"
          style={styles.textButton}
        >
          <Text style={styles.textButtonLabel}>Voltar para investimentos</Text>
        </TouchableOpacity>
      </ScreenContainer>
    );
  }

  if (investment === undefined || contributions === undefined) {
    return (
      <ScreenContainer
        testID="investment-detail"
        contentContainerStyle={styles.frame}
      >
        {back}
        <Text
          accessibilityState={{ busy: true }}
          style={styles.body}
          testID="investment-detail-loading"
        >
          Carregando investimento…
        </Text>
      </ScreenContainer>
    );
  }

  const meta = joinMeta(investment.type, investment.institution);

  const renderContribution = ({
    item,
  }: {
    item: InvestmentContribution;
  }): JSX.Element => {
    const date = formatContributionDate(item.contributedAt);
    return (
      <Pressable
        onPress={() =>
          setContributionModal({ visible: true, contribution: item })
        }
        accessibilityRole="button"
        accessibilityLabel={normalizeSpokenMoney(
          `Aporte de ${money(item.amount)} em ${date}. Editar aporte.`
        )}
        testID={`contribution-row-${item.id}`}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      >
        <View style={styles.rowTop}>
          <Text style={styles.label}>{date}</Text>
          <Text style={styles.amount}>{money(item.amount)}</Text>
        </View>
        {item.notes ? (
          <Text numberOfLines={2} style={styles.meta}>
            {item.notes}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <ScreenContainer
      testID="investment-detail"
      contentContainerStyle={styles.frame}
    >
      <FlatList
        data={contributions}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={renderContribution}
        ListHeaderComponent={
          <View style={styles.section}>
            {back}
            <View>
              <Text accessibilityRole="header" style={styles.heading}>
                {investment.name}
              </Text>
              {meta ? <Text style={styles.body}>{meta}</Text> : null}
            </View>
            <View style={styles.editAction}>
              <CatalogAction
                label="Editar investimento"
                touch
                testID="investment-edit-button"
                onPress={() => setInvestmentModalVisible(true)}
              />
            </View>
            <View
              accessible
              accessibilityLabel={normalizeSpokenMoney(
                `Total investido ${money(investment.totalContributed)}. Saldo atual ${money(investment.currentBalance)}. ${contributionsLabel(investment.contributionsCount)}.`
              )}
              style={styles.summary}
              testID="investment-summary"
            >
              <Text style={styles.summaryCaption}>Total investido</Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={styles.total}
                testID="investment-total"
              >
                {money(investment.totalContributed)}
              </Text>
              <View style={styles.figures}>
                <View style={styles.figure}>
                  <Text style={styles.summaryCaption}>Saldo atual</Text>
                  <Text style={styles.summaryFigure}>
                    {money(investment.currentBalance)}
                  </Text>
                </View>
                <View style={styles.figure}>
                  <Text style={styles.summaryCaption}>Aportes</Text>
                  <Text style={styles.summaryFigure}>
                    {investment.contributionsCount}
                  </Text>
                </View>
              </View>
            </View>
            {investment.notes ? (
              <View style={styles.card} testID="investment-notes">
                <Text style={styles.label}>Observações</Text>
                <Text style={styles.body}>{investment.notes}</Text>
              </View>
            ) : null}
            <Text accessibilityRole="header" style={styles.subheading}>
              Aportes
            </Text>
            <TouchableOpacity
              onPress={() =>
                setContributionModal({ visible: true, contribution: null })
              }
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="contribution-add-button"
              style={styles.primaryButton}
            >
              <Text style={styles.primaryButtonText}>Registrar aporte</Text>
            </TouchableOpacity>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.card} testID="contributions-empty">
            <Text style={styles.label}>Nenhum aporte registrado</Text>
            <Text style={styles.body}>
              Registre cada valor que você colocou neste investimento para
              acompanhar o total investido.
            </Text>
          </View>
        }
      />
      <InvestmentFormModal
        visible={investmentModalVisible}
        investment={investment}
        onClose={() => setInvestmentModalVisible(false)}
        onDeleted={() => {
          setDeleted(true);
          onBack();
        }}
      />
      <ContributionFormModal
        visible={contributionModal.visible}
        investmentId={investmentId}
        contribution={contributionModal.contribution}
        onClose={() =>
          setContributionModal((current) => ({ ...current, visible: false }))
        }
      />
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
  meta: { ...typography.meta, color: colors.textMuted },
  editAction: { alignSelf: "flex-start" },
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
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.s16,
    gap: spacing.s4,
  },
  row: {
    minHeight: controlHeight.touch,
    backgroundColor: colors.surface,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.s16,
    gap: spacing.s4,
  },
  rowPressed: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s10,
  },
  amount: {
    ...typography.button,
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  primaryButton: {
    minHeight: controlHeight.touch,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s20,
  },
  primaryButtonText: { ...typography.label, color: colors.textOnPrimary },
  textButton: {
    minHeight: controlHeight.touch,
    alignSelf: "flex-start",
    justifyContent: "center",
  },
  textButtonLabel: { ...typography.label, color: colors.accent },
}));
