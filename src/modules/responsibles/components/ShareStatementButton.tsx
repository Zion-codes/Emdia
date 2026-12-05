import { type JSX, type Ref } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import { useColors, useThemedStyles } from "../../../shared/theme";
import { responsibleStyles } from "../styles";

export function ShareStatementButton({
  buttonRef,
  disabled,
  preparing,
  empty,
  failed,
  onPress,
}: {
  buttonRef: Ref<View>;
  disabled: boolean;
  preparing: boolean;
  empty: boolean;
  failed: boolean;
  onPress: () => void;
}): JSX.Element {
  const styles = useThemedStyles(responsibleStyles);
  const colors = useColors();
  const label = preparing ? "Preparando extrato…" : "Compartilhar extrato";
  return (
    <View style={styles.choiceGroup}>
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled, busy: preparing }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.shareButton,
          (disabled || pressed) && styles.dimmed,
        ]}
      >
        <Icon name="share-social-outline" size={20} color={colors.accent} />
        <Text style={styles.choiceLabel}>{label}</Text>
      </Pressable>
      {empty ? (
        <Text style={styles.meta}>Nada para compartilhar neste período.</Text>
      ) : null}
      {failed ? (
        <Text accessibilityRole="alert" style={[styles.meta, styles.danger]}>
          Não foi possível preparar o extrato. Tente novamente.
        </Text>
      ) : null}
    </View>
  );
}
