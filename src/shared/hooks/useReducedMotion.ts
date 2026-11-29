import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    let acceptInitial = true;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        acceptInitial = false;
        setReduced(enabled);
      }
    );

    void AccessibilityInfo.isReduceMotionEnabled().then(
      (enabled) => {
        if (acceptInitial) setReduced(enabled);
      },
      () => undefined
    );

    return () => {
      acceptInitial = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}
