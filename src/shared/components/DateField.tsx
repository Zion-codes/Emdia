import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { type JSX, useState } from "react";
import { TouchableOpacity, View } from "react-native";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import { formatFullDate } from "../utils/format";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import { Icon } from "./Icon";
import { Text } from "./Text";

type DateFieldProps = {
  label?: string;
  value: Date;
  onChange: (date: Date) => void;
  minimumDate?: Date;
  maximumDate?: Date;
  disabled?: boolean;
  testID?: string;
};

export function DateField({
  label,
  value,
  onChange,
  minimumDate,
  maximumDate,
  disabled = false,
  testID,
}: DateFieldProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const [isOpen, setIsOpen] = useState(false);

  const handleOpen = (): void => {
    setIsOpen(true);
  };

  const handleAndroidChange = (
    event: DateTimePickerEvent,
    selectedDate?: Date
  ): void => {
    if (event.type === "set" || event.type === "dismissed") {
      setIsOpen(false);
    }

    if (event.type === "set" && selectedDate) {
      onChange(selectedDate);
    }
  };

  return (
    <View style={styles.wrapper}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TouchableOpacity
        onPress={handleOpen}
        disabled={disabled}
        activeOpacity={opacity.pressed}
        accessibilityRole="button"
        accessibilityLabel={`${label ?? "Selecionar data"}: ${formatFullDate(value)}`}
        accessibilityValue={{ text: formatFullDate(value) }}
        accessibilityState={{ disabled }}
        testID={testID ?? "date-field-trigger"}
        style={[styles.trigger, disabled ? styles.disabled : undefined]}
      >
        <Text style={styles.valueText}>{formatFullDate(value)}</Text>
        <Icon name="calendar-outline" size={20} color={colors.textMuted} />
      </TouchableOpacity>

      {isOpen ? (
        <DateTimePicker
          value={value}
          mode="date"
          display="default"
          minimumDate={minimumDate}
          maximumDate={maximumDate}
          onChange={handleAndroidChange}
        />
      ) : null}
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  wrapper: {
    gap: spacing.s6,
  },
  label: {
    ...typography.label,
    color: colors.text,
  },
  trigger: {
    minHeight: controlHeight.input,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.s16,
    paddingVertical: spacing.s10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  valueText: {
    ...typography.body,
    color: colors.text,
    flexShrink: 1,
  },
  disabled: {
    opacity: opacity.disabled,
  },
}));
