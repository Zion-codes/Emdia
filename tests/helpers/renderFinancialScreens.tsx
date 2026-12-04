import { NavigationContainer } from "@react-navigation/native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import { ReactNode } from "react";
import * as SQLite from "expo-sqlite";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as databaseClient from "../../src/database/client";
import { createTestDatabase } from "./inMemorySqlite";
import { AppearanceProvider } from "../../src/state/appearance";
import { AppLockProvider } from "../../src/state/appLock";
import { DatabaseProvider } from "../../src/state/database";
import { PrivacyProvider } from "../../src/state/privacy";
import { SnackbarProvider } from "../../src/state/snackbar";
import { ProfileProvider } from "../../src/state/profile";

/** Local mid-month noon, far from month and day boundaries. */
export const FIXED_NOW = new Date(2026, 10, 15, 12, 0, 0);

export interface FinancialTestDatabase {
  db: SQLite.SQLiteDatabase;
  /** Renders screens with a fresh QueryClient over the same database. */
  renderScreens: (screens: ReactNode) => Promise<QueryClient>;
  /** Unmounts the current tree, clears its cache and closes the database. */
  cleanup: () => Promise<void>;
}

function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
}

/**
 * Real providers over a real in-memory SQLite database. Only
 * `database/client.openDatabase` is spied, so hooks, repositories and
 * cache invalidation run as in production. The clock is pinned through the
 * fake timers that `tests/setup.ts` already installs for every test.
 */
export async function setupFinancialTestDatabase(
  now: Date = FIXED_NOW
): Promise<FinancialTestDatabase> {
  jest.setSystemTime(now);
  const db = await createTestDatabase();
  const openDatabaseSpy = jest
    .spyOn(databaseClient, "openDatabase")
    .mockResolvedValue(db);
  let mounted: { queryClient: QueryClient; unmount: () => unknown } | null =
    null;

  const unmountCurrent = async () => {
    if (!mounted) return;
    const current = mounted;
    mounted = null;
    await current.unmount();
    current.queryClient.clear();
  };

  return {
    db,
    renderScreens: async (screens) => {
      await unmountCurrent();
      const queryClient = createTestQueryClient();
      const rendered = await render(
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
                        <NavigationContainer>{screens}</NavigationContainer>
                      </ProfileProvider>
                    </SnackbarProvider>
                  </PrivacyProvider>
                </QueryClientProvider>
              </DatabaseProvider>
            </AppLockProvider>
          </AppearanceProvider>
        </SafeAreaProvider>
      );
      mounted = { queryClient, unmount: rendered.unmount };
      return queryClient;
    },
    cleanup: async () => {
      await unmountCurrent();
      openDatabaseSpy.mockRestore();
      await db.closeAsync();
    },
  };
}
