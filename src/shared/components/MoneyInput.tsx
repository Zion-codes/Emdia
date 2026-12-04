import { type JSX, type Ref, useId } from "react";
import { TextInput, View } from "react-native";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import {
  formatAmountInput,
  formatCurrency,
  parseAmount,
} from "../utils/format";
import { Text } from "./Text";
import { describedBy, invalid } from "../a11y";

export const MONEY_INPUT_MAX_CENTS = 99_999_999_999;

type MoneyInputProps = {
  value: string;
  onChangeValue: (value: string) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  hasError?: boolean;
  placeholder?: string;
  testID?: string;
  ref?: Ref<TextInput>;
  errorMessage?: string;
  errorID?: string;
};

function toCents(value: string): number {
  const parsed = parseAmount(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0;
}

function describeCents(cents: number): string {
  const reais = Math.floor(cents / 100);
  const centavos = cents % 100;
  return `${reais} ${reais === 1 ? "real" : "reais"} e ${centavos} ${
    centavos === 1 ? "centavo" : "centavos"
  }`;
}

export function MoneyInput({
  value,
  onChangeValue,
  accessibilityLabel,
  disabled = false,
  hasError = false,
  placeholder = "0,00",
  testID,
  ref,
  errorMessage,
  errorID,
}: MoneyInputProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const generatedID = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const cents = toCents(value);
  const amount = cents / 100;
  const errorNativeID =
    errorID ??
    (testID ? `${testID}-error` : `money-input-${generatedID}-error`);
  const displayText =
    value.trim() === "" ? "" : formatCurrency(amount).replace(/^R\$\s*/, "");

  const handleChangeText = (text: string): void => {
    const rawDigits = text.replace(/\D/g, "");
    const digits = rawDigits.replace(/^0+/, "");
    const nextCents = digits === "" ? 0 : Number(digits);
    if (nextCents > MONEY_INPUT_MAX_CENTS) {
      return;
    }
    const isDeleting =
      rawDigits.length === displayText.replace(/\D/g, "").length - 1;
    if (nextCents === 0 && (rawDigits === "" || isDeleting)) {
      onChangeValue("");
      return;
    }
    onChangeValue(formatAmountInput(nextCents / 100));
  };

  return (
    <View style={styles.wrapper}>
      <View
        style={[
          styles.field,
          hasError || errorMessage ? styles.fieldError : undefined,
          disabled ? styles.disabled : undefined,
        ]}
      >
        <Text style={styles.prefix}>R$</Text>
        <TextInput
          ref={ref}
          value={displayText}
          onChangeText={handleChangeText}
          editable={!disabled}
          accessibilityState={{ disabled }}
          accessibilityLabel={`${accessibilityLabel}, ${describeCents(cents)}`}
          accessibilityHint={errorMessage}
          {...invalid(Boolean(errorMessage))}
          {...describedBy(errorMessage ? errorNativeID : undefined)}
          keyboardType="number-pad"
          placeholder={placeholder}
          placeholderTextColor={colors.placeholder}
          testID={testID}
          style={styles.input}
        />
      </View>
      {errorMessage ? (
        <Text
          nativeID={errorNativeID}
          accessibilityLiveRegion="polite"
          style={styles.errorText}
          testID={errorNativeID}
        >
          {errorMessage}
        </Text>
      ) : null}
      <Text
        accessibilityLiveRegion="polite"
        style={styles.preview}
        testID={testID ? `${testID}-preview` : undefined}
      >
        Valor: {formatCurrency(amount)}
      </Text>
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  wrapper: {
    gap: spacing.s6,
  },
  field: {
    minHeight: controlHeight.input,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s12,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s6,
  },
  fieldError: {
    borderColor: colors.danger,
  },
  disabled: {
    opacity: opacity.disabled,
  },
  prefix: {
    ...typography.body,
    color: colors.textMuted,
  },
  input: {
    flex: 1,
    color: colors.text,
    ...typography.body,
  },
  preview: {
    ...typography.meta,
    color: colors.textMuted,
  },
  errorText: { ...typography.meta, color: colors.danger },
}));
