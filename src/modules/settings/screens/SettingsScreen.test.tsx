import { queryKeys } from "../../../shared/query/queryKeys";
import { useQueryClient } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import {
  BACKUP_APP,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupPayloadV1,
  DatabaseError,
  encryptBackupJson,
  MIN_BACKUP_PBKDF2_ITERATIONS,
  restoreDatabaseBackup,
} from "../../../database";
import {
  createSafetyBackupFile,
  exportBackupFile,
  pickBackupFile,
} from "../../../shared/backupFiles";
import { authenticateWithBiometrics } from "../../../shared/biometrics";
import { useAppearance } from "../../../state/appearance";
import { useAppLock } from "../../../state/appLock";
import { useDatabase } from "../../../state/database";
import { usePrivacy } from "../../../state/privacy";
import { useProfile } from "../../../state/profile";
import { avatarPalette } from "../../../theme/colors";
import { SettingsScreen } from "./SettingsScreen";

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: jest.fn(),
}));
jest.mock("../../../state/database", () => ({
  useDatabase: jest.fn(),
}));
jest.mock("../../../shared/biometrics", () => ({
  authenticateWithBiometrics: jest.fn(),
  checkBiometricAvailability: jest.fn().mockResolvedValue(true),
}));
jest.mock("../../../shared/backupFiles", () => ({
  exportBackupFile: jest.fn(),
  pickBackupFile: jest.fn(),
  createSafetyBackupFile: jest.fn(),
}));
jest.mock("../../../database", () => {
  const actual =
    jest.requireActual<typeof import("../../../database")>("../../../database");
  return {
    ...actual,
    restoreDatabaseBackup: jest.fn(),
  };
});
jest.mock("../../../state/profile", () => ({
  useProfile: jest.fn(),
}));
jest.mock("../../../state/appearance", () => ({
  useAppearance: jest.fn(),
  useAppearancePreference: (): "system" => "system",
}));
jest.mock("../../../state/privacy", () => ({
  usePrivacy: jest.fn(),
}));
jest.mock("../../../state/appLock", () => ({
  useAppLock: jest.fn(),
}));

const mockUseQueryClient = jest.mocked(useQueryClient);
const mockUseDatabase = jest.mocked(useDatabase);
const mockAuthenticateWithBiometrics = jest.mocked(authenticateWithBiometrics);
const mockExportBackupFile = jest.mocked(exportBackupFile);
const mockPickBackupFile = jest.mocked(pickBackupFile);
const mockCreateSafetyBackupFile = jest.mocked(createSafetyBackupFile);
const mockRestoreDatabaseBackup = jest.mocked(restoreDatabaseBackup);
const mockUseProfile = jest.mocked(useProfile);
const mockUseAppearance = jest.mocked(useAppearance);
const mockUsePrivacy = jest.mocked(usePrivacy);
const mockUseAppLock = jest.mocked(useAppLock);

function buildValidBackupJson(schemaVersion = 1): string {
  const ts = "2026-01-10T10:00:00.000Z";
  const payload: BackupPayloadV1 = {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    backupVersion: BACKUP_VERSION,
    schemaVersion,
    exportedAt: ts,
    data: {
      categories: [
        {
          id: "cat-1",
          name: "Moradia",
          color: "#112233",
          icon: "home",
          created_at: ts,
          updated_at: ts,
          deleted_at: null,
        },
      ],
      owners: [
        {
          id: "owner-self",
          name: "Ana Paula",
          is_self: 1,
          created_at: ts,
          updated_at: ts,
          deleted_at: null,
        },
      ],
      invoices: [],
      goals: [],
      investments: [],
      app_settings: [],
      category_budgets: [],
      transactions: [],
      installments: [],
      installment_payments: [],
      investment_contributions: [],
    },
  };
  return JSON.stringify(payload);
}

