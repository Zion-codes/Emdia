import { useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import {
  capitalizeFirst,
  formatMonth,
  formatMonthYear,
  toMonthKey,
} from "../../../shared/utils/format";

type CategoryOption = { id: string; name: string };

export function homeMonthLabel(value: string): string {
  const [year, month] = value.split("-").map(Number);
  const date = new Date(year, month - 1, 1);
  return year === new Date().getFullYear()
    ? formatMonth(date)
    : formatMonthYear(date);
}

type HomeFiltersProps = {
  wide: boolean;
  month: string;
  months: string[];
  categories: CategoryOption[];
  categoryId: string | null;
  owners: CategoryOption[];
  ownerId: string | null;
  ownerLabel: string;
  onOwnerChange: (owner: string | null) => void;
  onMonthChange: (month: string) => void;
  onCategoryChange: (category: string | null) => void;
};

export function HomeFilters({
  wide,
  month,
  months,
  categories,
  categoryId,
  owners,
  ownerId,
  ownerLabel,
  onOwnerChange,
  onMonthChange,
  onCategoryChange,
}: HomeFiltersProps) {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const [selector, setSelector] = useState<
    "month" | "category" | "owner" | null
  >(null);
  const categoryName =
    categories.find((option) => option.id === categoryId)?.name ?? "Todas";
  const close = () => setSelector(null);
  const isMonth = selector === "month";
  const isOwner = selector === "owner";
  const choices = isMonth
    ? months.map((id) => ({ id, name: capitalizeFirst(homeMonthLabel(id)) }))
    : isOwner
      ? [{ id: null, name: "Todos" }, ...owners]
      : [{ id: null, name: "Todas" }, ...categories];
  const current = isMonth ? month : isOwner ? ownerId : categoryId;
  function choose(id: string | null) {
    if (isOwner) onOwnerChange(id);
    else if (isMonth) onMonthChange(id as string);
    else onCategoryChange(id);
    setSelector(null);
  }
  const monthTitle = `Contas de ${homeMonthLabel(month)}`;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${monthTitle}, trocar mês`}
        onPress={() => setSelector("month")}
        style={styles.month}
      >
        <Icon name="calendar-outline" size={18} color={colors.accent} />
        <Text style={styles.value} testID="current-month-label">
          {monthTitle}
        </Text>
        <Icon name="chevron-down" size={16} color={colors.accent} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Categoria: ${categoryName}`}
        onPress={() => setSelector("category")}
        style={[
          styles.category,
          wide && styles.wideCategory,
          categoryId !== null && styles.active,
        ]}
      >
        <View style={styles.name}>
          <Text style={styles.label}>Categoria</Text>
          <Text numberOfLines={1} style={styles.value}>
            {categoryName}
          </Text>
        </View>
        <Icon
          name="chevron-down"
          size={16}
          color={categoryId === null ? colors.placeholder : colors.accent}
        />
      </Pressable>
      {owners.length > 1 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Responsável: ${ownerLabel}`}
          onPress={() => setSelector("owner")}
          style={[
            styles.category,
            wide && styles.wideCategory,
            ownerId !== null && styles.active,
          ]}
        >
          <View style={styles.name}>
            <Text style={styles.label}>Responsável</Text>
            <Text numberOfLines={1} style={styles.value}>
              {ownerLabel}
            </Text>
          </View>
          <Icon
            name="chevron-down"
            size={16}
            color={ownerId === null ? colors.placeholder : colors.accent}
          />
        </Pressable>
      )}
      {selector !== null && (
        <Modal transparent animationType="fade" visible onRequestClose={close}>
          <View style={styles.overlay} accessibilityViewIsModal>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fechar seleção"
              onPress={close}
              style={styles.backdrop}
            />
            <View style={styles.dialog}>
              <Text accessibilityRole="header" style={styles.title}>
                {isMonth
                  ? "Escolha o mês"
                  : isOwner
                    ? "Responsável"
                    : "Categoria"}
              </Text>
              <ScrollView
                style={styles.list}
                keyboardShouldPersistTaps="handled"
              >
                {choices.map((choice) => {
                  const selected = choice.id === current;
                  return (
                    <Pressable
                      key={choice.id ?? "all"}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      accessibilityLabel={choice.name}
                      onPress={() => choose(choice.id)}
                      style={[styles.option, selected && styles.selected]}
                    >
                      <Text style={styles.optionText}>{choice.name}</Text>
                      {isMonth && choice.id === toMonthKey(new Date()) && (
                        <Text style={styles.current}>Mês atual</Text>
                      )}
                      {selected && (
                        <Icon
                          name="checkmark"
                          color={colors.accent}
                          size={18}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  month: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    marginTop: 20,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  category: {
    marginTop: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  wideCategory: { maxWidth: 360 },
  active: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  name: { flex: 1 },
  label: { fontSize: 11, color: colors.placeholder, marginBottom: 1 },
  value: { fontSize: 14, fontWeight: "600", color: colors.text },
  overlay: { flex: 1, justifyContent: "center", padding: 24 },
  backdrop: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.scrim,
  },
  dialog: {
    maxWidth: 480,
    width: "100%",
    maxHeight: "70%",
    padding: 16,
    alignSelf: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.text,
    marginBottom: 12,
  },
  list: { flexGrow: 0 },
  option: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 6,
    borderRadius: 12,
  },
  optionText: { flex: 1, fontSize: 15, color: colors.text },
  current: { color: colors.accent, fontSize: 12, fontWeight: "600" },
  selected: { backgroundColor: colors.accentMuted },
}));
