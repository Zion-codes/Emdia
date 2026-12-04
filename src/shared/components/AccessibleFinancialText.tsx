import { type ComponentProps, type JSX } from "react";
import { Text as NativeText } from "react-native";
import { normalizeSpokenMoney } from "../utils/format";

type AccessibleFinancialTextProps = ComponentProps<typeof NativeText> & {
  accessibilityLabel: string;
};

/** Preserves the visible text while exposing a complete, privacy-safe phrase. */
export function AccessibleFinancialText({
  accessibilityLabel,
  ...props
}: AccessibleFinancialTextProps): JSX.Element {
  return (
    <NativeText
      {...props}
      accessibilityLabel={normalizeSpokenMoney(accessibilityLabel)}
    />
  );
}
