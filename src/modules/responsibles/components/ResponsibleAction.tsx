import { Pressable } from "react-native";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { responsibleStyles } from "../styles";

type Props = {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  primary?: boolean;
  destructive?: boolean;
  disabled?: boolean;
};

export function ResponsibleAction(props: Props) {
  const styles = useThemedStyles(responsibleStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.action,
        props.primary && styles.primary,
        (pressed || props.disabled) && styles.dimmed,
      ]}
    >
      <Text
        style={[
          styles.actionText,
          props.primary && styles.onPrimary,
          props.destructive && styles.danger,
        ]}
      >
        {props.label}
      </Text>
    </Pressable>
  );
}
