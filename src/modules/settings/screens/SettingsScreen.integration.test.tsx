import { NavigationContainer } from "@react-navigation/native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createInvoice,
  createTransaction,
  getSelfOwner,
  toLocalDateKey,
} from "../../../database";
import * as databaseClient from "../../../database/client";
import { HIDDEN_MONEY } from "../../../shared/utils/format";
import { AppearanceProvider } from "../../../state/appearance";
import { AppLockProvider } from "../../../state/appLock";
import { DatabaseProvider } from "../../../state/database";
import { PrivacyProvider } from "../../../state/privacy";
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
      expect(screen.getByTestId("profile-name")).toHaveTextContent("EU");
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
});
