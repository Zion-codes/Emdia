import {
  ComponentPropsWithRef,
  type JSX,
  type ReactNode,
  isValidElement,
} from "react";
import { Text as NativeText, StyleSheet } from "react-native";
import { fontFamily } from "../../theme/tokens";
import { HIDDEN_MONEY, normalizeSpokenMoney } from "../utils/format";

type TextProps = ComponentPropsWithRef<typeof NativeText>;

function spokenText(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(spokenText).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(children)) {
    return spokenText(children.props.children);
  }
  return "";
}

export function Text({ selectable, style, ...props }: TextProps): JSX.Element {
  const content = spokenText(props.children);
  const accessibilityLabel = props.accessibilityLabel
    ? normalizeSpokenMoney(props.accessibilityLabel)
    : content.includes(HIDDEN_MONEY)
      ? normalizeSpokenMoney(content)
      : undefined;
  return (
    <NativeText
      {...props}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.text,
        selectable ? styles.selectable : styles.unselectable,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  text: {
    fontFamily: fontFamily.text,
  },
  selectable: {
    userSelect: "text",
  },
  unselectable: {
    userSelect: "none",
  },
});
