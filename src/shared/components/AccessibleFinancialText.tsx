import { type JSX, type ReactNode } from "react";
import { View } from "react-native";
import { normalizeSpokenMoney } from "../utils/format";

type AccessibleFinancialTextProps = {
  children: ReactNode;
  accessibilityLabel: string;
  testID?: string;
};

/** Keeps the visual amount intact while exposing a privacy-safe spoken phrase. */
export function AccessibleFinancialText({
  children,
  accessibilityLabel,
  testID,
}: AccessibleFinancialTextProps): JSX.Element {
  return (
    <View
      accessible
      accessibilityLabel={normalizeSpokenMoney(accessibilityLabel)}
      testID={testID}
    >
      {children}
    </View>
  );
}
