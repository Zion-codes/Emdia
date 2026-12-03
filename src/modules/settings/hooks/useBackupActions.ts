import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  type BackupPayloadV1,
  type BackupSummary,
  isDatabaseError,
  parseAndValidateBackup,
  restoreDatabaseBackup,
  summarizeBackup,
} from "../../../database";
import {
  createSafetyBackupFile,
  exportBackupFile,
  pickBackupFile,
} from "../../../shared/backupFiles";
import {
  authenticateWithBiometrics,
  type BiometricAuthResult,
} from "../../../shared/biometrics";
import { useDatabase } from "../../../state/database";
import { useProfile } from "../../../state/profile";

export interface PendingBackupRestore {
  fileName: string;
  payload: BackupPayloadV1;
  summary: BackupSummary;
}

export interface BackupFeedback {
  kind: "success" | "error";
  message: string;
}

export interface BackupActionsState {
  isExporting: boolean;
  isRestoring: boolean;
  isConfirmingRestore: boolean;
  isBusy: boolean;
  pendingRestore: PendingBackupRestore | null;
  feedback: BackupFeedback | null;
  exportBackup: () => Promise<void>;
  startRestore: () => Promise<void>;
  cancelRestore: () => void;
  confirmRestore: () => Promise<void>;
}

function getBiometricBlockedMessage(
  result: Exclude<BiometricAuthResult, "authenticated" | "cancelled">,
  actionLabel: string
): string {
  if (result === "unavailable") {
    return `Biometria ou senha do dispositivo indisponível. Não é possível ${actionLabel} sem autenticação.`;
  }
  return "Não foi possível validar sua biometria. Tente novamente.";
}

export function useBackupActions(): BackupActionsState {
  const db = useDatabase();
  const queryClient = useQueryClient();
  const { refreshProfile } = useProfile();

  const [isExporting, setIsExporting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isConfirmingRestore, setIsConfirmingRestore] = useState(false);
  const [pendingRestore, setPendingRestore] =
    useState<PendingBackupRestore | null>(null);
  const [feedback, setFeedback] = useState<BackupFeedback | null>(null);

  const isBusy = isExporting || isRestoring || isConfirmingRestore;

  const exportBackup = async (): Promise<void> => {
    if (isBusy) {
      return;
    }

    setFeedback(null);
    setIsExporting(true);

    try {
      const authResult = await authenticateWithBiometrics(
        "Confirme sua biometria para exportar o backup"
      );

      if (authResult === "cancelled") {
        return;
      }

      if (authResult !== "authenticated") {
        setFeedback({
          kind: "error",
          message: getBiometricBlockedMessage(authResult, "exportar o backup"),
        });
        return;
      }

      await exportBackupFile(db);
      setFeedback({
        kind: "success",
        message: "Backup exportado com sucesso.",
      });
    } catch (error) {
      setFeedback({
        kind: "error",
        message: isDatabaseError(error)
          ? error.message
          : "Não foi possível exportar o backup.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const startRestore = async (): Promise<void> => {
    if (isBusy) {
      return;
    }

    setFeedback(null);
    setIsRestoring(true);

    try {
      const authResult = await authenticateWithBiometrics(
        "Confirme sua biometria para restaurar o backup"
      );

      if (authResult === "cancelled") {
        return;
      }

      if (authResult !== "authenticated") {
        setFeedback({
          kind: "error",
          message: getBiometricBlockedMessage(authResult, "restaurar o backup"),
        });
        return;
      }

      const picked = await pickBackupFile();
      if (!picked) {
        return;
      }

      const payload = parseAndValidateBackup(picked.content);
      const summary = summarizeBackup(payload);

      setPendingRestore({
        fileName: picked.fileName,
        payload,
        summary,
      });
    } catch (error) {
      setFeedback({
        kind: "error",
        message: isDatabaseError(error)
          ? error.message
          : "Não foi possível validar o arquivo de backup.",
      });
    } finally {
      setIsRestoring(false);
    }
  };

  const cancelRestore = (): void => {
    if (isConfirmingRestore) {
      return;
    }
    setPendingRestore(null);
  };

  const confirmRestore = async (): Promise<void> => {
    if (!pendingRestore || isConfirmingRestore) {
      return;
    }

    setFeedback(null);
    setIsConfirmingRestore(true);

    try {
      await createSafetyBackupFile(db);
      await restoreDatabaseBackup(db, pendingRestore.payload);
      await queryClient.invalidateQueries();
      await refreshProfile();
      setPendingRestore(null);
      setFeedback({
        kind: "success",
        message: "Backup restaurado com sucesso.",
      });
    } catch (error) {
      setPendingRestore(null);
      setFeedback({
        kind: "error",
        message: isDatabaseError(error)
          ? error.message
          : "Não foi possível restaurar o backup.",
      });
    } finally {
      setIsConfirmingRestore(false);
    }
  };

  return {
    isExporting,
    isRestoring,
    isConfirmingRestore,
    isBusy,
    pendingRestore,
    feedback,
    exportBackup,
    startRestore,
    cancelRestore,
    confirmRestore,
  };
}
