import { Pressable, View } from "react-native";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { controlHeight, typography } from "../../../theme/tokens";

export type FirstUseStep = {
  id: "name" | "category" | "transaction" | "card";
  title: string;
  done: boolean;
  optional?: boolean;
  onPress: () => void;
};

export function HomeFirstUse({ steps }: { steps: FirstUseStep[] }) {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  return (
    <View style={styles.card} testID="home-first-use">
      <Text accessibilityRole="header" style={styles.title}>
        Comece por aqui
      </Text>
      <Text style={styles.subtitle}>
        Poucos passos para organizar suas contas.
      </Text>
      {steps.map((step) => (
        <Pressable
          key={step.id}
          testID={`home-first-use-${step.id}`}
          accessibilityRole="button"
          accessibilityLabel={
            step.title +
            (step.optional ? ", opcional" : "") +
            (step.done ? ", concluído" : "")
          }
          onPress={step.onPress}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Icon
            name={step.done ? "checkmark-circle" : "radio-button-off"}
            size={24}
            color={step.done ? colors.success : colors.textMuted}
          />
          <View style={styles.text}>
            <Text style={[styles.label, step.done && styles.done]}>
              {step.title}
            </Text>
            {step.optional && <Text style={styles.optional}>Opcional</Text>}
          </View>
          <Icon name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>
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
  title: { ...typography.title, color: colors.text },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
    marginTop: 2,
    marginBottom: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: controlHeight.button,
    paddingVertical: 8,
  },
  pressed: { opacity: 0.7 },
  text: { flex: 1 },
  label: { ...typography.label, color: colors.text },
  done: { color: colors.textMuted, textDecorationLine: "line-through" },
  optional: { ...typography.meta, color: colors.textMuted },
}));