describe("SettingsScreen", () => {
  const updateProfile = jest.fn().mockResolvedValue(undefined);
  const refreshProfile = jest.fn().mockResolvedValue(undefined);
  const setPreference = jest.fn();
  const togglePrivacy = jest.fn();
  const enableLock = jest.fn().mockResolvedValue(true);
  const disableLock = jest.fn().mockResolvedValue(true);

  const invalidateQueries = jest.fn().mockResolvedValue(undefined);
  const mockDb = {} as SQLite.SQLiteDatabase;

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseDatabase.mockReturnValue(mockDb);
    mockUseQueryClient.mockReturnValue({
      invalidateQueries,
    } as unknown as ReturnType<typeof useQueryClient>);
    mockAuthenticateWithBiometrics.mockResolvedValue("authenticated");
    mockExportBackupFile.mockResolvedValue({
      fileName: "emdia-backup-20260110-100000.json",
      fileUri: "file:///cache/emdia-backup-20260110-100000.json",
    });
    mockPickBackupFile.mockResolvedValue(null);
    mockCreateSafetyBackupFile.mockResolvedValue({
      fileName: "emdia-safety-20260110-100000.json.enc",
      fileUri:
        "file:///documents/safety-backups/emdia-safety-20260110-100000.json.enc",
    });
    mockRestoreDatabaseBackup.mockResolvedValue({
      schemaVersion: 1,
      restoredCounts: {
        categories: 1,
        owners: 1,
        invoices: 0,
        goals: 0,
        investments: 0,
        app_settings: 0,
        category_budgets: 0,
        transactions: 0,
        installments: 0,
        installment_payments: 0,
        investment_contributions: 0,
      },
      recurrence: {
        createdInstallmentsCount: 0,
        deactivatedTransactionsCount: 0,
      },
    });
    mockUseProfile.mockReturnValue({
      profile: { name: "Ana Paula", avatarColor: avatarPalette[0] },
      isLoaded: true,
      updateProfile,
      refreshProfile,
    });
    mockUseAppearance.mockReturnValue({
      preference: "system",
      setPreference,
    });
    mockUsePrivacy.mockReturnValue({
      isHidden: false,
      toggle: togglePrivacy,
    });
    mockUseAppLock.mockReturnValue({
      isInitialized: true,
      isEnabled: false,
      isAvailable: true,
      isLocked: false,
      isObscured: false,
      isAuthenticating: false,
      errorMessage: null,
      enable: enableLock,
      disable: disableLock,
      unlock: jest.fn(),
      lockIssue: null,
      retry: jest.fn(),
      disableWithoutAuthentication: jest.fn(),
    });
  });

  it("renders local profile, appearance, privacy and biometric lock controls", async () => {
    await render(<SettingsScreen />);

    expect(screen.getByText("Configurações")).toBeTruthy();
    expect(screen.getByText("AP")).toBeTruthy();
    expect(screen.getByTestId("profile-name").props.children).toBe("Ana Paula");

    await fireEvent.press(screen.getByTestId("appearance-option-dark"));
    expect(setPreference).toHaveBeenCalledWith("dark");

    expect(screen.getByText("Backup")).toBeTruthy();
    expect(screen.getByTestId("export-backup-button")).toBeTruthy();
    expect(screen.getByTestId("restore-backup-button")).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Ocultar valores" })
    );
    expect(togglePrivacy).toHaveBeenCalledTimes(1);

    expect(
      screen.getByTestId("biometric-lock-toggle").props.accessibilityLabel
    ).toBe("Proteção ao abrir o aplicativo");
    await fireEvent(
      screen.getByTestId("biometric-lock-toggle"),
      "valueChange",
      true
    );
    expect(enableLock).toHaveBeenCalledTimes(1);
  });

  it("edits profile name and color with empty validation and error handling", async () => {
    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByTestId("edit-profile-button"));
    expect(screen.getByTestId("edit-profile-modal")).toBeTruthy();
    expect(
      screen.getByTestId("profile-name-input").props.accessibilityLabel
    ).toBe("Nome do perfil");
    expect(screen.getByTestId("profile-name-input")).toHaveStyle({
      borderColor: "#7A8499",
      minHeight: 50,
      paddingVertical: 10,
    });
    expect(screen.getByTestId("cancel-profile-button")).toHaveStyle({
      minHeight: 46,
      paddingVertical: 10,
    });
    expect(screen.getByTestId("save-profile-button")).toHaveStyle({
      minHeight: 46,
      paddingVertical: 10,
    });

    await fireEvent.changeText(screen.getByTestId("profile-name-input"), "   ");
    await fireEvent.press(screen.getByTestId("save-profile-button"));
    expect(screen.getByTestId("profile-name-error")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("profile-name-input"),
      "João Pedro"
    );
    expect(screen.queryByTestId("profile-name-error")).toBeNull();

    let resolveUpdate!: () => void;
    updateProfile.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveUpdate = resolve;
      })
    );

    await fireEvent.press(
      screen.getByTestId(`avatar-color-${avatarPalette[2]}`)
    );
    await fireEvent.press(screen.getByTestId("save-profile-button"));

    expect(
      screen.getByTestId("save-profile-button").props.accessibilityState
        .disabled
    ).toBe(true);

    resolveUpdate();

    await waitFor(() => {
      expect(updateProfile).toHaveBeenCalledWith({
        name: "João Pedro",
        avatarColor: avatarPalette[2],
      });
    });

    updateProfile.mockRejectedValueOnce(new Error("db fail"));
    await fireEvent.press(screen.getByTestId("edit-profile-button"));
    await fireEvent.press(screen.getByTestId("save-profile-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível salvar o perfil.")
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("cancel-profile-button"));
  });

  it("shows unavailable biometrics helper, error message, disable flow and fallback initials", async () => {
    mockUseProfile.mockReturnValue({
      profile: { name: "   ", avatarColor: avatarPalette[1] },
      isLoaded: true,
      updateProfile,
      refreshProfile,
    });
    mockUseAppLock.mockReturnValue({
      isInitialized: true,
      isEnabled: true,
      isAvailable: false,
      isLocked: false,
      isObscured: false,
      isAuthenticating: false,
      errorMessage: "Erro biométrico.",
      enable: enableLock,
      disable: disableLock,
      unlock: jest.fn(),
      lockIssue: null,
      retry: jest.fn(),
      disableWithoutAuthentication: jest.fn(),
    });

    await render(<SettingsScreen />);

    expect(screen.getByText("EU")).toBeTruthy();
    expect(screen.getByTestId("biometrics-unavailable-text")).toBeTruthy();
    expect(screen.getByTestId("biometric-lock-error")).toBeTruthy();

    fireEvent(
      screen.getByTestId("biometric-lock-toggle"),
      "valueChange",
      false
    );
    expect(disableLock).toHaveBeenCalledTimes(1);
  });

  it("renders single-word profile initials correctly", async () => {
    mockUseProfile.mockReturnValue({
      profile: { name: "Carlos", avatarColor: avatarPalette[0] },
      isLoaded: true,
      updateProfile,
      refreshProfile,
    });

    await render(<SettingsScreen />);
    expect(screen.getByText("CA")).toBeTruthy();
  });

  it("handles biometric states, password validation, progress and export errors/success for backup export", async () => {
    await render(<SettingsScreen />);

    mockAuthenticateWithBiometrics.mockResolvedValueOnce("cancelled");
    await fireEvent.press(screen.getByTestId("export-backup-button"));
    expect(screen.getByTestId("export-backup-modal")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    expect(mockExportBackupFile).not.toHaveBeenCalled();
    expect(screen.queryByTestId("backup-error-text")).toBeNull();

    mockAuthenticateWithBiometrics.mockResolvedValueOnce("unavailable");
    await fireEvent.press(screen.getByTestId("export-backup-button"));
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      /Biometria ou senha do dispositivo indisponível/
    );
    expect(mockExportBackupFile).not.toHaveBeenCalled();

    mockAuthenticateWithBiometrics.mockResolvedValueOnce("error");
    await fireEvent.press(screen.getByTestId("export-backup-button"));
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      /Não foi possível validar sua biometria\./
    );
    expect(mockExportBackupFile).not.toHaveBeenCalled();

    mockExportBackupFile.mockRejectedValueOnce(
      new DatabaseError("VALIDATION_ERROR", "Compartilhamento indisponível.")
    );
    await fireEvent.press(screen.getByTestId("export-backup-button"));
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      "Compartilhamento indisponível."
    );

    mockExportBackupFile.mockRejectedValueOnce(new Error("io fail"));
    await fireEvent.press(screen.getByTestId("export-backup-button"));
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      "Não foi possível exportar o backup."
    );

    // Cancel export modal before confirming
    await fireEvent.press(screen.getByTestId("export-backup-button"));
    expect(screen.getByTestId("export-backup-modal")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("cancel-export-button"));
    await waitFor(() => {
      expect(screen.queryByTestId("export-backup-modal")).toBeNull();
    });

    // Toggle password protection ON, test warning & validation, toggle OFF & back ON
    await fireEvent.press(screen.getByTestId("export-backup-button"));
    await fireEvent(
      screen.getByTestId("export-password-toggle"),
      "valueChange",
      true
    );
    expect(screen.getByTestId("export-password-warning")).toHaveTextContent(
      "Sem a senha não será possível restaurar este backup."
    );

    await fireEvent.changeText(
      screen.getByTestId("export-password-input"),
      "123"
    );
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    expect(screen.getByTestId("export-password-error")).toHaveTextContent(
      "A senha deve ter pelo menos 8 caracteres."
    );

    await fireEvent.changeText(
      screen.getByTestId("export-password-input"),
      "senha1234"
    );
    expect(screen.queryByTestId("export-password-error")).toBeNull();
    await fireEvent.changeText(
      screen.getByTestId("export-password-confirm-input"),
      "outra1234"
    );
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    expect(screen.getByTestId("export-password-error")).toHaveTextContent(
      "As senhas não coincidem."
    );

    // Clear error on confirm input change, toggle OFF then ON again
    await fireEvent.changeText(
      screen.getByTestId("export-password-confirm-input"),
      "senha1234"
    );
    expect(screen.queryByTestId("export-password-error")).toBeNull();
    await fireEvent(
      screen.getByTestId("export-password-toggle"),
      "valueChange",
      false
    );
    expect(screen.queryByTestId("export-password-input")).toBeNull();
    await fireEvent(
      screen.getByTestId("export-password-toggle"),
      "valueChange",
      true
    );
    await fireEvent.changeText(
      screen.getByTestId("export-password-input"),
      "senha-forte-9"
    );
    await fireEvent.changeText(
      screen.getByTestId("export-password-confirm-input"),
      "senha-forte-9"
    );

    let resolveExport!: () => void;
    mockExportBackupFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveExport = () =>
            resolve({
              fileName: "emdia.json",
              fileUri: "file:///cache/emdia.json",
            });
        })
    );
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    await waitFor(() => {
      expect(screen.getByTestId("export-backup-progress")).toBeTruthy();
      expect(screen.getByText("Criptografando backup...")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("cancel-export-button"));
    await fireEvent(screen.getByTestId("export-backup-modal"), "requestClose");
    expect(screen.getByTestId("export-backup-progress")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    expect(mockAuthenticateWithBiometrics).toHaveBeenCalledTimes(6);
    expect(mockExportBackupFile).toHaveBeenLastCalledWith(
      mockDb,
      expect.any(Date),
      { password: "senha-forte-9" }
    );

    resolveExport();
    await waitFor(() => {
      expect(screen.getByTestId("backup-success-text")).toHaveTextContent(
        "Backup exportado com sucesso."
      );
    });
  });

  it("handles encrypted backup restore modal with wrong password, cancel, and valid unlock", async () => {
    const envelope = await encryptBackupJson(
      buildValidBackupJson(1),
      "chave-secreta-8",
      MIN_BACKUP_PBKDF2_ITERATIONS
    );

    await render(<SettingsScreen />);

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "protegido.json",
      content: JSON.stringify(envelope),
    });

    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("decrypt-backup-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("decrypt-backup-filename")).toHaveTextContent(
      /protegido\.json/
    );

    await fireEvent.press(screen.getByTestId("confirm-decrypt-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-password-error")).toHaveTextContent(
        "Informe a senha do backup."
      );
    });

    await fireEvent.changeText(
      screen.getByTestId("restore-password-input"),
      "senha-errada"
    );
    await fireEvent.press(screen.getByTestId("confirm-decrypt-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-password-error")).toHaveTextContent(
        "Senha incorreta ou arquivo corrompido"
      );
    });

    await fireEvent.press(screen.getByTestId("cancel-decrypt-button"));
    await waitFor(() => {
      expect(screen.queryByTestId("decrypt-backup-modal")).toBeNull();
    });

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "protegido.json",
      content: JSON.stringify(envelope),
    });
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("decrypt-backup-modal")).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("restore-password-input"),
      "chave-secreta-8"
    );
    await fireEvent.press(screen.getByTestId("confirm-decrypt-button"));

    await waitFor(() => {
      expect(screen.getByTestId("restore-backup-modal")).toBeTruthy();
      expect(screen.getByTestId("restore-backup-summary")).toHaveTextContent(
        /protegido\.json/
      );
    });
  });

  it("handles biometric states, invalid files, cancel and confirm flows for backup restore", async () => {
    await render(<SettingsScreen />);

    mockAuthenticateWithBiometrics.mockResolvedValueOnce("cancelled");
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    expect(mockPickBackupFile).not.toHaveBeenCalled();
    expect(screen.queryByTestId("backup-error-text")).toBeNull();

    mockAuthenticateWithBiometrics.mockResolvedValueOnce("unavailable");
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      /Biometria ou senha do dispositivo indisponível/
    );

    mockAuthenticateWithBiometrics.mockResolvedValueOnce("error");
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      /Não foi possível validar sua biometria\./
    );

    mockPickBackupFile.mockResolvedValueOnce(null);
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    expect(screen.queryByTestId("restore-backup-modal")).toBeNull();

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "corrompido.json",
      content: "{invalid",
    });
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      "O arquivo de backup não contém um JSON válido."
    );

    mockPickBackupFile.mockRejectedValueOnce(new Error("picker crashed"));
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
      "Não foi possível validar o arquivo de backup."
    );

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "backup-valido.json",
      content: buildValidBackupJson(1),
    });
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-backup-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("restore-backup-summary")).toHaveTextContent(
      /backup-valido\.json/
    );

    await fireEvent.press(screen.getByTestId("cancel-restore-button"));
    expect(screen.queryByTestId("restore-backup-modal")).toBeNull();
    expect(mockCreateSafetyBackupFile).not.toHaveBeenCalled();

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "backup-valido.json",
      content: buildValidBackupJson(1),
    });
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-backup-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("cancel-restore-button")).toHaveStyle({
      minHeight: 46,
      paddingVertical: 10,
    });
    expect(screen.getByTestId("confirm-restore-button")).toHaveStyle({
      minHeight: 46,
      paddingVertical: 10,
    });

    mockCreateSafetyBackupFile.mockRejectedValueOnce(
      new DatabaseError("VALIDATION_ERROR", "Falha ao criar cópia.")
    );
    await fireEvent.press(screen.getByTestId("confirm-restore-button"));
    await waitFor(() => {
      expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
        "Falha ao criar cópia."
      );
    });

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "backup-valido.json",
      content: buildValidBackupJson(1),
    });
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-backup-modal")).toBeTruthy();
    });

    mockRestoreDatabaseBackup.mockRejectedValueOnce(new Error("db write fail"));
    await fireEvent.press(screen.getByTestId("confirm-restore-button"));
    await waitFor(() => {
      expect(screen.getByTestId("backup-error-text")).toHaveTextContent(
        "Não foi possível restaurar o backup."
      );
    });

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "backup-valido.json",
      content: buildValidBackupJson(1),
    });
    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-backup-modal")).toBeTruthy();
    });

    let resolveRestore!: () => void;
    mockRestoreDatabaseBackup.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRestore = () =>
            resolve({
              schemaVersion: 1,
              restoredCounts: {
                categories: 1,
                owners: 1,
                invoices: 0,
                goals: 0,
                investments: 0,
                app_settings: 0,
                category_budgets: 0,
                transactions: 0,
                installments: 0,
                installment_payments: 0,
                investment_contributions: 0,
              },
              recurrence: {
                createdInstallmentsCount: 0,
                deactivatedTransactionsCount: 0,
              },
            });
        })
    );

    await fireEvent.press(screen.getByTestId("confirm-restore-button"));
    await waitFor(() => {
      expect(screen.getByText("Restaurando...")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("cancel-restore-button"));
    await fireEvent.press(screen.getByTestId("confirm-restore-button"));

    resolveRestore();
    await waitFor(() => {
      expect(screen.getByTestId("backup-success-text")).toHaveTextContent(
        "Backup restaurado com sucesso."
      );
    });
    expect(mockCreateSafetyBackupFile).toHaveBeenCalledWith(mockDb);
    expect(invalidateQueries).toHaveBeenCalledTimes(7);
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: queryKeys.investments.all(),
    });
    expect(refreshProfile).toHaveBeenCalledTimes(1);
  });
});
