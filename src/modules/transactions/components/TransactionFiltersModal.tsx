import { type JSX, useState } from "react";
import { getSwitchTrackColors } from "../../../theme/colors";
import { ScrollView, Switch, TouchableOpacity, View } from "react-native";
import {
  type Category,
  type Owner,
  type InstallmentStatus,
  type TransactionType,
  type TransactionSortBy,
} from "../../../database";
import { TransactionSelect } from "./TransactionSelect";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";

export interface TransactionFiltersValue {
  type?: TransactionType;
  status?: InstallmentStatus;
  categoryId?: string;
  ownerId?: string;
  includeOverdue: boolean;
  sortBy: TransactionSortBy;
}

type TransactionFiltersModalProps = {
  visible: boolean;
  onClose: () => void;
  categories: Category[];
  owners: Owner[];
  value: TransactionFiltersValue;
  onApply: (next: TransactionFiltersValue) => void;
  onClear: () => void;
};

const SORT_OPTIONS: { value: TransactionSortBy; label: string }[] = [
  { value: "overdue_first", label: "Vencidas primeiro" },
  { value: "due_date", label: "Vencimento" },
  { value: "name", label: "Nome" },
];

export function TransactionFiltersModal({
  visible,
  onClose,
  categories,
  owners,
  value,
  onApply,
  onClear,
}: TransactionFiltersModalProps): JSX.Element {
  return (
    <ModalSheet
      visible={visible}
      onClose={onClose}
      title="Filtros"
      testID="transaction-filters-modal"
    >
      {visible ? (
        <TransactionFiltersContent
          categories={categories}
          owners={owners}
          value={value}
          onClose={onClose}
          onApply={onApply}
          onClear={onClear}
        />
      ) : null}
    </ModalSheet>
  );
}

function TransactionFiltersContent({
  onClose,
  categories,
  owners,
  value,
  onApply,
  onClear,
}: Omit<TransactionFiltersModalProps, "visible">): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const [draft, setDraft] = useState<TransactionFiltersValue>(value);

  const handleApply = (): void => {
    onApply(draft);
    onClose();
  };

  const handleClear = (): void => {
    onClear();
    onClose();
  };

  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TransactionSelect
          label="Tipo"
          testID="filter-type"
          options={[
            { id: "", name: "Todos" },
            { id: "INCOME", name: "Receitas" },
            { id: "EXPENSE", name: "Despesas" },
          ]}
          value={draft.type ?? ""}
          onChange={(id) =>
            setDraft({
              ...draft,
              type: id ? (id as TransactionType) : undefined,
            })
          }
        />
        <TransactionSelect
          label="Situação"
          testID="filter-status"
          options={[
            { id: "", name: "Todas" },
            { id: "PENDING", name: "Pendentes" },
            { id: "PAID", name: "Pagas" },
          ]}
          value={draft.status ?? ""}
          onChange={(id) =>
            setDraft({
              ...draft,
              status: id ? (id as InstallmentStatus) : undefined,
            })
          }
        />
        <TransactionSelect
          label="Ordenação"
          testID="filter-sort"
          options={SORT_OPTIONS.map(({ value, label }) => ({
            id: value,
            name: label,
          }))}
          value={draft.sortBy}
          onChange={(id) =>
            setDraft({ ...draft, sortBy: id as TransactionSortBy })
          }
        />
        <TransactionSelect
          label="Categoria"
          testID="filter-category"
          options={[
            { id: "", name: "Todas" },
            ...categories,
            { id: "uncategorized", name: "Sem categoria" },
          ]}
          value={draft.categoryId ?? ""}
          onChange={(id) => setDraft({ ...draft, categoryId: id || undefined })}
        />
        <TransactionSelect
          label="Responsável"
          testID="filter-owner"
          options={[
            { id: "", name: "Todos" },
            ...owners.map((owner) => ({
              ...owner,
              name: owner.isSelf ? "Você" : owner.name,
            })),
          ]}
          value={draft.ownerId ?? ""}
          onChange={(id) => setDraft({ ...draft, ownerId: id || undefined })}
        />
        <View style={styles.switchRow}>
          <Text style={styles.sectionTitle}>
            Incluir atrasadas de meses anteriores
          </Text>
          <Switch
            accessibilityLabel="Incluir atrasadas de meses anteriores"
            value={draft.includeOverdue}
            onValueChange={(nextValue) =>
              setDraft((current) => ({
                ...current,
                includeOverdue: nextValue,
              }))
            }
            trackColor={getSwitchTrackColors(colors)}
            thumbColor={colors.surface}
            testID="filter-include-overdue-switch"
          />
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          onPress={handleClear}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID="filters-clear-button"
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryButtonText}>Limpar filtros</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleApply}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          testID="filters-apply-button"
          style={styles.primaryButton}
        >
          <Text style={styles.primaryButtonText}>Aplicar</Text>
        </TouchableOpacity>
      </View>
    </>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  scroll: {
    maxHeight: 420,
  },
  scrollContent: {
    gap: spacing.s16,
    paddingBottom: spacing.s6,
  },
  sectionTitle: {
    ...typography.label,
    color: colors.text,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  footer: {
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
    paddingHorizontal: spacing.s12,
  },
  secondaryButtonText: {
    ...typography.label,
    color: colors.text,
  },
  primaryButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s12,
  },
  primaryButtonText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
}));
