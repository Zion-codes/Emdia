import { NavigationContainer } from "@react-navigation/native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as LocalAuthentication from "expo-local-authentication";
import * as Sharing from "expo-sharing";
import * as SQLite from "expo-sqlite";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createInvoice,
  createTransaction,
  ENCRYPTED_BACKUP_FORMAT,
  exportDatabaseBackup,
  getSelfOwner,
  parseEncryptedBackupEnvelope,
  toLocalDateKey,
} from "../../../database";
import * as databaseClient from "../../../database/client";
import { HIDDEN_MONEY } from "../../../shared/utils/format";
import { AppearanceProvider } from "../../../state/appearance";
import { AppLockProvider } from "../../../state/appLock";
import { DatabaseProvider } from "../../../state/database";
import { PrivacyProvider } from "../../../state/privacy";
import { SnackbarProvider } from "../../../state/snackbar";
import { ProfileProvider } from "../../../state/profile";
import { avatarPalette } from "../../../theme/colors";
import { HomeScreen } from "../../home/screens/HomeScreen";
import { TransactionsScreen } from "../../transactions/screens/TransactionsScreen";
import { InvoicesScreen } from "../../invoices/screens/InvoicesScreen";
import { SettingsScreen } from "./SettingsScreen";

async function renderSettingsWithRealProviders(showFinances = false): Promise<{
  queryClient: QueryClient;
}> {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: Infinity,
      },
    },
  });

  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <AppearanceProvider>
        <AppLockProvider>
          <DatabaseProvider>
            <QueryClientProvider client={queryClient}>
              <PrivacyProvider>
                <SnackbarProvider>
                  <ProfileProvider>
                    <SettingsScreen />
                    {showFinances && (
                      <>
                        <NavigationContainer>
                          <HomeScreen />
                        </NavigationContainer>
                        <TransactionsScreen />
                        <InvoicesScreen />
                      </>
                    )}
                  </ProfileProvider>
                </SnackbarProvider>
              </PrivacyProvider>
            </QueryClientProvider>
          </DatabaseProvider>
        </AppLockProvider>
      </AppearanceProvider>
    </SafeAreaProvider>
  );

  return { queryClient };
}

