import { type JSX } from "react";
import { Alert, Modal, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppLock } from "../../state/appLock";
import { layout } from "../../theme/layout";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import { useAndroidBackHandler } from "../hooks/useAndroidBackHandler";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import { Icon } from "./Icon";
import { Text } from "./Text";

const lockIssueMessages = {
  biometrics_unavailable:
    "A biometria ou o bloqueio de tela do aparelho foi removido. Configure novamente nas configurações do aparelho e toque em Tentar novamente.",
  preference_unreadable: "Não foi possível verificar o bloqueio.",
} as const;

export function LockScreen(): JSX.Element {
  const {
    isLocked,
    isAuthenticating,
    errorMessage,
    lockIssue,
    unlock,
    retry,
    disableWithoutAuthentication,
  } = useAppLock();
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);

  useAndroidBackHandler((): boolean => true, isLocked);

  const confirmDisable = (): void => {
    Alert.alert(
      "Desativar bloqueio?",
      "Sem biometria nem senha no aparelho, o Em Dia ficará visível para quem estiver com ele. Desativar o bloqueio?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Desativar bloqueio",
          style: "destructive",
          onPress: () => {
            void disableWithoutAuthentication();
          },
        },
      ]
    );
  };

  return (
    <Modal
      visible={isLocked}
      animationType="none"
      transparent={false}
      onRequestClose={() => undefined}
      testID="lock-screen-modal"
    >
      <SafeAreaView style={styles.overlay} testID="lock-screen">
        <View style={styles.card}>
          <View style={styles.iconWrapper}>
            <Icon name="lock-closed" size={32} color={colors.accent} />
          </View>
          <Text style={styles.title}>Em Dia bloqueado</Text>
          <Text style={styles.subtitle}>
            Confirme sua biometria ou senha do dispositivo para continuar.
          </Text>
          {lockIssue ? (
            <Text
              style={styles.errorText}
              accessibilityLiveRegion="polite"
              testID="lock-screen-issue"
            >
              {lockIssueMessages[lockIssue]}
            </Text>
          ) : null}
          {errorMessage ? (
            <Text style={styles.errorText} testID="lock-screen-error">
              {errorMessage}
            </Text>
          ) : null}
          <TouchableOpacity
            onPress={() => {
              void (lockIssue ? retry() : unlock());
            }}
            disabled={isAuthenticating}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityState={{ disabled: isAuthenticating }}
            testID="lock-screen-unlock-button"
            style={[
              styles.button,
              isAuthenticating ? styles.disabled : undefined,
            ]}
          >
            <Text style={styles.buttonText}>
              {isAuthenticating
                ? "Validando..."
                : lockIssue
                  ? "Tentar novamente"
                  : "Desbloquear"}
            </Text>
          </TouchableOpacity>
          {lockIssue === "biometrics_unavailable" ? (
            <TouchableOpacity
              onPress={confirmDisable}
              disabled={isAuthenticating}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityState={{ disabled: isAuthenticating }}
              testID="lock-screen-disable-button"
              style={[
                styles.secondaryButton,
                isAuthenticating ? styles.disabled : undefined,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Desativar bloqueio</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  overlay: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: layout.screenPadding,
    justifyContent: "center",
    alignItems: "center",
  },
  card: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    backgroundColor: colors.surface,
    borderRadius: radii.modal,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.s20,
    alignItems: "center",
    gap: spacing.s12,
  },
  iconWrapper: {
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    backgroundColor: colors.accentMuted,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.s4,
  },
  title: {
    ...typography.title,
    color: colors.text,
    textAlign: "center",
  },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: "center",
  },
  errorText: {
    ...typography.meta,
    color: colors.danger,
    textAlign: "center",
  },
  button: {
    width: "100%",
    height: controlHeight.button,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.s6,
  },
  buttonText: {
    ...typography.button,
    color: colors.textOnPrimary,
  },
  secondaryButton: {
    width: "100%",
    height: controlHeight.button,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    ...typography.button,
    color: colors.danger,
  },
  disabled: {
    opacity: opacity.disabled,
  },
}));
