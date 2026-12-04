import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import {
  BACKUP_APP,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupPayloadV1,
  decryptBackupPayload,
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
import { useDatabase } from "../../../state/database";
import { useProfile } from "../../../state/profile";
import { useBackupActions } from "./useBackupActions";

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: jest.fn(),
}));
jest.mock("../../../state/database", () => ({
  useDatabase: jest.fn(),
}));
jest.mock("../../../state/profile", () => ({
  useProfile: jest.fn(),
}));
jest.mock("../../../shared/biometrics", () => ({
  authenticateWithBiometrics: jest.fn(),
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
    decryptBackupPayload: jest.fn(actual.decryptBackupPayload),
    restoreDatabaseBackup: jest.fn(),
  };
});

const mockUseQueryClient = jest.mocked(useQueryClient);
const mockUseDatabase = jest.mocked(useDatabase);
const mockUseProfile = jest.mocked(useProfile);
const mockAuthenticateWithBiometrics = jest.mocked(authenticateWithBiometrics);
const mockExportBackupFile = jest.mocked(exportBackupFile);
const mockPickBackupFile = jest.mocked(pickBackupFile);
const mockCreateSafetyBackupFile = jest.mocked(createSafetyBackupFile);
const mockRestoreDatabaseBackup = jest.mocked(restoreDatabaseBackup);

