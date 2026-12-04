import { useIsWide } from "../../../theme/breakpoints";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type JSX, useState } from "react";
import {
  FlatList,
  Image,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  addMonthsToMonthKey,
  type Category,
  type Invoice,
  listCategories,
  listInvoices,
  listOwners,
  listTransactions,
  type Owner,
  type TransactionListItem,
} from "../../../database";
import type { DashboardTransactions } from "../../../navigation/types";
import { BackButton } from "../../../shared/components/BackButton";
import { Icon } from "../../../shared/components/Icon";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { toMonthKey } from "../../../shared/utils/format";
import { images } from "../../../theme/images";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import {
  PaymentModal,
  type PaymentModalMode,
} from "../components/PaymentModal";
import { TransactionActionsModal } from "../components/TransactionActionsModal";
import {
  TransactionFiltersModal,
  type TransactionFiltersValue,
} from "../components/TransactionFiltersModal";
import { TransactionFormModal } from "../components/TransactionFormModal";
import {
  formatDueDateLabel,
  formatMonthLabel,
  getTransactionStatusBadge,
} from "../utils/transactionHelpers";

const DEFAULT_FILTERS: TransactionFiltersValue = {
  includeOverdue: false,
  sortBy: "overdue_first",
};

export function TransactionsScreen({
  dashboard,
  creatingFromMenu = false,
  onCloseCreate,
  onOpenPurchase,
  onBack,
  showCreateButton = true,
}: {
  dashboard?: DashboardTransactions;
  creatingFromMenu?: boolean;
  onCloseCreate?: () => void;
  onOpenPurchase?: (transactionId: string) => void;
  onBack?: () => void;
  showCreateButton?: boolean;
}): JSX.Element {
  const wide = useIsWide();
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const db = useDatabase();
  const formatMoney = useMoney();
  const queryClient = useQueryClient();

  const [month, setMonth] = useState<string>(
    () => dashboard?.month ?? toMonthKey(new Date())
  );
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<TransactionFiltersValue>(() =>
    dashboard
      ? {
          ...DEFAULT_FILTERS,
          ownerId: dashboard.ownerId,
          categoryId: dashboard.categoryId ?? undefined,
          type: "EXPENSE",
          status: "PENDING",
        }
      : DEFAULT_FILTERS
  );

  const [filtersModalVisible, setFiltersModalVisible] = useState(false);
  const [formModalVisible, setFormModalVisible] = useState(false);
  const [editingItem, setEditingItem] = useState<TransactionListItem | null>(
    null
  );
  const [initialInstallmentId, setInitialInstallmentId] = useState(
    dashboard?.installmentId
  );
  const [actionsItem, setActionsItem] = useState<TransactionListItem | null>(
    null
  );
  const [paymentItem, setPaymentItem] = useState<TransactionListItem | null>(
    null
  );
  const [paymentMode, setPaymentMode] = useState<PaymentModalMode>("pay");

  const trimmedSearch = search.trim();

  const transactionsQuery = useQuery<TransactionListItem[]>({
    queryKey: [
      "transactions",
      month,
      trimmedSearch,
      filters.type,
      filters.status,
      filters.categoryId,
      filters.ownerId,
      filters.includeOverdue,
      filters.sortBy,
    ],
    queryFn: () =>
      listTransactions(db, {
        month,
        search: trimmedSearch || undefined,
        type: filters.type,
        status: filters.status,
        categoryId: filters.categoryId,
        ownerId: filters.ownerId,
        includeOverdue: filters.includeOverdue,
        sortBy: filters.sortBy,
      }),
  });

  const selectedItem =
    actionsItem ??
    transactionsQuery.data?.find(
      (item) => item.installmentId === initialInstallmentId
    ) ??
    null;
  const closeActions = (): void => {
    setInitialInstallmentId(undefined);
    setActionsItem(null);
  };

  const categoriesQuery = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => listCategories(db),
  });

  const ownersQuery = useQuery<Owner[]>({
    queryKey: ["owners"],
    queryFn: () => listOwners(db),
  });

  const invoicesQuery = useQuery<Invoice[]>({
    queryKey: ["invoices"],
    queryFn: () => listInvoices(db),
  });

  const invalidateAll = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["transactions"] });
    void queryClient.invalidateQueries({ queryKey: ["monthly-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["invoices"] });
    void queryClient.invalidateQueries({ queryKey: ["invoice-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["categories"] });
  };

  const owner = ownersQuery.data?.find(
    (option) => option.id === filters.ownerId
  );
  const activeFilters = [
    {
      key: "type",
      label:
        filters.type && (filters.type === "INCOME" ? "Receitas" : "Despesas"),
    },
    {
      key: "status",
      label:
        filters.status && (filters.status === "PAID" ? "Pagas" : "Pendentes"),
    },
    {
      key: "categoryId",
      label:
        filters.categoryId &&
        (filters.categoryId === "uncategorized"
          ? "Sem categoria"
          : (categoriesQuery.data?.find((c) => c.id === filters.categoryId)
              ?.name ?? "Categoria")),
    },
    {
      key: "ownerId",
      label:
        filters.ownerId &&
        (owner?.isSelf ? "Você" : (owner?.name ?? "Responsável")),
    },
    {
      key: "includeOverdue",
      label: filters.includeOverdue && "Atrasadas anteriores",
    },
    {
      key: "sortBy",
      label:
        filters.sortBy !== "overdue_first" &&
        (filters.sortBy === "name" ? "Nome" : "Vencimento"),
    },
  ] as const;
  const visibleFilters = activeFilters.filter((filter) => filter.label);
  const activeFiltersCount = visibleFilters.length;
  const hasActiveCriteria = Boolean(trimmedSearch) || activeFiltersCount > 0;
  const handleClearAllCriteria = (): void => {
    setSearch("");
    setFilters(DEFAULT_FILTERS);
  };

  const handleOpenCreate = (): void => {
    setEditingItem(null);
    setFormModalVisible(true);
  };

  const handleOpenEdit = (item: TransactionListItem): void => {
    closeActions();
    setEditingItem(item);
    setFormModalVisible(true);
  };

  const handleOpenPay = (item: TransactionListItem): void => {
    closeActions();
    setPaymentMode("pay");
    setPaymentItem(item);
  };

  const handleOpenRevert = (item: TransactionListItem): void => {
    closeActions();
    setPaymentMode("revert");
    setPaymentItem(item);
  };

  const renderTransactionItem = ({
    item,
  }: {
    item: TransactionListItem;
  }): JSX.Element => {
    const paid = item.status === "PAID";
    const income = item.type === "INCOME";
    const badge = getTransactionStatusBadge(item);
    const tone = badge.tone === "muted" ? colors.textMuted : colors[badge.tone];
    const progress = item.recurrence
      ? "Recorrente"
      : item.installmentsCount > 1
        ? `${item.number}/${item.installmentsCount}`
        : "À vista";
    return (
      <View style={[styles.card, item.isOverdue && !paid && styles.overdue]}>
        {item.isProjected ? (
          <View style={styles.toggle}>
            <Icon
              name={income ? "arrow-down" : "arrow-up"}
              color={income ? colors.income : colors.expense}
              size={20}
            />
          </View>
        ) : (
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked: paid }}
            accessibilityLabel={`${paid ? "Estornar" : "Quitar"} ${item.name}`}
            style={[styles.toggle, paid && styles.settledToggle]}
            onPress={() =>
              paid ? handleOpenRevert(item) : handleOpenPay(item)
            }
          >
            <Icon
              name={paid ? "checkmark" : "ellipse-outline"}
              color={paid ? colors.success : colors.textMuted}
              size={24}
            />
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={() => setActionsItem(item)}
          accessibilityRole="button"
          testID={`transaction-item-${item.installmentId}`}
          style={styles.details}
        >
          <View style={styles.info}>
            <Text numberOfLines={2} style={styles.itemName}>
              {item.name}
            </Text>
            <Text style={styles.metaText}>
              {[progress, formatDueDateLabel(item.dueDate), item.invoiceName]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
          <View style={styles.values}>
            <Text
              testID={`transaction-amount-${item.installmentId}`}
              style={[
                styles.itemName,
                { color: income ? colors.income : colors.expense },
              ]}
            >
              {income ? "+ " : "− "}
              {formatMoney(item.amount)}
            </Text>
            {(paid ||
              item.isOverdue ||
              item.isProjected ||
              item.paidAmount > 0) && (
              <Text style={[styles.metaText, { color: tone }]}>
                {badge.label}
              </Text>
            )}
            {!paid && !item.isProjected && item.paidAmount > 0 && (
              <Text style={styles.metaText}>
                Falta {formatMoney(item.remainingAmount)}
              </Text>
            )}
          </View>
        </TouchableOpacity>
      </View>
    );
  };

  const items = transactionsQuery.data ?? [];

  return (
    <ScreenContainer testID="transactions-screen">
      <View style={styles.container}>
        {onBack && (
          <BackButton onPress={onBack} testID="transactions-back-button" />
        )}
        <View style={styles.headerRow}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.headerTitle}>
              Transações
            </Text>
            <Text style={styles.subtitle}>
              Parcelas do mês e pendências anteriores
            </Text>
          </View>
          {showCreateButton && (
            <TouchableOpacity
              onPress={handleOpenCreate}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel="Novo lançamento"
              testID="add-transaction-button"
              style={[styles.addButton, wide && styles.wideAddButton]}
            >
              <Icon name="add" size={22} color={colors.accent} />
              {wide && <Text style={styles.addLabel}>Novo lançamento</Text>}
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.monthSelector}>
          <TouchableOpacity
            onPress={() =>
              setMonth((current) => addMonthsToMonthKey(current, -1))
            }
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Mês anterior"
            testID="prev-month-button"
            style={styles.monthButton}
          >
            <Icon name="chevron-back" size={20} color={colors.text} />
          </TouchableOpacity>

          <Text style={styles.monthLabel} testID="current-month-label">
            {formatMonthLabel(month)}
          </Text>

          <TouchableOpacity
            onPress={() =>
              setMonth((current) => addMonthsToMonthKey(current, 1))
            }
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Próximo mês"
            testID="next-month-button"
            style={styles.monthButton}
          >
            <Icon name="chevron-forward" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.searchRow}>
          <View style={styles.searchInputWrap}>
            <Icon name="search" size={18} color={colors.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              accessibilityLabel="Buscar por nome"
              placeholder="Buscar por nome"
              placeholderTextColor={colors.placeholder}
              maxLength={120}
              testID="transactions-search-input"
              style={styles.searchInput}
            />
            {search.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearch("")}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Limpar busca"
                testID="transactions-search-clear"
              >
                <Icon name="close" size={18} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>

          <TouchableOpacity
            onPress={() => setFiltersModalVisible(true)}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Filtros"
            testID="transactions-filters-button"
            style={[
              styles.filtersButton,
              activeFiltersCount > 0 ? styles.filtersButtonActive : null,
            ]}
          >
            <Icon
              name="options-outline"
              size={20}
              color={activeFiltersCount > 0 ? colors.accent : colors.text}
            />
            {activeFiltersCount > 0 ? (
              <View style={styles.filterCountBadge}>
                <Text style={styles.filterCountText}>{activeFiltersCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>

        {activeFiltersCount > 0 && (
          <View style={styles.chipRow}>
            {visibleFilters.map(({ key, label }) => (
              <TouchableOpacity
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`Remover filtro ${label}`}
                onPress={() =>
                  setFilters((current) => ({
                    ...current,
                    [key]: DEFAULT_FILTERS[key],
                  }))
                }
                style={styles.chip}
              >
                <Text style={styles.chipText}>{label}</Text>
                <Icon name="close" size={14} color={colors.accent} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {transactionsQuery.isLoading ? (
          <View style={styles.stateCard} testID="transactions-loading">
            <Text style={styles.helperText}>Carregando transações...</Text>
          </View>
        ) : transactionsQuery.isError ? (
          <View style={styles.stateCard} testID="transactions-error">
            <Text style={styles.errorText}>
              Não foi possível carregar as transações.
            </Text>
            <TouchableOpacity
              onPress={() => {
                void transactionsQuery.refetch();
              }}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="transactions-retry-button"
              style={styles.retryButton}
            >
              <Text style={styles.retryButtonText}>Tentar novamente</Text>
            </TouchableOpacity>
          </View>
        ) : items.length === 0 ? (
          <View style={styles.stateCard} testID="transactions-empty">
            <Image
              accessible={false}
              source={images.empty.installments}
              resizeMode="contain"
              style={styles.illustration}
            />
            <Text style={styles.helperText}>
              {hasActiveCriteria
                ? "Nenhuma transação corresponde à busca ou aos filtros neste mês."
                : "Nenhuma transação neste mês. Cadastre a primeira para acompanhar o vencimento."}
            </Text>
            {hasActiveCriteria ? (
              <TouchableOpacity
                onPress={handleClearAllCriteria}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                testID="transactions-empty-clear-button"
                style={styles.retryButton}
              >
                <Text style={styles.retryButtonText}>
                  {trimmedSearch ? "Limpar busca e filtros" : "Limpar filtros"}
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={handleOpenCreate}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                testID="transactions-empty-add-button"
                style={styles.retryButton}
              >
                <Text style={styles.retryButtonText}>Novo lançamento</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => item.installmentId}
            renderItem={renderTransactionItem}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            testID="transactions-list"
          />
        )}
      </View>

      <TransactionFiltersModal
        visible={filtersModalVisible}
        onClose={() => setFiltersModalVisible(false)}
        categories={categoriesQuery.data ?? []}
        owners={ownersQuery.data ?? []}
        value={filters}
        onApply={setFilters}
        onClear={() => setFilters(DEFAULT_FILTERS)}
      />

      <TransactionFormModal
        visible={formModalVisible || creatingFromMenu}
        onClose={() => {
          setFormModalVisible(false);
          if (creatingFromMenu) onCloseCreate?.();
        }}
        onSuccess={invalidateAll}
        editingItem={creatingFromMenu ? null : editingItem}
        categories={categoriesQuery.data ?? []}
        owners={ownersQuery.data ?? []}
        invoices={invoicesQuery.data ?? []}
      />

      <TransactionActionsModal
        visible={selectedItem !== null}
        item={selectedItem}
        onClose={closeActions}
        onPay={handleOpenPay}
        onOpenPurchase={
          onOpenPurchase &&
          ((item) => {
            closeActions();
            onOpenPurchase(item.transactionId);
          })
        }
        onRevert={handleOpenRevert}
        onEdit={handleOpenEdit}
        onMutated={invalidateAll}
      />

      <PaymentModal
        visible={paymentItem !== null}
        item={paymentItem}
        mode={paymentMode}
        onClose={() => setPaymentItem(null)}
        onSuccess={invalidateAll}
      />
    </ScreenContainer>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  container: {
    flex: 1,
    gap: spacing.s12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  headerTitle: {
    ...typography.headline,
    color: colors.text,
  },
  heading: { flex: 1 },
  subtitle: { ...typography.body, color: colors.textMuted, marginTop: 2 },
  addButton: {
    minWidth: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  wideAddButton: {
    flexDirection: "row",
    gap: spacing.s6,
    paddingHorizontal: spacing.s16,
  },
  addLabel: { ...typography.label, color: colors.accent },
  monthSelector: {
    marginTop: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.control,
    paddingHorizontal: spacing.s10,
    minHeight: controlHeight.target,
  },
  monthButton: {
    backgroundColor: colors.background,
    borderRadius: 12,
    width: controlHeight.target,
    height: controlHeight.target,
    alignItems: "center",
    justifyContent: "center",
  },
  monthLabel: {
    ...typography.label,
    color: colors.text,
  },
  searchRow: {
    flexDirection: "row",
    gap: spacing.s10,
    alignItems: "center",
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s6,
    minHeight: controlHeight.input,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s12,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    ...typography.body,
  },
  filtersButton: {
    width: controlHeight.input,
    height: controlHeight.input,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  filtersButtonActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  filterCountBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  filterCountText: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.textOnPrimary,
  },
  illustration: { width: 120, height: 96 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s6 },
  chip: {
    maxWidth: "100%",
    minHeight: controlHeight.target,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s6,
    paddingHorizontal: spacing.s12,
    borderRadius: radii.pill,
    backgroundColor: colors.accentMuted,
  },
  chipText: { flexShrink: 1, ...typography.meta, color: colors.accent },
  listContent: { gap: spacing.s10, paddingBottom: spacing.s16 },
  card: {
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.control,
    paddingHorizontal: spacing.s12,
  },
  overdue: { borderColor: colors.danger },
  settledToggle: {
    backgroundColor: colors.successMuted,
    borderColor: colors.success,
  },
  toggle: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 12,
    width: controlHeight.target,
    minHeight: controlHeight.target,
    alignItems: "center",
    justifyContent: "center",
  },
  details: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s6,
    minHeight: 44,
    flexWrap: "wrap",
  },
  info: { flexGrow: 1, flexShrink: 1, flexBasis: 128, gap: 2 },
  values: { marginLeft: "auto", alignItems: "flex-end", gap: spacing.s4 },
  itemName: { ...typography.label, fontSize: 15, color: colors.text },
  metaText: {
    ...typography.meta,
    color: colors.textMuted,
  },
  stateCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.control,
    padding: spacing.s20,
    alignItems: "center",
    gap: spacing.s12,
  },
  helperText: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: "center",
  },
  errorText: {
    ...typography.body,
    color: colors.danger,
    textAlign: "center",
  },
  retryButton: {
    paddingHorizontal: spacing.s16,
    minHeight: controlHeight.target,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  retryButtonText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
}));
