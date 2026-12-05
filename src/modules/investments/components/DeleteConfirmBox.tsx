import { type JSX } from "react";
import { TouchableOpacity, View } from "react-native";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { opacity } from "../../../theme/tokens";
import { formStyles } from "./formStyles";

type DeleteConfirmBoxProps = {
  message: string;
  confirmLabel: string;
  busyLabel: string;
  isBusy: boolean;
  testID: string;
  onBack: () => void;
  onConfirm: () => void;
};

export function DeleteConfirmBox({
  message,
  confirmLabel,
  busyLabel,
  isBusy,
  testID,
  onBack,
  onConfirm,
}: DeleteConfirmBoxProps): JSX.Element {
  const styles = useThemedStyles(formStyles);

  return (
    <View style={styles.confirmBox} testID={testID}>
      <Text style={styles.confirmText}>{message}</Text>
      <View style={styles.row}>
        <TouchableOpacity
          onPress={onBack}
          disabled={isBusy}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          testID={`${testID}-back`}
          style={[styles.secondaryButton, isBusy && styles.busy]}
        >
          <Text style={styles.secondaryButtonText}>Voltar</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onConfirm}
          disabled={isBusy}
          activeOpacity={opacity.pressed}
          accessibilityRole="button"
          accessibilityState={{ disabled: isBusy, busy: isBusy }}
          testID={`${testID}-confirm`}
          style={[styles.dangerButton, isBusy && styles.busy]}
        >
          <Text style={styles.dangerButtonText}>
            {isBusy ? busyLabel : confirmLabel}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
