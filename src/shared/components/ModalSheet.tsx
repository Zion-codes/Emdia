import { type JSX, type ReactNode, useLayoutEffect, useRef } from "react";
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  useAnimatedValue,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaFrame,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useAndroidBackHandler } from "../hooks/useAndroidBackHandler";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import { layout } from "../../theme/layout";
import {
  controlHeight,
  motion,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import { Icon } from "./Icon";
import { Text } from "./Text";

type ModalSheetProps = {
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  title?: string;
  children: ReactNode;
  testID?: string;
};

export function ModalSheet({
  visible,
  onClose,
  onDismiss,
  title,
  children,
  testID,
}: ModalSheetProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);

  const android = Platform.OS === "android";
  const frame = useSafeAreaFrame();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const offset = useAnimatedValue(0);
  const wasVisible = useRef(false);

  useLayoutEffect(() => {
    const opening = visible && !wasVisible.current;
    wasVisible.current = visible;
    if (reduceMotion) {
      offset.setValue(0);
      return;
    }
    if (!opening) return;
    offset.setValue(20);
    const entrance = Animated.timing(offset, {
      toValue: 0,
      duration: motion.base,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    entrance.start();
    return () => entrance.stop();
  }, [offset, reduceMotion, visible]);

  useAndroidBackHandler((): boolean => {
    onClose();
    return true;
  }, visible);

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent={android}
      navigationBarTranslucent={android}
      animationType={Platform.OS === "ios" && !reduceMotion ? "fade" : "none"}
      onRequestClose={onClose}
      onDismiss={onDismiss}
      testID={testID}
    >
      <SafeAreaView
        style={
          android
            ? { height: frame.height, width: frame.width }
            : styles.safeArea
        }
        edges={android ? [] : ["bottom", "left", "right"]}
      >
        <KeyboardAvoidingView
          style={styles.keyboardAvoiding}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          testID="modal-sheet-kav"
        >
          <View style={styles.stage}>
            <Pressable
              style={styles.backdrop}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Fechar modal"
              testID="modal-sheet-backdrop"
            />
            <Animated.View
              style={[styles.position, { transform: [{ translateY: offset }] }]}
            >
              <View
                style={[
                  styles.sheet,
                  android && {
                    paddingBottom: spacing.s20 + insets.bottom,
                    paddingLeft: layout.screenPadding + insets.left,
                    paddingRight: layout.screenPadding + insets.right,
                  },
                ]}
                testID="modal-sheet-content"
              >
                {title ? (
                  <View style={styles.header}>
                    <Text style={styles.title}>{title}</Text>
                    <TouchableOpacity
                      onPress={onClose}
                      activeOpacity={opacity.pressed}
                      style={styles.closeButton}
                      accessibilityRole="button"
                      accessibilityLabel="Fechar"
                      testID="modal-sheet-close"
                    >
                      <Icon name="close" size={20} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>
                ) : null}
                {children}
              </View>
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  safeArea: {
    flex: 1,
  },
  keyboardAvoiding: {
    flex: 1,
  },
  stage: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.scrim,
  },
  position: {
    flexShrink: 1,
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
  },
  sheet: {
    flexShrink: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.s20,
    paddingBottom: spacing.s20,
    gap: spacing.s16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  title: {
    ...typography.title,
    color: colors.text,
    flex: 1,
  },
  closeButton: {
    width: controlHeight.target,
    height: controlHeight.target,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.hoverOverlay,
    borderRadius: radii.pill,
  },
}));
