import { type JSX } from "react";
import {
  Animated,
  type GestureResponderEvent,
  Pressable,
  useAnimatedValue,
  View,
} from "react-native";
import { Icon } from "../shared/components/Icon";
import { useReducedMotion } from "../shared/hooks/useReducedMotion";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../shared/theme";

const actionDiameter = 56;

export function ActionMenuButton({
  wide,
  onPress,
}: {
  wide: boolean;
  onPress: (event: GestureResponderEvent) => void;
}): JSX.Element {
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

  return (
    <View
      testID={wide ? "desktop-actions" : undefined}
      style={wide ? styles.desktopSlot : styles.slot}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Novo lançamento"
        testID="action-create-transaction"
        onPress={onPress}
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
}));
