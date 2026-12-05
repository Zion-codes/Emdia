import {
  type ComponentRef,
  type JSX,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Text as NativeText,
  ScrollView,
  type StyleProp,
  TextInput,
  type TextStyle,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { layout } from "../../theme/layout";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import {
  authenticateWithBiometrics,
  hasDeviceAuthentication,
} from "../biometrics";
import { useAndroidBackHandler } from "../hooks/useAndroidBackHandler";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import { Icon } from "./Icon";
import { Text } from "./Text";

type DatabaseErrorScreenProps = {
  onRetry: () => Promise<void>;
  onReset: () => Promise<void>;
};

type Step = "error" | "explain" | "confirm" | "resetting";

type Section = Exclude<Step, "resetting">;

const CONFIRMATION_WORD = "APAGAR";
const RESET_LABEL = "Redefinir dados locais";
const CONFIRMATION_LABEL = "Para confirmar, digite APAGAR";
const CONFIRMATION_HINT = "Digite APAGAR para habilitar";
const RESETTING_ANNOUNCEMENT = "Redefinindo dados";
const RETRY_ALERT = "Ainda não foi possível abrir os dados.";
const AUTH_ALERT =
  "Não foi possível confirmar sua identidade. Tente novamente.";
const RESET_FAILURE_ALERT =
  "Não foi possível redefinir os dados locais. Feche o app e tente de novo.";

const sectionTitles: Record<Section, string> = {
  error: "Não foi possível abrir seus dados",
  explain: "Redefinir dados locais?",
  confirm: "Redefinir dados locais?",
};

const resetConsequences = [
  "Todos os lançamentos, cartões, categorias, responsáveis, metas e investimentos deste aparelho serão apagados.",
  "Não é possível desfazer.",
  "Backups exportados não são afetados. Depois, restaure em Ajustes > Backup.",
] as const;

function matchesConfirmationWord(value: string): boolean {
  return value.trim().toUpperCase() === CONFIRMATION_WORD;
}

type AlertMessageProps = {
  message: string;
  testID: string;
  style: StyleProp<TextStyle>;
};

function AlertMessage({
  message,
  testID,
  style,
}: AlertMessageProps): JSX.Element {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  return (
    <Text
      style={style}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      {message}
    </Text>
  );
}

export function DatabaseErrorScreen({
  onRetry,
  onReset,
}: DatabaseErrorScreenProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const titleRef = useRef<ComponentRef<typeof NativeText>>(null);
  const busyRef = useRef(false);
  const [step, setStep] = useState<Step>("error");
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryFailures, setRetryFailures] = useState(0);
  const [confirmation, setConfirmation] = useState("");
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);

  const section: Section = step === "resetting" ? "confirm" : step;
  const isResetting = step === "resetting";
  const confirmationMatches = matchesConfirmationWord(confirmation);
  const canConfirm = confirmationMatches && !isAuthenticating && !isResetting;

  useEffect(() => {
    if (titleRef.current) {
      AccessibilityInfo.sendAccessibilityEvent(titleRef.current, "focus");
    }
  }, [section]);

  useAndroidBackHandler((): boolean => {
    if (step === "confirm") {
      setStep("explain");
    }
    if (step === "explain") {
      setStep("error");
    }
    return true;
  }, step !== "error");

  const retry = async (): Promise<void> => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    setIsRetrying(true);
    try {
      await onRetry();
    } catch {
      setRetryFailures((count) => count + 1);
      setIsRetrying(false);
    } finally {
      busyRef.current = false;
    }
  };

  const startConfirmation = (): void => {
    setConfirmation("");
    setAuthFailed(false);
    setResetFailed(false);
    setStep("confirm");
  };

  const authenticate = async (): Promise<boolean> => {
    if (!(await hasDeviceAuthentication())) {
      return true;
    }
    const result = await authenticateWithBiometrics(
      "Confirme sua identidade para redefinir os dados locais"
    );
    setAuthFailed(result !== "authenticated" && result !== "cancelled");
    return result === "authenticated";
  };

  const reopenAfterReset = async (): Promise<void> => {
    try {
      await onRetry();
    } catch {
      setRetryFailures((count) => count + 1);
      setStep("error");
    }
  };

  const runReset = async (): Promise<void> => {
    setAuthFailed(false);
    setResetFailed(false);
    setIsAuthenticating(true);
    const authenticated = await authenticate();
    setIsAuthenticating(false);
    if (!authenticated) {
      return;
    }
    setStep("resetting");
    AccessibilityInfo.announceForAccessibility(RESETTING_ANNOUNCEMENT);
    try {
      await onReset();
    } catch {
      setResetFailed(true);
      setStep("confirm");
      return;
    }
    await reopenAfterReset();
  };

  const confirmReset = async (): Promise<void> => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    try {
      await runReset();
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} testID="database-error-screen">
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <View style={styles.iconWrapper}>
            <Icon name="alert-circle-outline" size={32} color={colors.danger} />
          </View>
          <NativeText
            ref={titleRef}
            accessibilityRole="header"
            style={styles.title}
            testID="database-error-title"
          >
            {sectionTitles[section]}
          </NativeText>

          {section === "error" ? (
            <>
              <Text style={styles.message}>
                O Em dia não conseguiu abrir os dados salvos neste aparelho.
                Isso pode ser temporário. Tente novamente; se continuar, feche o
                app ou reinicie o aparelho.
              </Text>
              {retryFailures > 0 && !isRetrying ? (
                <AlertMessage
                  message={RETRY_ALERT}
                  style={styles.alertText}
                  testID="database-error-retry-alert"
                />
              ) : null}
              <TouchableOpacity
                onPress={() => {
                  void retry();
                }}
                disabled={isRetrying}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityState={{ disabled: isRetrying, busy: isRetrying }}
                testID="database-error-retry-button"
                style={[
                  styles.button,
                  styles.primaryButton,
                  isRetrying ? styles.disabled : undefined,
                ]}
              >
                <Text style={styles.primaryButtonText}>
                  {isRetrying ? "Abrindo dados…" : "Tentar novamente"}
                </Text>
              </TouchableOpacity>
              {retryFailures > 0 ? (
                <View
                  style={styles.resetSection}
                  testID="database-reset-section"
                >
                  <View style={styles.divider} />
                  <Text style={styles.sectionTitle}>
                    Se o problema continuar
                  </Text>
                  <Text style={styles.message}>
                    Você pode redefinir os dados locais e começar do zero.
                    Depois, restaure um backup exportado, se tiver um.
                  </Text>
                  <TouchableOpacity
                    onPress={() => setStep("explain")}
                    disabled={isRetrying}
                    activeOpacity={opacity.pressed}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: isRetrying }}
                    testID="database-reset-start-button"
                    style={[
                      styles.button,
                      styles.dangerOutlineButton,
                      isRetrying ? styles.disabled : undefined,
                    ]}
                  >
                    <Text style={styles.dangerOutlineButtonText}>
                      {RESET_LABEL}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </>
          ) : null}

          {section === "explain" ? (
            <>
              <View style={styles.list}>
                {resetConsequences.map((item) => (
                  <View key={item} style={styles.listItem}>
                    <View style={styles.bullet} />
                    <Text style={styles.listText}>{item}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.actions}>
                <TouchableOpacity
                  onPress={() => setStep("error")}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  testID="database-reset-explain-back-button"
                  style={[
                    styles.button,
                    styles.actionButton,
                    styles.neutralButton,
                  ]}
                >
                  <Text style={styles.neutralButtonText}>Voltar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={startConfirmation}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  testID="database-reset-continue-button"
                  style={[
                    styles.button,
                    styles.actionButton,
                    styles.dangerButton,
                  ]}
                >
                  <Text style={styles.dangerButtonText}>
                    Continuar redefinição
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          ) : null}

          {section === "confirm" ? (
            <>
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>{CONFIRMATION_LABEL}</Text>
                <TextInput
                  value={confirmation}
                  onChangeText={setConfirmation}
                  editable={!isResetting}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  accessibilityLabel={CONFIRMATION_LABEL}
                  accessibilityState={{ disabled: isResetting }}
                  style={styles.input}
                  testID="database-reset-confirmation-input"
                />
              </View>
              {authFailed ? (
                <AlertMessage
                  message={AUTH_ALERT}
                  style={styles.alertText}
                  testID="database-reset-auth-alert"
                />
              ) : null}
              {resetFailed ? (
                <AlertMessage
                  message={RESET_FAILURE_ALERT}
                  style={styles.alertText}
                  testID="database-reset-failure-alert"
                />
              ) : null}
              <View style={styles.actions}>
                <TouchableOpacity
                  onPress={() => setStep("explain")}
                  disabled={isResetting}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isResetting }}
                  testID="database-reset-confirm-back-button"
                  style={[
                    styles.button,
                    styles.actionButton,
                    styles.neutralButton,
                    isResetting ? styles.disabled : undefined,
                  ]}
                >
                  <Text style={styles.neutralButtonText}>Voltar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    void confirmReset();
                  }}
                  disabled={!canConfirm}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: !canConfirm,
                    busy: isResetting,
                  }}
                  accessibilityHint={
                    confirmationMatches ? undefined : CONFIRMATION_HINT
                  }
                  testID="database-reset-confirm-button"
                  style={[
                    styles.button,
                    styles.actionButton,
                    styles.dangerButton,
                    canConfirm ? undefined : styles.disabled,
                  ]}
                >
                  <Text style={styles.dangerButtonText}>
                    {isResetting ? "Redefinindo dados…" : RESET_LABEL}
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: layout.screenPadding,
    paddingVertical: spacing.s20,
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
    backgroundColor: colors.dangerMuted,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.s4,
  },
  title: {
    ...typography.title,
    color: colors.text,
    textAlign: "center",
  },
  message: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: "center",
  },
  alertText: {
    ...typography.label,
    color: colors.danger,
    textAlign: "center",
  },
  resetSection: {
    width: "100%",
    alignItems: "center",
    gap: spacing.s12,
  },
  divider: {
    alignSelf: "stretch",
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.s4,
  },
  sectionTitle: {
    ...typography.label,
    color: colors.text,
    textAlign: "center",
  },
  list: {
    alignSelf: "stretch",
    gap: spacing.s10,
  },
  listItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.s10,
  },
  bullet: {
    width: spacing.s6,
    height: spacing.s6,
    borderRadius: radii.pill,
    backgroundColor: colors.danger,
    marginTop: spacing.s6,
  },
  listText: {
    ...typography.body,
    flex: 1,
    color: colors.text,
  },
  field: {
    alignSelf: "stretch",
    gap: spacing.s6,
  },
  fieldLabel: {
    ...typography.label,
    color: colors.text,
  },
  input: {
    minHeight: controlHeight.touch,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s16,
    paddingVertical: spacing.s10,
    color: colors.text,
    ...typography.body,
  },
  actions: {
    alignSelf: "stretch",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.s10,
  },
  button: {
    alignSelf: "stretch",
    minHeight: controlHeight.touch,
    paddingHorizontal: spacing.s16,
    paddingVertical: spacing.s10,
    borderRadius: radii.button,
    alignItems: "center",
    justifyContent: "center",
  },
  actionButton: {
    flexGrow: 1,
  },
  primaryButton: {
    backgroundColor: colors.primary,
    marginTop: spacing.s6,
  },
  primaryButtonText: {
    ...typography.button,
    color: colors.textOnPrimary,
    textAlign: "center",
  },
  dangerButton: {
    backgroundColor: colors.dangerSolid,
  },
  dangerButtonText: {
    ...typography.button,
    color: colors.textOnPrimary,
    textAlign: "center",
  },
  dangerOutlineButton: {
    borderWidth: 1,
    borderColor: colors.danger,
  },
  dangerOutlineButtonText: {
    ...typography.button,
    color: colors.danger,
    textAlign: "center",
  },
  neutralButton: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  neutralButtonText: {
    ...typography.button,
    color: colors.text,
    textAlign: "center",
  },
  disabled: {
    opacity: opacity.disabled,
  },
}));
