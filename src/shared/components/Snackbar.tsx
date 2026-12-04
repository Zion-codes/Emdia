import { type JSX } from "react";
import { Platform, Pressable, View } from "react-native";
import { radii, spacing, typography } from "../../theme/tokens";
import { createThemedStyles, useThemedStyles } from "../theme";
import { Text } from "./Text";

export type SnackbarProps = {
  message: string;
  undoLabel?: string;
  undoPending?: boolean;
  onUndo?: () => void;
  onDismiss: () => void;
  onPause: () => void;
  onResume: () => void;
  bottomOffset?: number;
};

export function Snackbar({
  message,
  undoLabel,
  undoPending = false,
  onUndo,
  onDismiss,
  onPause,
  onResume,
  bottomOffset = 12,
}: SnackbarProps): JSX.Element {
  const styles = useThemedStyles(themedStyles);
  return (
    <View
      testID="snackbar"
      style={[styles.positioner, { bottom: bottomOffset }]}
      pointerEvents="box-none"
      {...({
        onAccessibilityFocus: onPause,
        onAccessibilityBlur: onResume,
      } as Record<string, () => void>)}
    >
      <View
        style={styles.container}
        accessibilityRole={Platform.OS === "web" ? "summary" : undefined}
        accessibilityLiveRegion="polite"
        {...(Platform.OS === "web"
          ? { "aria-live": "polite", role: "status" }
          : {})}
        testID="snackbar-message"
        onTouchStart={onPause}
        onTouchEnd={onResume}
        onTouchCancel={onResume}
      >
        <Text style={styles.message}>{message}</Text>
        {onUndo && undoLabel ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={undoLabel}
            accessibilityState={{ disabled: undoPending, busy: undoPending }}
            disabled={undoPending}
            onPress={onUndo}
            testID="snackbar-undo"
            style={styles.action}
          >
            <Text style={styles.actionText}>
              {undoPending ? "Desfazendo…" : undoLabel}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fechar mensagem"
          onPress={onDismiss}
          testID="snackbar-dismiss"
          style={styles.dismiss}
        >
          <Text style={styles.dismissText}>×</Text>
        </Pressable>
      </View>
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  positioner: {
    position: "absolute",
    left: spacing.s16,
    right: spacing.s16,
    bottom: 12,
    zIndex: 900,
    alignItems: "center",
  },
  container: {
    width: "100%",
    maxWidth: 560,
    minHeight: 56,
    borderRadius: radii.control,
    paddingLeft: spacing.s16,
    paddingVertical: spacing.s10,
    backgroundColor: colors.text,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s10,
    elevation: 12,
  },
  message: {
    ...typography.body,
    color: colors.background,
    flex: 1,
    flexShrink: 1,
  },
  action: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s10,
  },
  actionText: {
    ...typography.label,
    color: colors.background,
    textAlign: "center",
    textDecorationLine: "underline",
  },
  dismiss: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  dismissText: { ...typography.title, color: colors.background },
}));
