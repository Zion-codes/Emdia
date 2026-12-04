import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { ensureRecurringInstallments } from "../database";
import { useDatabase } from "./database";
import { invalidateFinance } from "../shared/query/invalidateFinance";
import { createDayRolloverWatcher } from "../shared/utils/dayRollover";

export function RecurrenceSync(): null {
  const db = useDatabase();
  const queryClient = useQueryClient();
  const inFlightRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    mountedRef.current = true;

    const executeSync = async (): Promise<void> => {
      try {
        const result = await ensureRecurringInstallments(db);
        if (
          mountedRef.current &&
          (result.createdInstallmentsCount > 0 ||
            result.deactivatedTransactionsCount > 0)
        ) {
          void invalidateFinance(queryClient);
        }
      } catch {
        return;
      }
    };

    const runSync = async (): Promise<void> => {
      if (inFlightRef.current) {
        return;
      }

      const pending = executeSync().finally(() => {
        inFlightRef.current = null;
      });
      inFlightRef.current = pending;
      await pending;
    };

    // Na virada do dia, parcelas passam a vencer e a recorrência do novo mês
    // precisa ser gerada: sincroniza e invalida sempre, mesmo sem parcelas novas.
    const syncAfterDayChange = async (): Promise<void> => {
      await inFlightRef.current;
      await runSync();
      if (mountedRef.current) {
        void invalidateFinance(queryClient);
      }
    };

    const dayWatcher = createDayRolloverWatcher(() => {
      void syncAfterDayChange();
    });

    void runSync();

    const subscription = AppState.addEventListener("change", (nextAppState) => {
      const previousAppState = appStateRef.current;
      appStateRef.current = nextAppState;

      if (previousAppState !== "active" && nextAppState === "active") {
        // O timer pode ter sido suspenso em segundo plano: confere o dia.
        if (!dayWatcher.check()) {
          void runSync();
        }
      }
    });

    return () => {
      mountedRef.current = false;
      dayWatcher.stop();
      subscription.remove();
    };
  }, [db, queryClient]);

  return null;
}
