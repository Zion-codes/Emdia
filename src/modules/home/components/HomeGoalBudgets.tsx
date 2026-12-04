import { useQueryClient } from "@tanstack/react-query";
import { invalidateFinance } from "../../../shared/query/invalidateFinance";
import { useState } from "react";
import { Pressable, TouchableOpacity, View } from "react-native";
import {
  removeGoalFromMonth,
  setGoalForMonth,
  type MonthlySummary,
} from "../../../database";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import {
  formatAmountInput,
  formatMonthYear,
  INVALID_AMOUNT_FORMAT_MESSAGE,
  parseAmount,
} from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";

function Progress({ percent }: { percent: number }) {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const color =
    percent >= 100
      ? colors.danger
      : percent >= 80
        ? colors.warning
        : colors.accent;
  return (
    <View style={styles.track}>
      <View
        style={{
          height: 6,
          width: `${Math.min(percent, 100)}%`,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export function HomeGoal({
  summary,
  month,
}: {
  summary: MonthlySummary;
  month: string;
}) {
  const styles = useThemedStyles(themedStyles);
  const { isHidden } = usePrivacy();
  const money = useMoney();
  const [editing, setEditing] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const db = useDatabase();
  const client = useQueryClient();
  const goal = summary.goalAmount;
  const spent = summary.totals.expenseTotal;
  const percent = goal && goal > 0 ? Math.round((100 * spent) / goal) : 0;
  const [year, monthNumber] = month.split("-").map(Number);
  const monthLabel = formatMonthYear(new Date(year, monthNumber - 1, 1));
  const open = () => {
    setAmount(goal && !isHidden ? formatAmountInput(goal) : "");
    setError("");
    setConfirmingRemove(false);
    setEditing(true);
  };
  const close = () => {
    if (saving) return;
    setConfirmingRemove(false);
    setEditing(false);
  };
  const save = async () => {
    const parsed = parseAmount(amount);
    if (!Number.isFinite(parsed)) {
      setError(INVALID_AMOUNT_FORMAT_MESSAGE);
      return;
    }

    if (parsed <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }
    setSaving(true);
    try {
      await setGoalForMonth(db, month, parsed);
      await invalidateFinance(client);
      setConfirmingRemove(false);
      setEditing(false);
    } catch {
      setError("Não foi possível salvar a meta. Tente novamente.");
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    setSaving(true);
    setError("");
    try {
      await removeGoalFromMonth(db, month);
      await invalidateFinance(client);
      setConfirmingRemove(false);
      setEditing(false);
    } catch {
      setError("Não foi possível remover a meta. Tente novamente.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          goal ? "Editar meta de gastos" : "Definir meta de gastos"
        }
        onPress={open}
        style={styles.card}
        testID="home-goal-card"
      >
        <View style={[styles.row, styles.goalHeader]}>
          <Text style={styles.title}>Meta de gastos</Text>
          {!goal ? (
            <Text style={styles.action}>Definir</Text>
          ) : (
            !isHidden && (
              <Text
                style={[
                  styles.percent,
                  percent >= 100 ? styles.over : percent >= 80 && styles.close,
                ]}
              >
                {percent}%
              </Text>
            )
          )}
        </View>
        {goal ? (
          <>
            {!isHidden && <Progress percent={percent} />}
            <Text
              style={[styles.hint, styles.goalHint]}
              testID="home-goal-progress"
            >
              {spent > goal
                ? `${money(spent - goal)} acima da meta de ${money(goal)}`
                : `${money(spent)} de ${money(goal)} · restam ${money(goal - spent)}`}
            </Text>
          </>
        ) : (
          <Text style={[styles.hint, styles.goalHint]} testID="home-goal-empty">
            Diga quanto você quer gastar no máximo por mês e acompanhe por aqui
          </Text>
        )}
      </Pressable>
      <ModalSheet visible={editing} title="Meta de gastos" onClose={close}>
        {confirmingRemove ? (
          <View style={styles.confirmBox} testID="home-goal-remove-confirm-box">
            <Text style={styles.confirmText}>
              Remover a meta a partir de {monthLabel}? Os meses seguintes também
              ficarão sem meta. Meses anteriores não mudam.
            </Text>
            {!!error && (
              <Text accessibilityRole="alert" style={styles.over}>
                {error}
              </Text>
            )}
            <View style={styles.confirmActions}>
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={opacity.pressed}
                disabled={saving}
                onPress={() => {
                  setConfirmingRemove(false);
                  setError("");
                }}
                style={styles.secondaryButton}
                testID="home-goal-cancel-remove-button"
              >
                <Text style={styles.secondaryButtonText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={opacity.pressed}
                disabled={saving}
                onPress={remove}
                style={styles.dangerButton}
                testID="home-goal-confirm-remove-button"
              >
                <Text style={styles.dangerButtonText}>Remover</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
            <Text style={styles.hint}>
              Quanto você quer gastar no máximo por mês. Vale de {monthLabel} em
              diante, até você mudar.
            </Text>
            <MoneyInput
              accessibilityLabel="Valor da meta"
              value={amount}
              onChangeValue={setAmount}
              testID="home-goal-input"
            />
            {!!error && (
              <Text accessibilityRole="alert" style={styles.over}>
                {error}
              </Text>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={saving}
              onPress={save}
              style={styles.save}
            >
              <Text style={styles.saveLabel}>Salvar meta</Text>
            </Pressable>
            {goal ? (
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={opacity.pressed}
                disabled={saving}
                onPress={() => {
                  setError("");
                  setConfirmingRemove(true);
                }}
                style={styles.dangerOutlineButton}
                testID="home-goal-remove-button"
              >
                <Text style={styles.dangerOutlineText}>Remover meta</Text>
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </ModalSheet>
    </>
  );
}

export function HomeBudgets({ summary }: { summary: MonthlySummary }) {
  const styles = useThemedStyles(themedStyles);
  const { isHidden } = usePrivacy();
  const money = useMoney();
  if (!summary.categoryBudgets.length) return null;
  return (
    <View style={styles.card} testID="home-budgets-section">
      <Text style={styles.title}>Orçamentos do mês</Text>
      {summary.categoryBudgets.map((budget) => (
        <View
          key={budget.categoryId}
          testID={`home-budget-${budget.categoryId}`}
          style={styles.budget}
        >
          <View style={styles.row}>
            <Text style={styles.name}>{budget.categoryName}</Text>
            {!isHidden && (
              <Text
                style={[
                  styles.percent,
                  budget.percentage >= 100
                    ? styles.over
                    : budget.percentage >= 80 && styles.close,
                ]}
              >
                {Math.round(budget.percentage)}%
              </Text>
            )}
          </View>
          {!isHidden && <Progress percent={budget.percentage} />}
          <Text style={styles.hint}>
            {money(budget.spentAmount)} de {money(budget.budgetAmount)}
          </Text>
        </View>
      ))}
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
  goalHeader: { marginBottom: 8 },
  goalHint: { marginTop: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 16, fontWeight: "600", color: colors.text },
  action: { fontSize: 13, fontWeight: "600", color: colors.accent },
  percent: { fontSize: 12, fontWeight: "700", color: colors.accent },
  name: { flex: 1, fontSize: 14, color: colors.text },
  hint: { fontSize: 12, color: colors.placeholder, marginTop: 4 },
  track: {
    height: 6,
    borderRadius: 4,
    overflow: "hidden",
    backgroundColor: colors.background,
    marginTop: 6,
  },
  over: { color: colors.danger },
  close: { color: colors.warning },
  budget: { marginTop: 14 },
  save: {
    backgroundColor: colors.primary,
    minHeight: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  saveLabel: { fontWeight: "700", color: colors.textOnPrimary },
  confirmBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    gap: spacing.s12,
  },
  confirmText: {
    ...typography.body,
    color: colors.text,
  },
  confirmActions: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  secondaryButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
    borderRadius: radii.controlSm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s12,
  },
  secondaryButtonText: {
    ...typography.label,
    color: colors.text,
  },
  dangerButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
    borderRadius: radii.controlSm,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s12,
  },
  dangerButtonText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
  dangerOutlineButton: {
    minHeight: controlHeight.dialogButton,
    borderRadius: radii.controlSm,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s12,
  },
  dangerOutlineText: {
    ...typography.label,
    color: colors.danger,
  },
}));