describe("SettingsScreen integration with real in-memory SQLite", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
    jest.spyOn(databaseClient, "openDatabase").mockResolvedValue(db);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await db.closeAsync();
  });

  it("persists the edited profile in SQLite", async () => {
    const { queryClient } = await renderSettingsWithRealProviders();

    await waitFor(() => {
      expect(screen.getByTestId("settings-screen")).toBeTruthy();
      expect(screen.getByTestId("profile-name")).toHaveTextContent("Você");
    });

    await fireEvent.press(screen.getByTestId("edit-profile-button"));
    expect(screen.getByTestId("edit-profile-modal")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("profile-name-input"),
      "Maria Clara"
    );
    await fireEvent.press(
      screen.getByTestId(`avatar-color-${avatarPalette[2]}`)
    );
    await fireEvent.press(screen.getByTestId("save-profile-button"));

    await waitFor(() => {
      expect(screen.getByTestId("profile-name")).toHaveTextContent(
        "Maria Clara"
      );
    });

    const persistedOwner = await getSelfOwner(db);
    expect(persistedOwner?.name).toBe("Maria Clara");

    queryClient.clear();
  });

  it("hides and reveals amounts on all three financial screens", async () => {
    const owner = await getSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Cartão",
      dueDay: 10,
      limitAmount: 900,
    });
    await createTransaction(db, {
      type: "EXPENSE",
      name: "Mercado",
      amount: 123.45,
      dueDate: toLocalDateKey(new Date()),
      ownerId: owner!.id,
      invoiceId: invoice.id,
    });
    const { queryClient } = await renderSettingsWithRealProviders(true);
    const screens = ["home-screen", "transactions-screen", "invoices-screen"];
    async function expectAmountsVisible(): Promise<void> {
      await waitFor(() => {
        for (const id of screens) {
          const view = within(screen.getByTestId(id));
          expect(view.getAllByText(/123,45/).length).toBeGreaterThan(0);
          expect(
            view.queryAllByText(HIDDEN_MONEY, { exact: false })
          ).toHaveLength(0);
        }
      });
    }
    await expectAmountsVisible();
    await fireEvent.press(
      within(screen.getByTestId("settings-screen")).getByRole("button", {
        name: "Ocultar valores",
      })
    );
    for (const id of screens) {
      const view = within(screen.getByTestId(id));
      expect(view.queryAllByText(/R\$\s*[\d-]/)).toHaveLength(0);
      expect(
        view.getAllByText(HIDDEN_MONEY, { exact: false }).length
      ).toBeGreaterThan(0);
    }
    await fireEvent.press(
      screen.getByRole("button", { name: "Revelar valores" })
    );
    await expectAmountsVisible();
    queryClient.clear();
  });

  it("exports and restores a backup end-to-end with biometrics and SQLite refresh", async () => {
    const owner = await getSelfOwner(db);
    await createInvoice(db, {
      name: "Cartão Backup",
      dueDay: 15,
      limitAmount: 1200,
    });
    await createTransaction(db, {
      type: "EXPENSE",
      name: "Internet",
      amount: 99.9,
      dueDate: toLocalDateKey(new Date()),
      ownerId: owner!.id,
    });

    const exportedPayload = await exportDatabaseBackup(db);
    exportedPayload.data.owners = exportedPayload.data.owners.map((item) =>
      item.is_self === 1 ? { ...item, name: "Carlos Silva" } : item
    );

    const backupFile = new File(Paths.cache, "integration-restore.json");
    backupFile.create({ intermediates: true, overwrite: true });
    backupFile.write(JSON.stringify(exportedPayload));

    await db.execAsync("DELETE FROM transactions; DELETE FROM invoices;");

    jest
      .spyOn(LocalAuthentication, "authenticateAsync")
      .mockResolvedValue({ success: true });
    jest.spyOn(Sharing, "isAvailableAsync").mockResolvedValue(true);
    const shareSpy = jest
      .spyOn(Sharing, "shareAsync")
      .mockResolvedValue(undefined);
    jest.spyOn(DocumentPicker, "getDocumentAsync").mockResolvedValue({
      canceled: false,
      assets: [
        {
          name: "integration-restore.json",
          uri: backupFile.uri,
          lastModified: 1,
        },
      ],
    });

    const { queryClient } = await renderSettingsWithRealProviders();

    await waitFor(() => {
      expect(screen.getByTestId("settings-screen")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("export-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("export-backup-modal")).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("confirm-export-button"));
    await waitFor(() => {
      expect(shareSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("backup-success-text")).toHaveTextContent(
        "Backup exportado com sucesso."
      );
    });

    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-backup-modal")).toBeTruthy();
    });
    expect(screen.getByTestId("restore-backup-summary")).toHaveTextContent(
      /integration-restore\.json/
    );

    await fireEvent.press(screen.getByTestId("confirm-restore-button"));
    await waitFor(() => {
      expect(screen.getByTestId("backup-success-text")).toHaveTextContent(
        "Backup restaurado com sucesso."
      );
      expect(screen.getByTestId("profile-name")).toHaveTextContent(
        "Carlos Silva"
      );
    });

    const restoredOwner = await getSelfOwner(db);
    expect(restoredOwner?.name).toBe("Carlos Silva");
    const txRow = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM transactions WHERE deleted_at IS NULL"
    );
    expect(txRow?.name).toBe("Internet");

    queryClient.clear();
  });

  it("exports a password-protected backup and restores it end-to-end", async () => {
    const owner = await getSelfOwner(db);
    await createTransaction(db, {
      type: "EXPENSE",
      name: "Plano Protegido",
      amount: 75,
      dueDate: toLocalDateKey(new Date()),
      ownerId: owner!.id,
    });

    jest
      .spyOn(LocalAuthentication, "authenticateAsync")
      .mockResolvedValue({ success: true });
    jest.spyOn(Sharing, "isAvailableAsync").mockResolvedValue(true);

    let exportedContent = "";
    jest.spyOn(Sharing, "shareAsync").mockImplementation(async (uri) => {
      exportedContent = await new File(uri).text();
    });

    const { queryClient } = await renderSettingsWithRealProviders();

    await waitFor(() => {
      expect(screen.getByTestId("settings-screen")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("export-backup-button"));
    await fireEvent(
      screen.getByTestId("export-password-toggle"),
      "valueChange",
      true
    );
    await fireEvent.changeText(
      screen.getByTestId("export-password-input"),
      "SenhaForte!2026"
    );
    await fireEvent.changeText(
      screen.getByTestId("export-password-confirm-input"),
      "SenhaForte!2026"
    );
    await fireEvent.press(screen.getByTestId("confirm-export-button"));

    await waitFor(() => {
      expect(screen.getByTestId("backup-success-text")).toHaveTextContent(
        "Backup exportado com sucesso."
      );
    });

    const envelope = parseEncryptedBackupEnvelope(exportedContent);
    expect(envelope?.format).toBe(ENCRYPTED_BACKUP_FORMAT);

    await db.execAsync("DELETE FROM transactions;");

    const encryptedFile = new File(Paths.cache, "encrypted-e2e.json");
    encryptedFile.create({ intermediates: true, overwrite: true });
    encryptedFile.write(exportedContent);

    jest.spyOn(DocumentPicker, "getDocumentAsync").mockResolvedValue({
      canceled: false,
      assets: [
        {
          name: "encrypted-e2e.json",
          uri: encryptedFile.uri,
          lastModified: 1,
        },
      ],
    });

    await fireEvent.press(screen.getByTestId("restore-backup-button"));
    await waitFor(() => {
      expect(screen.getByTestId("decrypt-backup-modal")).toBeTruthy();
    });

    await fireEvent.changeText(
      screen.getByTestId("restore-password-input"),
      "SenhaErrada!2026"
    );
    await fireEvent.press(screen.getByTestId("confirm-decrypt-button"));
    await waitFor(() => {
      expect(screen.getByTestId("restore-password-error")).toHaveTextContent(
        "Senha incorreta ou arquivo corrompido"
      );
    });

    await fireEvent.changeText(
      screen.getByTestId("restore-password-input"),
      "SenhaForte!2026"
    );
    await fireEvent.press(screen.getByTestId("confirm-decrypt-button"));

    await waitFor(() => {
      expect(screen.getByTestId("restore-backup-modal")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("confirm-restore-button"));
    await waitFor(() => {
      expect(screen.getByTestId("backup-success-text")).toHaveTextContent(
        "Backup restaurado com sucesso."
      );
    });

    const txRow = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM transactions WHERE deleted_at IS NULL"
    );
    expect(txRow?.name).toBe("Plano Protegido");

    queryClient.clear();
  });
});
