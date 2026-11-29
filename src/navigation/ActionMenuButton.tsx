import { type JSX, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { Icon, type IconName } from "../shared/components/Icon";
import { ModalSheet } from "../shared/components/ModalSheet";
import { Text } from "../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../shared/theme";
import { controlHeight, spacing, typography } from "../theme/tokens";

type Action = "create" | "transactions" | "invoices";

const actions: { action: Action; label: string; icon: IconName }[] = [
  { action: "create", label: "Novo lançamento", icon: "add" },
  { action: "transactions", label: "Transações", icon: "receipt-outline" },
  { action: "invoices", label: "Faturas", icon: "card-outline" },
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
        accessibilityState={{ expanded: visible }}
        onPress={() => setVisible(true)}
        style={[styles.button, wide ? styles.desktopButton : styles.raised]}
      >
        <Icon name="add" size={28} color={colors.textOnPrimary} />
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
            style={styles.row}
            onPress={() => {
              pendingAction.current = action;
              setVisible(false);
              if (Platform.OS !== "ios") finishSelection();
            }}
          >
            <Icon name={icon} color={colors.accent} />
            <Text style={styles.label}>{label}</Text>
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
  raised: { transform: [{ translateY: -10 }] },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: controlHeight.button,
    gap: spacing.s12,
  },
  label: { ...typography.label, color: colors.text },
}));
