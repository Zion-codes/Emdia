import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { setGoalForMonth, type MonthlySummary } from "../../../database";
import { ModalSheet } from "../../../shared/components/ModalSheet";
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
import { fontFamily } from "../../../theme/tokens";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";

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
  const colors = useColors();
  const { isHidden } = usePrivacy();
  const money = useMoney();
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const db = useDatabase();
  const client = useQueryClient();
  const goal = summary.goalAmount;
  const spent = summary.totals.expenseTotal;
  const percent = goal && goal > 0 ? Math.round((100 * spent) / goal) : 0;
  const [year, monthNumber] = month.split("-").map(Number);
  const open = () => {
    setAmount(goal && !isHidden ? formatAmountInput(goal) : "");
    setError("");
    setEditing(true);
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
      await client.invalidateQueries({ queryKey: ["monthly-summary"] });
      setEditing(false);
    } catch {
      setError("Não foi possível salvar a meta. Tente novamente.");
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
      <ModalSheet
        visible={editing}
        title="Meta de gastos"
        onClose={() => setEditing(false)}
      >
        <Text style={styles.hint}>
          Quanto você quer gastar no máximo por mês. Vale de{" "}
          {formatMonthYear(new Date(year, monthNumber - 1, 1))} em diante, até
          você mudar.
        </Text>
        <TextInput
          accessibilityLabel="Valor da meta"
          secureTextEntry={isHidden}
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={setAmount}
          style={styles.input}
          placeholder="0,00"
          placeholderTextColor={colors.placeholder}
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
  input: {
    fontFamily: fontFamily.text,
    fontSize: 16,
    color: colors.text,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 48,
    marginVertical: 10,
  },
  save: {
    backgroundColor: colors.primary,
    minHeight: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  saveLabel: { fontWeight: "700", color: colors.textOnPrimary },
}));
