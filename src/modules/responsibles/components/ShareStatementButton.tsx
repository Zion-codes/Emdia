import { type JSX, type Ref } from "react";
import { Pressable, View } from "react-native";
import { AnnouncedText } from "../../../shared/components/AnnouncedText";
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
        <AnnouncedText
          message="Nada para compartilhar neste período."
          style={styles.meta}
          testID="share-empty-text"
        />
      ) : null}
      {failed ? (
        <AnnouncedText
          accessibilityRole="alert"
          message="Não foi possível preparar o extrato. Tente novamente."
          style={[styles.meta, styles.danger]}
          testID="share-prepare-error-text"
        />
      ) : null}
    </View>
  );
}
