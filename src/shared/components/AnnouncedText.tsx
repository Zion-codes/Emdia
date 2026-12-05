import { type JSX, useEffect } from "react";
import {
  AccessibilityInfo,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { Text } from "./Text";

type AnnouncedTextProps = {
  message: string;
  style?: StyleProp<TextStyle>;
  testID?: string;
  accessibilityRole?: "alert";
};

export function AnnouncedText({
  message,
  style,
  testID,
  accessibilityRole,
}: AnnouncedTextProps): JSX.Element {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  return (
    <Text
      style={style}
      accessibilityRole={accessibilityRole}
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      {message}
    </Text>
  );
}
