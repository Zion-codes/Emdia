import { type JSX, type Ref } from "react";
import { Pressable, View } from "react-native";
import { describedBy, invalid } from "../a11y";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import { Icon } from "./Icon";
import { Text } from "./Text";

type MultipleChoiceOption<Id extends string> = {
  id: Id;
  label: string;
  disabled?: boolean;
};

export function MultipleChoiceGroup<Id extends string>({
  label,
  options,
  values,
  onToggle,
  helperText,
  errorMessage,
  firstOptionRef,
  accessibilityHint,
  testID,
}: {
  label: string;
  options: readonly MultipleChoiceOption<Id>[];
  values: readonly Id[];
  onToggle: (id: Id) => void;
  helperText?: string;
  errorMessage?: string;
  firstOptionRef?: Ref<View>;
  accessibilityHint?: string;
  testID: string;
}): JSX.Element {
  const styles = useThemedStyles(themedStyles);
  const colors = useColors();
  const errorID = `${testID}-error`;
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {options.map((option, index) => {
          const checked = values.includes(option.id);
          const disabled = option.disabled === true;
          return (
            <Pressable
              key={option.id}
              ref={index === 0 ? firstOptionRef : undefined}
              accessibilityRole="checkbox"
              accessibilityLabel={option.label}
              accessibilityHint={accessibilityHint}
              accessibilityState={{ checked, disabled }}
              {...invalid(Boolean(errorMessage))}
              {...describedBy(errorMessage ? errorID : undefined)}
              disabled={disabled}
              onPress={() => onToggle(option.id)}
              testID={`${testID}-${option.id}`}
              style={({ pressed }) => [
                styles.choice,
                checked && styles.choiceSelected,
                (pressed || disabled) && styles.dimmed,
              ]}
            >
              <View
                style={styles.checkSlot}
                testID={`${testID}-${option.id}-check`}
              >
                {checked && (
                  <Icon
                    name="checkmark"
                    size={CHECK_ICON_SIZE}
                    color={colors.accent}
                  />
                )}
              </View>
              <Text style={styles.choiceLabel}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {helperText ? (
        <Text style={styles.helper} testID={`${testID}-helper`}>
          {helperText}
        </Text>
      ) : null}
      {errorMessage ? (
        <Text
          nativeID={errorID}
          accessibilityLiveRegion="polite"
          style={styles.error}
          testID={errorID}
        >
          {errorMessage}
        </Text>
      ) : null}
    </View>
  );
}

const CHECK_ICON_SIZE = 16;

const themedStyles = createThemedStyles((colors) => ({
  group: { gap: spacing.s6 },
  label: { ...typography.label, color: colors.text },
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s6 },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s4,
    maxWidth: "100%",
    minHeight: controlHeight.touch,
    paddingHorizontal: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
  },
  choiceSelected: {
    backgroundColor: colors.accentMuted,
    borderColor: colors.accent,
  },
  checkSlot: { width: CHECK_ICON_SIZE, height: CHECK_ICON_SIZE },
  choiceLabel: { ...typography.label, color: colors.text, flexShrink: 1 },
  dimmed: { opacity: opacity.disabled },
  helper: { ...typography.meta, color: colors.textMuted },
  error: { ...typography.meta, color: colors.danger },
}));
