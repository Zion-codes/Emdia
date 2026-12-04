import { type JSX } from "react";
import { Pressable } from "react-native";
import { controlHeight, spacing, typography } from "../../theme/tokens";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import { Icon } from "./Icon";
import { Text } from "./Text";

export function BackButton({
  onPress,
  testID = "back-button",
}: {
  onPress: () => void;
  testID?: string;
}): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Voltar"
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name="chevron-back" size={18} color={colors.accent} />
      <Text style={styles.label}>Voltar</Text>
    </Pressable>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  button: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.s4,
    minHeight: controlHeight.target,
  },
  pressed: { opacity: 0.7 },
  label: { ...typography.label, color: colors.accent },
}));
