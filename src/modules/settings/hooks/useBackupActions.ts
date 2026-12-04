import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  type BackupPayloadV1,
  type BackupSummary,
  decryptBackupPayload,
  type EncryptedBackupEnvelopeV1,
  isDatabaseError,
  parseAndValidateBackup,
  parseEncryptedBackupEnvelope,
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
import { clearPendingSnackbars } from "../../../state/snackbar";
import { invalidateFinance } from "../../../shared/query/invalidateFinance";

export interface PendingBackupRestore {
  fileName: string;
  payload: BackupPayloadV1;
  summary: BackupSummary;
}

export interface PendingEncryptedRestore {
  fileName: string;
  envelope: EncryptedBackupEnvelopeV1;
}

export interface ExportBackupOptions {
  password?: string;
}

export interface BackupFeedback {
  kind: "success" | "error";
  message: string;
}

export interface BackupActionsState {
  isExportModalOpen: boolean;
  isExporting: boolean;
  isEncryptingExport: boolean;
  isRestoring: boolean;
  isDecryptingRestore: boolean;
  isConfirmingRestore: boolean;
  isBusy: boolean;
  pendingEncryptedRestore: PendingEncryptedRestore | null;
  decryptError: string | null;
  pendingRestore: PendingBackupRestore | null;
  feedback: BackupFeedback | null;
  openExportModal: () => void;
  closeExportModal: () => void;
  exportBackup: (options?: ExportBackupOptions) => Promise<void>;
  startRestore: () => Promise<void>;
  cancelEncryptedRestore: () => void;
  submitEncryptedRestorePassword: (password: string) => Promise<boolean>;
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

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isEncryptingExport, setIsEncryptingExport] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDecryptingRestore, setIsDecryptingRestore] = useState(false);
  const [isConfirmingRestore, setIsConfirmingRestore] = useState(false);
  const [pendingEncryptedRestore, setPendingEncryptedRestore] =
    useState<PendingEncryptedRestore | null>(null);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] =
    useState<PendingBackupRestore | null>(null);
  const [feedback, setFeedback] = useState<BackupFeedback | null>(null);

  const isBusy =
    isExporting || isRestoring || isDecryptingRestore || isConfirmingRestore;

  const openExportModal = (): void => {
    if (isBusy) {
      return;
    }
    setFeedback(null);
    setIsExportModalOpen(true);
  };

  const closeExportModal = (): void => {
    if (isExporting) {
      return;
    }
    setIsExportModalOpen(false);
  };

  const exportBackup = async (options?: ExportBackupOptions): Promise<void> => {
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
        setIsExportModalOpen(false);
        return;
      }

      if (authResult !== "authenticated") {
        setIsExportModalOpen(false);
        setFeedback({
          kind: "error",
          message: getBiometricBlockedMessage(authResult, "exportar o backup"),
        });
        return;
      }

      if (options?.password !== undefined) {
        setIsEncryptingExport(true);
        await exportBackupFile(db, new Date(), { password: options.password });
      } else {
        await exportBackupFile(db);
      }

      setIsExportModalOpen(false);
      setFeedback({
        kind: "success",
        message: "Backup exportado com sucesso.",
      });
    } catch (error) {
      setIsExportModalOpen(false);
      setFeedback({
        kind: "error",
        message: isDatabaseError(error)
          ? error.message
          : "Não foi possível exportar o backup.",
      });
    } finally {
      setIsEncryptingExport(false);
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

      const envelope = parseEncryptedBackupEnvelope(picked.content);
      if (envelope !== null) {
        setDecryptError(null);
        setPendingEncryptedRestore({
          fileName: picked.fileName,
          envelope,
        });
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

  const cancelEncryptedRestore = (): void => {
    if (isDecryptingRestore) {
      return;
    }
    setPendingEncryptedRestore(null);
    setDecryptError(null);
  };

  const submitEncryptedRestorePassword = async (
    password: string
  ): Promise<boolean> => {
    if (!pendingEncryptedRestore || isDecryptingRestore) {
      return false;
    }

    if (password.length === 0) {
      setDecryptError("Informe a senha do backup.");
      return false;
    }

    setDecryptError(null);
    setIsDecryptingRestore(true);

    try {
      const payload = await decryptBackupPayload(
        pendingEncryptedRestore.envelope,
        password
      );
      const summary = summarizeBackup(payload);
      const fileName = pendingEncryptedRestore.fileName;
      setPendingEncryptedRestore(null);
      setPendingRestore({
        fileName,
        payload,
        summary,
      });
      return true;
    } catch (error) {
      setDecryptError(
        isDatabaseError(error)
          ? error.message
          : "Senha incorreta ou arquivo corrompido"
      );
      return false;
    } finally {
      setIsDecryptingRestore(false);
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
      clearPendingSnackbars();
      await invalidateFinance(queryClient);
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
    isExportModalOpen,
    isExporting,
    isEncryptingExport,
    isRestoring,
    isDecryptingRestore,
    isConfirmingRestore,
    isBusy,
    pendingEncryptedRestore,
    decryptError,
    pendingRestore,
    feedback,
    openExportModal,
    closeExportModal,
    exportBackup,
    startRestore,
    cancelEncryptedRestore,
    submitEncryptedRestorePassword,
    cancelRestore,
    confirmRestore,
  };
}
