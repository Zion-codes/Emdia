import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import {
  BACKUP_APP,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupPayloadV1,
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
});