function buildBackupJson(): string {
  const ts = "2026-01-10T10:00:00.000Z";
  const payload: BackupPayloadV1 = {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    backupVersion: BACKUP_VERSION,
    schemaVersion: 1,
    exportedAt: ts,
    data: {
      categories: [],
      owners: [
        {
          id: "owner-self",
          name: "Ana",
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

describe("useBackupActions guards", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseDatabase.mockReturnValue({} as SQLite.SQLiteDatabase);
    mockUseQueryClient.mockReturnValue({
      invalidateQueries: jest.fn().mockResolvedValue(undefined),
    } as unknown as ReturnType<typeof useQueryClient>);
    mockUseProfile.mockReturnValue({
      profile: { name: "Ana", avatarColor: "#000000" },
      isLoaded: true,
      updateProfile: jest.fn(),
      refreshProfile: jest.fn().mockResolvedValue(undefined),
    });
    mockAuthenticateWithBiometrics.mockResolvedValue("authenticated");
  });

  it("ignores concurrent exportBackup/startRestore and confirmRestore without pendingRestore or while confirming", async () => {
    const { result } = await renderHook(() => useBackupActions());

    await act(async () => {
      await result.current.confirmRestore();
    });
    expect(mockCreateSafetyBackupFile).not.toHaveBeenCalled();

    let resolveExport!: () => void;
    mockExportBackupFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveExport = () =>
            resolve({
              fileName: "a.json",
              fileUri: "file:///a.json",
            });
        })
    );

    let exportPromise!: Promise<void>;
    await act(async () => {
      exportPromise = result.current.exportBackup();
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.exportBackup();
      await result.current.startRestore();
    });
    expect(mockAuthenticateWithBiometrics).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveExport();
      await exportPromise;
    });

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "a.json",
      content: buildBackupJson(),
    });
    await act(async () => {
      await result.current.startRestore();
    });
    expect(result.current.pendingRestore).not.toBeNull();

    let resolveSafety!: () => void;
    mockCreateSafetyBackupFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSafety = () =>
            resolve({
              fileName: "s.json",
              fileUri: "file:///s.json",
            });
        })
    );
    mockRestoreDatabaseBackup.mockResolvedValueOnce({
      schemaVersion: 1,
      restoredCounts: {
        categories: 0,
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

    let confirmPromise!: Promise<void>;
    await act(async () => {
      confirmPromise = result.current.confirmRestore();
      await Promise.resolve();
    });

    await act(async () => {
      result.current.cancelRestore();
      await result.current.confirmRestore();
    });
    expect(mockCreateSafetyBackupFile).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSafety();
      await confirmPromise;
    });
    expect(result.current.pendingRestore).toBeNull();
  });

  it("should not restore when the encrypted safety backup cannot be created", async () => {
    const refreshProfile = jest.fn().mockResolvedValue(undefined);
    mockUseProfile.mockReturnValue({
      profile: { name: "Ana", avatarColor: "#000000" },
      isLoaded: true,
      updateProfile: jest.fn(),
      refreshProfile,
    });
    const { result } = await renderHook(() => useBackupActions());
    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "a.json",
      content: buildBackupJson(),
    });
    await act(async () => {
      await result.current.startRestore();
    });
    mockCreateSafetyBackupFile.mockRejectedValueOnce(
      new Error("keystore unavailable")
    );

    await act(async () => {
      await result.current.confirmRestore();
    });

    expect(mockRestoreDatabaseBackup).not.toHaveBeenCalled();
    expect(refreshProfile).not.toHaveBeenCalled();
    expect(result.current.pendingRestore).toBeNull();
    expect(result.current.feedback).toEqual({
      kind: "error",
      message: "Não foi possível restaurar o backup.",
    });
  });

  it("handles export modal open/close guards, password export, and encrypted restore lifecycle", async () => {
    const { result } = await renderHook(() => useBackupActions());

    await act(async () => {
      result.current.openExportModal();
    });
    expect(result.current.isExportModalOpen).toBe(true);

    let resolveExport!: () => void;
    mockExportBackupFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveExport = () =>
            resolve({
              fileName: "enc.json",
              fileUri: "file:///enc.json",
            });
        })
    );

    let exportPromise!: Promise<void>;
    await act(async () => {
      exportPromise = result.current.exportBackup({
        password: "minha-senha-secreta",
      });
      await Promise.resolve();
    });

    expect(result.current.isEncryptingExport).toBe(true);
    await act(async () => {
      result.current.openExportModal();
      result.current.closeExportModal();
    });
    expect(result.current.isExportModalOpen).toBe(true);

    await act(async () => {
      resolveExport();
      await exportPromise;
    });
    expect(result.current.isExportModalOpen).toBe(false);
    expect(mockExportBackupFile).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Date),
      { password: "minha-senha-secreta" }
    );

    await act(async () => {
      result.current.openExportModal();
    });
    await act(async () => {
      result.current.closeExportModal();
    });
    expect(result.current.isExportModalOpen).toBe(false);

    // No-op when no pending encrypted restore
    await act(async () => {
      expect(
        await result.current.submitEncryptedRestorePassword("qualquer")
      ).toBe(false);
    });

    const envelope = await encryptBackupJson(
      buildBackupJson(),
      "senha-backup-123",
      MIN_BACKUP_PBKDF2_ITERATIONS
    );

    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "protegido.json",
      content: JSON.stringify(envelope),
    });

    await act(async () => {
      await result.current.startRestore();
    });
    expect(result.current.pendingEncryptedRestore).not.toBeNull();
    expect(result.current.pendingRestore).toBeNull();

    // Empty password validation
    await act(async () => {
      expect(await result.current.submitEncryptedRestorePassword("")).toBe(
        false
      );
    });
    expect(result.current.decryptError).toBe("Informe a senha do backup.");

    // Unexpected (non-DatabaseError) failure maps to the generic message
    jest
      .mocked(decryptBackupPayload)
      .mockRejectedValueOnce(new Error("unexpected"));
    await act(async () => {
      expect(
        await result.current.submitEncryptedRestorePassword("qualquer-senha")
      ).toBe(false);
    });
    expect(result.current.decryptError).toBe(
      "Senha incorreta ou arquivo corrompido"
    );

    // Wrong password
    await act(async () => {
      expect(
        await result.current.submitEncryptedRestorePassword("senha-errada-1")
      ).toBe(false);
    });
    expect(result.current.decryptError).toBe(
      "Senha incorreta ou arquivo corrompido"
    );

    // Cancel clears pendingEncryptedRestore
    await act(async () => {
      result.current.cancelEncryptedRestore();
    });
    expect(result.current.pendingEncryptedRestore).toBeNull();
    expect(result.current.decryptError).toBeNull();

    // Re-pick and test in-flight guard + successful decrypt
    mockPickBackupFile.mockResolvedValueOnce({
      fileName: "protegido.json",
      content: JSON.stringify(envelope),
    });
    await act(async () => {
      await result.current.startRestore();
    });

    let releaseDecrypt!: () => void;
    jest.mocked(decryptBackupPayload).mockImplementationOnce(
      (envelopeArg, passwordArg, maxVersion) =>
        new Promise((resolve, reject) => {
          const actualDecrypt =
            jest.requireActual<typeof import("../../../database")>(
              "../../../database"
            ).decryptBackupPayload;
          releaseDecrypt = () => {
            actualDecrypt(envelopeArg, passwordArg, maxVersion).then(
              resolve,
              reject
            );
          };
        })
    );

    let decryptPromise!: Promise<boolean>;
    await act(async () => {
      decryptPromise =
        result.current.submitEncryptedRestorePassword("senha-backup-123");
      await Promise.resolve();
    });

    // Guarded while decrypting
    await act(async () => {
      result.current.cancelEncryptedRestore();
    });
    expect(result.current.pendingEncryptedRestore).not.toBeNull();
    releaseDecrypt();
    await act(async () => {
      expect(await result.current.submitEncryptedRestorePassword("x")).toBe(
        false
      );
    });

    await act(async () => {
      expect(await decryptPromise).toBe(true);
    });
    expect(result.current.pendingEncryptedRestore).toBeNull();
    expect(result.current.pendingRestore?.fileName).toBe("protegido.json");
  });
});
