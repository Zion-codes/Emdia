import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import { AppState, type AppStateStatus } from "react-native";
import { ensureRecurringInstallments } from "../database";
import { useDatabase } from "./database";
import { RecurrenceSync } from "./recurrence";

jest.mock("../database", () => ({
  ensureRecurringInstallments: jest.fn(),
}));

jest.mock("./database", () => ({
  useDatabase: jest.fn(),
}));

const mockEnsureRecurringInstallments = jest.mocked(
  ensureRecurringInstallments
);
const mockUseDatabase = jest.mocked(useDatabase);

function createMockDb(): SQLite.SQLiteDatabase {
  return {
    execAsync: jest.fn(),
  } as unknown as SQLite.SQLiteDatabase;
}

describe("RecurrenceSync", () => {
  let mockDb: SQLite.SQLiteDatabase;
  let queryClient: QueryClient;
  let appStateListener: ((state: AppStateStatus) => void) | null;
  let removeMock: jest.Mock;
  let originalCurrentState: AppStateStatus;

  beforeEach(() => {
    mockDb = createMockDb();
    mockUseDatabase.mockReturnValue(mockDb);
    queryClient = new QueryClient();
    appStateListener = null;
    removeMock = jest.fn();
    originalCurrentState = AppState.currentState;
    Object.defineProperty(AppState, "currentState", {
      configurable: true,
      value: "active",
    });

    jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_event, listener) => {
        appStateListener = listener as (state: AppStateStatus) => void;
        return {
          remove: removeMock,
        } as unknown as ReturnType<typeof AppState.addEventListener>;
      });
  });

  afterEach(() => {
    Object.defineProperty(AppState, "currentState", {
      configurable: true,
      value: originalCurrentState,
    });
    queryClient.clear();
  });

  function renderRecurrenceSync(): ReturnType<typeof render> {
    return render(
      <QueryClientProvider client={queryClient}>
        <RecurrenceSync />
      </QueryClientProvider>
    );
  }

  it("runs on startup and invalidates queries when installments are created or transactions deactivated", async () => {
    const invalidateSpy = jest
      .spyOn(queryClient, "invalidateQueries")
      .mockResolvedValue(undefined);

    mockEnsureRecurringInstallments.mockResolvedValueOnce({
      createdInstallmentsCount: 2,
      deactivatedTransactionsCount: 0,
    });

    await renderRecurrenceSync();

    await waitFor(() => {
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledWith(mockDb);
      expect(invalidateSpy).toHaveBeenCalledTimes(7);
    });

    mockEnsureRecurringInstallments.mockResolvedValueOnce({
      createdInstallmentsCount: 0,
      deactivatedTransactionsCount: 1,
    });

    await act(async () => {
      appStateListener?.("background");
      appStateListener?.("active");
    });

    await waitFor(() => {
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);
      expect(invalidateSpy).toHaveBeenCalledTimes(14);
    });
  });

  it("does not invalidate queries when nothing changed and ignores non-foreground transitions", async () => {
    const invalidateSpy = jest
      .spyOn(queryClient, "invalidateQueries")
      .mockResolvedValue(undefined);

    mockEnsureRecurringInstallments.mockResolvedValue({
      createdInstallmentsCount: 0,
      deactivatedTransactionsCount: 0,
    });

    await renderRecurrenceSync();

    await waitFor(() => {
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
    });
    expect(invalidateSpy).not.toHaveBeenCalled();

    await act(async () => {
      appStateListener?.("active");
      appStateListener?.("background");
      appStateListener?.("inactive");
    });

    expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("prevents concurrent executions while a sync is already in flight", async () => {
    let resolveFirst!: (value: {
      createdInstallmentsCount: number;
      deactivatedTransactionsCount: number;
    }) => void;
    const firstPromise = new Promise<{
      createdInstallmentsCount: number;
      deactivatedTransactionsCount: number;
    }>((resolve) => {
      resolveFirst = resolve;
    });

    mockEnsureRecurringInstallments.mockReturnValueOnce(firstPromise);

    await renderRecurrenceSync();

    expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);

    await act(async () => {
      appStateListener?.("background");
      appStateListener?.("active");
    });

    expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFirst({
        createdInstallmentsCount: 0,
        deactivatedTransactionsCount: 0,
      });
      await firstPromise;
    });

    mockEnsureRecurringInstallments.mockResolvedValueOnce({
      createdInstallmentsCount: 0,
      deactivatedTransactionsCount: 0,
    });

    await act(async () => {
      appStateListener?.("background");
      appStateListener?.("active");
    });

    await waitFor(() => {
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);
    });
  });

  it("handles errors without crashing and releases the concurrency lock", async () => {
    mockEnsureRecurringInstallments
      .mockRejectedValueOnce(new Error("db failure"))
      .mockResolvedValueOnce({
        createdInstallmentsCount: 0,
        deactivatedTransactionsCount: 0,
      });

    await renderRecurrenceSync();

    await waitFor(() => {
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      appStateListener?.("background");
      appStateListener?.("active");
    });

    await waitFor(() => {
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);
    });
  });

  it("removes AppState listener on unmount and ignores post-unmount resolution", async () => {
    const invalidateSpy = jest
      .spyOn(queryClient, "invalidateQueries")
      .mockResolvedValue(undefined);

    let resolvePending!: (value: {
      createdInstallmentsCount: number;
      deactivatedTransactionsCount: number;
    }) => void;
    const pendingPromise = new Promise<{
      createdInstallmentsCount: number;
      deactivatedTransactionsCount: number;
    }>((resolve) => {
      resolvePending = resolve;
    });

    mockEnsureRecurringInstallments.mockReturnValueOnce(pendingPromise);

    const rendered = await renderRecurrenceSync();
    await rendered.unmount();

    expect(removeMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePending({
        createdInstallmentsCount: 3,
        deactivatedTransactionsCount: 0,
      });
      await pendingPromise;
    });

    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  describe("day rollover", () => {
    const NOTHING_CHANGED = {
      createdInstallmentsCount: 0,
      deactivatedTransactionsCount: 0,
    };
    const HOUR = 60 * 60 * 1000;

    async function renderAtNight(): Promise<ReturnType<typeof render>> {
      jest.setSystemTime(new Date(2026, 10, 15, 22, 0, 0));
      mockEnsureRecurringInstallments.mockResolvedValue(NOTHING_CHANGED);
      const rendered = await renderRecurrenceSync();
      await waitFor(() => {
        expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
      });
      return rendered;
    }

    it("syncs and invalidates the finance queries at local midnight, then schedules the next day", async () => {
      const invalidateSpy = jest
        .spyOn(queryClient, "invalidateQueries")
        .mockResolvedValue(undefined);
      await renderAtNight();
      expect(invalidateSpy).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(2 * HOUR - 1);
      });
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      await waitFor(() => {
        expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);
        expect(invalidateSpy).toHaveBeenCalledTimes(7);
      });

      await act(async () => {
        jest.advanceTimersByTime(24 * HOUR);
      });
      await waitFor(() => {
        expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(3);
        expect(invalidateSpy).toHaveBeenCalledTimes(14);
      });
    });

    it("waits for a sync already in flight before syncing the new day", async () => {
      const invalidateSpy = jest
        .spyOn(queryClient, "invalidateQueries")
        .mockResolvedValue(undefined);
      let resolveFirst!: (value: typeof NOTHING_CHANGED) => void;
      const firstPromise = new Promise<typeof NOTHING_CHANGED>((resolve) => {
        resolveFirst = resolve;
      });
      jest.setSystemTime(new Date(2026, 10, 15, 23, 59, 0));
      mockEnsureRecurringInstallments.mockReturnValueOnce(firstPromise);
      mockEnsureRecurringInstallments.mockResolvedValue(NOTHING_CHANGED);
      await renderRecurrenceSync();

      await act(async () => {
        jest.advanceTimersByTime(60 * 1000);
      });
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).not.toHaveBeenCalled();

      await act(async () => {
        resolveFirst(NOTHING_CHANGED);
        await firstPromise;
      });
      await waitFor(() => {
        expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);
        expect(invalidateSpy).toHaveBeenCalledTimes(7);
      });
    });

    it("checks the day when the app returns to the foreground after a suspended timer", async () => {
      const invalidateSpy = jest
        .spyOn(queryClient, "invalidateQueries")
        .mockResolvedValue(undefined);
      await renderAtNight();

      // Timers were suspended in the background: the clock moved on its own.
      jest.setSystemTime(new Date(2026, 10, 16, 8, 0, 0));
      await act(async () => {
        appStateListener?.("background");
        appStateListener?.("active");
      });

      await waitFor(() => {
        expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);
        expect(invalidateSpy).toHaveBeenCalledTimes(7);
      });
    });

    it("only runs the regular sync when the app returns on the same day", async () => {
      const invalidateSpy = jest
        .spyOn(queryClient, "invalidateQueries")
        .mockResolvedValue(undefined);
      await renderAtNight();

      await act(async () => {
        appStateListener?.("background");
        appStateListener?.("active");
      });

      await waitFor(() => {
        expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);
      });
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it("clears the midnight timer on unmount", async () => {
      const invalidateSpy = jest
        .spyOn(queryClient, "invalidateQueries")
        .mockResolvedValue(undefined);
      const rendered = await renderAtNight();
      const clearTimeoutSpy = jest.spyOn(globalThis, "clearTimeout");

      await rendered.unmount();
      expect(clearTimeoutSpy).toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(48 * HOUR);
      });
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).not.toHaveBeenCalled();
    });

    it("does not invalidate when the rollover sync finishes after unmount", async () => {
      const invalidateSpy = jest
        .spyOn(queryClient, "invalidateQueries")
        .mockResolvedValue(undefined);
      const rendered = await renderAtNight();

      let resolveSync!: (value: typeof NOTHING_CHANGED) => void;
      const syncPromise = new Promise<typeof NOTHING_CHANGED>((resolve) => {
        resolveSync = resolve;
      });
      mockEnsureRecurringInstallments.mockReturnValueOnce(syncPromise);

      await act(async () => {
        jest.advanceTimersByTime(2 * HOUR);
      });
      expect(mockEnsureRecurringInstallments).toHaveBeenCalledTimes(2);

      await rendered.unmount();
      await act(async () => {
        resolveSync(NOTHING_CHANGED);
        await syncPromise;
      });
      expect(invalidateSpy).not.toHaveBeenCalled();
    });
  });
});
