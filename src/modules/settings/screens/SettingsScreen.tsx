import { type JSX, type ReactNode, useState } from "react";
import {
  ActivityIndicator,
  Switch,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { BACKUP_MIN_PASSWORD_LENGTH } from "../../../database";
import { Icon } from "../../../shared/components/Icon";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import {
  type AppearancePreference,
  useAppearance,
} from "../../../state/appearance";
import { useAppLock } from "../../../state/appLock";
import { usePrivacy } from "../../../state/privacy";
import { useProfile } from "../../../state/profile";
import { avatarPalette } from "../../../theme/colors";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import { useBackupActions } from "../hooks/useBackupActions";

const APPEARANCE_OPTIONS: {
  value: AppearancePreference;
  label: string;
}[] = [
  { value: "system", label: "Automático" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Escuro" },
];

function formatBackupDate(isoDate: string): string {
  return new Date(isoDate).toLocaleString("pt-BR");
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "EU";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function SettingsScreen({
  desktopAction,
}: {
  desktopAction?: ReactNode;
}): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const { profile, updateProfile } = useProfile();
  const { preference, setPreference } = useAppearance();
  const { isHidden, toggle: togglePrivacy } = usePrivacy();
  const {
    isEnabled: isLockEnabled,
    isAvailable: isBiometricsAvailable,
    isAuthenticating,
    errorMessage: lockErrorMessage,
    enable: enableLock,
    disable: disableLock,
  } = useAppLock();
  const {
    isExportModalOpen,
    isExporting,
    isEncryptingExport,
    isRestoring,
    isDecryptingRestore,
    isConfirmingRestore,
    isBusy: isBackupBusy,
    pendingEncryptedRestore,
    decryptError,
    pendingRestore,
    feedback: backupFeedback,
    openExportModal,
    closeExportModal,
    exportBackup,
    startRestore,
    cancelEncryptedRestore,
    submitEncryptedRestorePassword,
    cancelRestore,
    confirmRestore,
  } = useBackupActions();

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [draftName, setDraftName] = useState(profile.name);
  const [draftColor, setDraftColor] = useState(profile.avatarColor);
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [useExportPassword, setUseExportPassword] = useState(false);
  const [exportPassword, setExportPassword] = useState("");
  const [exportPasswordConfirm, setExportPasswordConfirm] = useState("");
  const [exportPasswordError, setExportPasswordError] = useState<string | null>(
    null
  );
  const [restorePassword, setRestorePassword] = useState("");
  const openEditModal = (): void => {
    setDraftName(profile.name);
    setDraftColor(profile.avatarColor);
    setNameError(null);
    setIsEditOpen(true);
  };

  const closeEditModal = (): void => {
    setIsEditOpen(false);
    setNameError(null);
  };

  const handleSaveProfile = async (): Promise<void> => {
    const trimmed = draftName.trim();
    if (trimmed.length === 0) {
      setNameError("Informe um nome válido.");
      return;
    }

    setIsSaving(true);
    setNameError(null);
    try {
      await updateProfile({
        name: trimmed,
        avatarColor: draftColor,
      });
      setIsEditOpen(false);
    } catch {
      setNameError("Não foi possível salvar o perfil.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleLock = (nextValue: boolean): void => {
    if (nextValue) {
      void enableLock();
    } else {
      void disableLock();
    }
  };

  const resetExportPasswordForm = (): void => {
    setUseExportPassword(false);
    setExportPassword("");
    setExportPasswordConfirm("");
    setExportPasswordError(null);
  };

  const handleOpenExportModal = (): void => {
    resetExportPasswordForm();
    openExportModal();
  };

  const handleCloseExportModal = (): void => {
    if (isExporting) {
      return;
    }
    resetExportPasswordForm();
    closeExportModal();
  };

  const handleToggleExportPassword = (nextValue: boolean): void => {
    setUseExportPassword(nextValue);
    setExportPasswordError(null);
    if (!nextValue) {
      setExportPassword("");
      setExportPasswordConfirm("");
    }
  };

  const handleConfirmExport = async (): Promise<void> => {
    if (useExportPassword) {
      if (exportPassword.length < BACKUP_MIN_PASSWORD_LENGTH) {
        setExportPasswordError(
          `A senha deve ter pelo menos ${BACKUP_MIN_PASSWORD_LENGTH} caracteres.`
        );
        return;
      }
      if (exportPassword !== exportPasswordConfirm) {
        setExportPasswordError("As senhas não coincidem.");
        return;
      }
      const passwordToUse = exportPassword;
      setExportPasswordError(null);
      await exportBackup({ password: passwordToUse });
      resetExportPasswordForm();
      return;
    }

    await exportBackup();
    resetExportPasswordForm();
  };

  const handleCancelEncryptedRestore = (): void => {
    setRestorePassword("");
    cancelEncryptedRestore();
  };

  const handleSubmitEncryptedRestore = async (): Promise<void> => {
    const ok = await submitEncryptedRestorePassword(restorePassword);
    if (ok) {
      setRestorePassword("");
    }
  };

  return (
    <ScreenContainer scrollable testID="settings-screen">
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <Text accessibilityRole="header" style={styles.headerTitle}>
            Configurações
          </Text>
          {desktopAction}
        </View>

        <View style={styles.card}>
          <View style={styles.profileRow}>
            <View
              style={[styles.avatar, { backgroundColor: profile.avatarColor }]}
              testID="profile-avatar"
            >
              <Text style={styles.avatarText}>{getInitials(profile.name)}</Text>
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.profileName} testID="profile-name">
                {profile.name}
              </Text>
              <Text style={styles.profileSubtitle}>
                Perfil local e responsável padrão
              </Text>
            </View>
            <TouchableOpacity
              onPress={openEditModal}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel="Editar perfil"
              testID="edit-profile-button"
              style={styles.editButton}
            >
              <Icon name="create-outline" size={20} color={colors.accent} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Aparência</Text>
          <View style={styles.segmentedRow}>
            {APPEARANCE_OPTIONS.map((option) => {
              const selected = preference === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  onPress={() => setPreference(option.value)}
                  activeOpacity={opacity.pressed}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  testID={`appearance-option-${option.value}`}
                  style={[
                    styles.segmentButton,
                    selected ? styles.segmentButtonSelected : undefined,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      selected ? styles.segmentLabelSelected : undefined,
                    ]}
                  >
                    {option.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Privacidade</Text>
          <View style={styles.card}>
            <TouchableOpacity
              onPress={togglePrivacy}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel={
                isHidden ? "Revelar valores" : "Ocultar valores"
              }
              style={styles.privacyButton}
              testID="privacy-toggle"
            >
              <Text style={styles.toggleTitle}>
                {isHidden ? "Revelar valores" : "Ocultar valores"}
              </Text>
              <Icon
                name={isHidden ? "eye-off-outline" : "eye-outline"}
                color={colors.accent}
              />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Segurança</Text>
          <View style={styles.card}>
            <View style={styles.toggleRow}>
              <View style={styles.toggleTextGroup}>
                <Text style={styles.toggleTitle}>Bloqueio biométrico</Text>
                <Text style={styles.toggleSubtitle}>
                  Exige biometria ou senha do dispositivo ao abrir o aplicativo.
                </Text>
              </View>
              <Switch
                value={isLockEnabled}
                onValueChange={handleToggleLock}
                disabled={
                  isAuthenticating || (!isBiometricsAvailable && !isLockEnabled)
                }
                trackColor={{
                  false: colors.borderStrong,
                  true: colors.accent,
                }}
                thumbColor={colors.surface}
                accessibilityLabel="Proteção ao abrir o aplicativo"
                testID="biometric-lock-toggle"
              />
            </View>
            {!isBiometricsAvailable ? (
              <Text
                style={styles.helperText}
                testID="biometrics-unavailable-text"
              >
                Biometria não disponível ou não cadastrada neste dispositivo.
              </Text>
            ) : null}
            {lockErrorMessage ? (
              <Text style={styles.errorText} testID="biometric-lock-error">
                {lockErrorMessage}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Backup</Text>
          <View style={styles.card}>
            <Text style={styles.toggleSubtitle}>
              Exporte ou restaure uma cópia local dos seus dados. Cada operação
              exige confirmação por biometria ou senha do dispositivo.
            </Text>
            <View style={styles.backupActions}>
              <TouchableOpacity
                onPress={handleOpenExportModal}
                disabled={isBackupBusy}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Exportar backup"
                accessibilityState={{ disabled: isBackupBusy }}
                testID="export-backup-button"
                style={[
                  styles.backupButton,
                  isBackupBusy ? styles.disabled : undefined,
                ]}
              >
                <Icon name="share" size={18} color={colors.accent} />
                <Text style={styles.backupButtonText}>
                  {isExporting ? "Exportando..." : "Exportar backup"}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  void startRestore();
                }}
                disabled={isBackupBusy}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Restaurar backup"
                accessibilityState={{ disabled: isBackupBusy }}
                testID="restore-backup-button"
                style={[
                  styles.backupButton,
                  isBackupBusy ? styles.disabled : undefined,
                ]}
              >
                <Icon
                  name="arrow-undo-outline"
                  size={18}
                  color={colors.accent}
                />
                <Text style={styles.backupButtonText}>
                  {isRestoring ? "Validando..." : "Restaurar backup"}
                </Text>
              </TouchableOpacity>
            </View>
            {backupFeedback ? (
              <Text
                style={
                  backupFeedback.kind === "error"
                    ? styles.errorText
                    : styles.successText
                }
                testID={
                  backupFeedback.kind === "error"
                    ? "backup-error-text"
                    : "backup-success-text"
                }
              >
                {backupFeedback.message}
              </Text>
            ) : null}
          </View>
        </View>
      </View>

      <ModalSheet
        scrollable
        visible={isEditOpen}
        onClose={closeEditModal}
        title="Editar perfil"
        testID="edit-profile-modal"
      >
        <View style={styles.modalBody}>
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Nome</Text>
            <TextInput
              value={draftName}
              onChangeText={(text) => {
                setDraftName(text);
                if (nameError) {
                  setNameError(null);
                }
              }}
              placeholder="Seu nome"
              accessibilityLabel="Nome do perfil"
              placeholderTextColor={colors.placeholder}
              style={styles.input}
              autoFocus
              testID="profile-name-input"
            />
            {nameError ? (
              <Text style={styles.errorText} testID="profile-name-error">
                {nameError}
              </Text>
            ) : null}
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Cor do avatar</Text>
            <View style={styles.colorGrid}>
              {avatarPalette.map((color) => {
                const selected = draftColor === color;
                return (
                  <TouchableOpacity
                    key={color}
                    onPress={() => setDraftColor(color)}
                    activeOpacity={opacity.pressed}
                    accessibilityRole="button"
                    accessibilityLabel={`Selecionar cor ${color}`}
                    accessibilityState={{ selected }}
                    testID={`avatar-color-${color}`}
                    style={[
                      styles.colorSwatch,
                      { backgroundColor: color },
                      selected ? styles.colorSwatchSelected : undefined,
                    ]}
                  >
                    {selected ? (
                      <Icon
                        name="checkmark"
                        size={18}
                        color={colors.textOnPrimary}
                      />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity
              onPress={closeEditModal}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="cancel-profile-button"
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                void handleSaveProfile();
              }}
              disabled={isSaving}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              testID="save-profile-button"
              style={[
                styles.primaryButton,
                isSaving ? styles.disabled : undefined,
              ]}
            >
              <Text style={styles.primaryButtonText}>Salvar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ModalSheet>

      <ModalSheet
        scrollable
        visible={isExportModalOpen}
        onClose={handleCloseExportModal}
        title="Exportar backup"
        testID="export-backup-modal"
      >
        <View style={styles.modalBody}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleTextGroup}>
              <Text style={styles.toggleTitle}>
                Proteger com senha (opcional)
              </Text>
              <Text style={styles.toggleSubtitle}>
                Criptografa o arquivo exportado com AES-256-GCM.
              </Text>
            </View>
            <Switch
              value={useExportPassword}
              onValueChange={handleToggleExportPassword}
              disabled={isExporting}
              trackColor={{
                false: colors.borderStrong,
                true: colors.accent,
              }}
              thumbColor={colors.surface}
              accessibilityLabel="Proteger com senha (opcional)"
              testID="export-password-toggle"
            />
          </View>

          {useExportPassword ? (
            <>
              <View style={styles.warningBox} testID="export-password-warning">
                <Text style={styles.warningBannerText}>
                  Sem a senha não será possível restaurar este backup.
                </Text>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  Senha (mínimo de 8 caracteres)
                </Text>
                <TextInput
                  value={exportPassword}
                  onChangeText={(text) => {
                    setExportPassword(text);
                    if (exportPasswordError) {
                      setExportPasswordError(null);
                    }
                  }}
                  placeholder="Digite uma senha"
                  placeholderTextColor={colors.placeholder}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!isExporting}
                  style={styles.input}
                  accessibilityLabel="Senha do backup"
                  testID="export-password-input"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Confirmar senha</Text>
                <TextInput
                  value={exportPasswordConfirm}
                  onChangeText={(text) => {
                    setExportPasswordConfirm(text);
                    if (exportPasswordError) {
                      setExportPasswordError(null);
                    }
                  }}
                  placeholder="Repita a senha"
                  placeholderTextColor={colors.placeholder}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!isExporting}
                  style={styles.input}
                  accessibilityLabel="Confirmar senha do backup"
                  testID="export-password-confirm-input"
                />
              </View>

              {exportPasswordError ? (
                <Text
                  style={styles.errorText}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  testID="export-password-error"
                >
                  {exportPasswordError}
                </Text>
              ) : null}
            </>
          ) : null}

          {isExporting ? (
            <View
              style={styles.progressRow}
              accessibilityLiveRegion="polite"
              testID="export-backup-progress"
            >
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.helperText}>
                {isEncryptingExport
                  ? "Criptografando backup..."
                  : "Preparando backup..."}
              </Text>
            </View>
          ) : null}

          <View style={styles.modalActions}>
            <TouchableOpacity
              onPress={handleCloseExportModal}
              disabled={isExporting}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel="Cancelar exportação"
              accessibilityState={{ disabled: isExporting }}
              testID="cancel-export-button"
              style={[
                styles.secondaryButton,
                isExporting ? styles.disabled : undefined,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Cancelar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                void handleConfirmExport();
              }}
              disabled={isExporting}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel="Confirmar exportação"
              accessibilityState={{ disabled: isExporting }}
              testID="confirm-export-button"
              style={[
                styles.primaryButton,
                isExporting ? styles.disabled : undefined,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {isExporting ? "Exportando..." : "Exportar"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ModalSheet>

      <ModalSheet
        scrollable
        visible={pendingEncryptedRestore !== null}
        onClose={handleCancelEncryptedRestore}
        title="Backup protegido por senha"
        testID="decrypt-backup-modal"
      >
        {pendingEncryptedRestore ? (
          <View style={styles.modalBody}>
            <Text style={styles.helperText} testID="decrypt-backup-filename">
              Arquivo: {pendingEncryptedRestore.fileName}
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Senha do backup</Text>
              <TextInput
                value={restorePassword}
                onChangeText={setRestorePassword}
                placeholder="Digite a senha"
                placeholderTextColor={colors.placeholder}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isDecryptingRestore}
                style={styles.input}
                accessibilityLabel="Senha para restaurar backup"
                testID="restore-password-input"
              />
            </View>

            {decryptError ? (
              <Text
                style={styles.errorText}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                testID="restore-password-error"
              >
                {decryptError}
              </Text>
            ) : null}

            {isDecryptingRestore ? (
              <View
                style={styles.progressRow}
                accessibilityLiveRegion="polite"
                testID="decrypt-backup-progress"
              >
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={styles.helperText}>
                  Descriptografando backup...
                </Text>
              </View>
            ) : null}

            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={handleCancelEncryptedRestore}
                disabled={isDecryptingRestore}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Cancelar desbloqueio"
                accessibilityState={{ disabled: isDecryptingRestore }}
                testID="cancel-decrypt-button"
                style={[
                  styles.secondaryButton,
                  isDecryptingRestore ? styles.disabled : undefined,
                ]}
              >
                <Text style={styles.secondaryButtonText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  void handleSubmitEncryptedRestore();
                }}
                disabled={isDecryptingRestore}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Desbloquear backup"
                accessibilityState={{ disabled: isDecryptingRestore }}
                testID="confirm-decrypt-button"
                style={[
                  styles.primaryButton,
                  isDecryptingRestore ? styles.disabled : undefined,
                ]}
              >
                <Text style={styles.primaryButtonText}>
                  {isDecryptingRestore ? "Descriptografando..." : "Desbloquear"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </ModalSheet>

      <ModalSheet
        scrollable
        visible={pendingRestore !== null}
        onClose={cancelRestore}
        title="Confirmar restauração"
        testID="restore-backup-modal"
      >
        {pendingRestore ? (
          <View style={styles.modalBody}>
            <View style={styles.summaryBox} testID="restore-backup-summary">
              <Text style={styles.summaryTitle}>Resumo do backup</Text>
              <Text style={styles.summaryLine}>
                Arquivo: {pendingRestore.fileName}
              </Text>
              <Text style={styles.summaryLine}>
                Exportado em:{" "}
                {formatBackupDate(pendingRestore.summary.exportedAt)}
              </Text>
              <Text style={styles.summaryLine}>
                Schema: v{pendingRestore.summary.schemaVersion} • Registros:{" "}
                {pendingRestore.summary.totalRecords}
              </Text>
              <Text style={styles.summaryLine}>
                Lançamentos: {pendingRestore.summary.counts.transactions} •
                Parcelas: {pendingRestore.summary.counts.installments} •
                Categorias: {pendingRestore.summary.counts.categories}
              </Text>
              <Text style={styles.summaryLine}>
                Cartões: {pendingRestore.summary.counts.invoices} •
                Responsáveis: {pendingRestore.summary.counts.owners} •
                Investimentos: {pendingRestore.summary.counts.investments}
              </Text>
            </View>

            <Text style={styles.warningText}>
              Esta ação substituirá todos os dados atuais do aplicativo pelos
              dados do arquivo selecionado. Uma cópia de segurança automática
              será salva no dispositivo antes da restauração.
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={cancelRestore}
                disabled={isConfirmingRestore}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Cancelar restauração"
                accessibilityState={{ disabled: isConfirmingRestore }}
                testID="cancel-restore-button"
                style={[
                  styles.secondaryButton,
                  isConfirmingRestore ? styles.disabled : undefined,
                ]}
              >
                <Text style={styles.secondaryButtonText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  void confirmRestore();
                }}
                disabled={isConfirmingRestore}
                activeOpacity={opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Confirmar restauração"
                accessibilityState={{ disabled: isConfirmingRestore }}
                testID="confirm-restore-button"
                style={[
                  styles.dangerButton,
                  isConfirmingRestore ? styles.disabled : undefined,
                ]}
              >
                <Text style={styles.dangerButtonText}>
                  {isConfirmingRestore ? "Restaurando..." : "Restaurar agora"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </ModalSheet>
    </ScreenContainer>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  container: {
    gap: spacing.s20,
  },
  headerTitle: {
    ...typography.headline,
    color: colors.text,
    flex: 1,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  section: {
    gap: spacing.s10,
  },
  sectionTitle: {
    ...typography.label,
    color: colors.textMuted,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.s16,
    gap: spacing.s12,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s12,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
  profileInfo: {
    flex: 1,
    gap: spacing.s4,
  },
  profileName: {
    ...typography.title,
    color: colors.text,
  },
  profileSubtitle: {
    ...typography.meta,
    color: colors.textMuted,
  },
  editButton: {
    padding: spacing.s10,
    borderRadius: radii.pill,
    backgroundColor: colors.accentMuted,
  },
  segmentedRow: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  segmentButton: {
    flex: 1,
    height: controlHeight.target,
    borderRadius: radii.controlSm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentButtonSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  segmentLabel: {
    ...typography.label,
    color: colors.text,
  },
  segmentLabelSelected: {
    color: colors.textOnPrimary,
  },
  privacyButton: {
    minHeight: controlHeight.target,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  toggleTextGroup: {
    flex: 1,
    gap: spacing.s4,
  },
  toggleTitle: {
    ...typography.label,
    color: colors.text,
  },
  toggleSubtitle: {
    ...typography.meta,
    color: colors.textMuted,
  },
  helperText: {
    ...typography.meta,
    color: colors.textMuted,
  },
  errorText: {
    ...typography.meta,
    color: colors.danger,
  },
  successText: {
    ...typography.meta,
    color: colors.success,
  },
  backupActions: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  backupButton: {
    flex: 1,
    minHeight: controlHeight.target,
    borderRadius: radii.controlSm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.s6,
  },
  backupButtonText: {
    ...typography.label,
    color: colors.text,
  },
  summaryBox: {
    borderRadius: radii.controlSm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    padding: spacing.s12,
    gap: spacing.s4,
  },
  summaryTitle: {
    ...typography.label,
    color: colors.text,
    marginBottom: spacing.s4,
  },
  summaryLine: {
    ...typography.meta,
    color: colors.textMuted,
  },
  warningText: {
    ...typography.meta,
    color: colors.danger,
  },
  warningBox: {
    borderRadius: radii.controlSm,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.warningMuted,
    padding: spacing.s12,
  },
  warningBannerText: {
    ...typography.meta,
    color: colors.warning,
  },
  progressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s10,
  },
  dangerButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
    paddingVertical: spacing.s10,
    borderRadius: radii.button,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  dangerButtonText: {
    ...typography.button,
    color: colors.textOnPrimary,
  },
  modalBody: {
    gap: spacing.s16,
  },
  fieldGroup: {
    gap: spacing.s6,
  },
  fieldLabel: {
    ...typography.label,
    color: colors.text,
  },
  input: {
    minHeight: controlHeight.input,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s16,
    paddingVertical: spacing.s10,
    color: colors.text,
    ...typography.body,
  },
  colorGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.s10,
  },
  colorSwatch: {
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  colorSwatchSelected: {
    borderWidth: 2,
    borderColor: colors.text,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.s12,
    marginTop: spacing.s4,
  },
  secondaryButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
    paddingVertical: spacing.s10,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    ...typography.button,
    color: colors.text,
  },
  primaryButton: {
    flex: 1,
    minHeight: controlHeight.dialogButton,
    paddingVertical: spacing.s10,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    ...typography.button,
    color: colors.textOnPrimary,
  },
  disabled: {
    opacity: opacity.disabled,
  },
}));
