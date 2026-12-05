import { type JSX } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import { useColors, useThemedStyles } from "../../../shared/theme";
import { responsibleStyles } from "../styles";

export function StatementChoiceGroup<Id extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly { id: Id; label: string }[];
  value: Id;
  onChange: (id: Id) => void;
  disabled: boolean;
}): JSX.Element {
  const styles = useThemedStyles(responsibleStyles);
  const colors = useColors();
  return (
    <View style={styles.choiceGroup}>
      <Text style={styles.meta}>{label}</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={styles.choiceRow}
      >
        {options.map((option) => {
          const selected = option.id === value;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => onChange(option.id)}
              style={({ pressed }) => [
                styles.choice,
                selected && styles.choiceSelected,
                (disabled || pressed) && styles.dimmed,
              ]}
            >
              {selected && (
                <Icon name="checkmark" size={16} color={colors.accent} />
              )}
              <Text style={styles.choiceLabel}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
