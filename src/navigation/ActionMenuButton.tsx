import { type JSX, useRef, useState } from "react";
import {
  Animated,
  Platform,
  Pressable,
  useAnimatedValue,
  View,
} from "react-native";
import { Icon, type IconName } from "../shared/components/Icon";
import { ModalSheet } from "../shared/components/ModalSheet";
import { useReducedMotion } from "../shared/hooks/useReducedMotion";
import { Text } from "../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../shared/theme";
import { controlHeight, radii, spacing, typography } from "../theme/tokens";

type Action = "create" | "transactions" | "invoices" | "recurrences";

const actions: { action: Action; label: string; icon: IconName }[] = [
  { action: "create", label: "Novo lançamento", icon: "add" },
  { action: "transactions", label: "Transações", icon: "receipt-outline" },
  { action: "invoices", label: "Faturas", icon: "card-outline" },
  { action: "recurrences", label: "Recorrências", icon: "repeat" },
];

const actionDiameter = 56;

export function ActionMenuButton({
  wide,
  onSelect,
}: {
  wide: boolean;
  onSelect: (action: Action) => void;
}): JSX.Element {
  const [visible, setVisible] = useState(false);
  const pendingAction = useRef<Action | null>(null);
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);

  const reducedMotion = useReducedMotion();
  const iconScale = useAnimatedValue(1);

  function animatePress(scale: number): void {
    if (reducedMotion) return;
    Animated.timing(iconScale, {
      toValue: scale,
      duration: 120,
      useNativeDriver: true,
    }).start();
  }

  function finishSelection(): void {
    const action = pendingAction.current;
    pendingAction.current = null;
    if (action) onSelect(action);
  }

  return (
    <View
      testID={wide ? "desktop-actions" : undefined}
      style={wide ? styles.desktopSlot : styles.slot}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Abrir menu de ações"
        testID="action-menu-button"
        accessibilityState={{ expanded: visible }}
        onPress={() => setVisible(true)}
        onPressIn={() => animatePress(0.85)}
        onPressOut={() => animatePress(1)}
        style={({ pressed }) => [
          styles.button,
          wide ? styles.desktopButton : styles.raised,
          pressed && styles.buttonPressed,
        ]}
      >
        <Animated.View
          style={!reducedMotion && { transform: [{ scale: iconScale }] }}
        >
          <Icon name="add" size={28} color={colors.textOnPrimary} />
        </Animated.View>
      </Pressable>
      <ModalSheet
        testID="action-menu"
        visible={visible}
        title="Ações"
        onClose={() => setVisible(false)}
        onDismiss={finishSelection}
      >
        {actions.map(({ action, label, icon }) => (
          <Pressable
            key={action}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={`action-menu-${action}`}
            style={({ pressed }) => [
              styles.row,
              action === "create" && styles.createRow,
              pressed && styles.rowPressed,
            ]}
            onPress={() => {
              pendingAction.current = action;
              setVisible(false);
              if (Platform.OS !== "ios") finishSelection();
            }}
          >
            <Icon name={icon} size={22} color={colors.accent} />
            <Text style={styles.label}>{label}</Text>
            {action !== "create" && (
              <Icon name="chevron-forward" size={16} color={colors.textMuted} />
            )}
          </Pressable>
        ))}
      </ModalSheet>
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  slot: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: actionDiameter,
    flexGrow: 1,
  },
  desktopSlot: { alignItems: "center", justifyContent: "center" },
  desktopButton: { width: 46, height: 46, borderRadius: 23 },
  button: {
    alignItems: "center",
    justifyContent: "center",
    width: actionDiameter,
    height: actionDiameter,
    borderRadius: actionDiameter / 2,
    backgroundColor: colors.primary,
  },
  buttonPressed: { backgroundColor: colors.primaryHover },
  raised: { transform: [{ translateY: -10 }] },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: controlHeight.button,
    gap: spacing.s12,
    paddingHorizontal: spacing.s16,
    paddingVertical: spacing.s10,
    borderRadius: radii.control,
  },
  createRow: { backgroundColor: colors.accentMuted },
  rowPressed: { backgroundColor: colors.border },
  label: { ...typography.button, color: colors.text, flex: 1 },
}));
