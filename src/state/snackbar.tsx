import {
  AccessibilityInfo,
  AppState,
  Platform,
  type AppStateStatus,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type JSX,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DatabaseError } from "../database/errors";
import { useAppLock } from "./appLock";
import { Snackbar } from "../shared/components/Snackbar";

const LIFETIME_MS = 10_000;
type UndoKind = "deletion" | "payment-reversal";
export type SnackbarUndo = { kind: UndoKind; run: () => Promise<void> };
export type ShowSuccessInput = { message: string; undo?: SnackbarUndo };
type SnackbarItem = ShowSuccessInput & { id: number; undoPending: boolean };
type SnackbarContextValue = {
  showSuccess: (input: ShowSuccessInput) => number;
  clear: () => void;
};

const EMPTY_SNACKBAR_CONTEXT: SnackbarContextValue = {
  showSuccess: () => -1,
  clear: () => undefined,
};
const SnackbarContext = createContext(EMPTY_SNACKBAR_CONTEXT);
let clearCurrentQueue: (() => void) | null = null;
export function clearPendingSnackbars(): void {
  clearCurrentQueue?.();
}

function followupMessage(kind: UndoKind): string {
  return kind === "deletion" ? "Exclusão desfeita" : "Estorno desfeito";
}

export function SnackbarProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const [queue, setQueue] = useState<SnackbarItem[]>([]);
  const [paused, setPaused] = useState(false);
  const [isScreenReaderEnabled, setScreenReaderEnabled] = useState(false);
  const sequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadline = useRef(0);
  const remainingRef = useRef(LIFETIME_MS);
  const undoLock = useRef(false);
  const announced = useRef<number | null>(null);
  const appState = useRef<AppStateStatus>(AppState.currentState);
  const insets = useSafeAreaInsets();
  const { isLocked, isObscured } = useAppLock();
  const queryClient = useQueryClient();
  const active = queue[0];
  const activeId = active?.id;

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    remainingRef.current = LIFETIME_MS;
    setQueue([]);
  }, []);
  useEffect(() => {
    clearCurrentQueue = clear;
    return () => {
      clearCurrentQueue = null;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      remainingRef.current = LIFETIME_MS;
    };
  }, [clear]);

  const showSuccess = useCallback((input: ShowSuccessInput) => {
    const id = ++sequence.current;
    setQueue((current) => [...current, { ...input, id, undoPending: false }]);
    return id;
  }, []);

  const dismiss = useCallback((id: number) => {
    setQueue((current) => current.filter((item) => item.id !== id));
    remainingRef.current = LIFETIME_MS;
  }, []);

  const pause = useCallback(() => {
    setPaused(true);
  }, []);
  const resume = useCallback(() => {
    setPaused(false);
  }, []);

  const runUndo = useCallback(
    async (item: SnackbarItem) => {
      if (undoLock.current) return;
      const undo = item.undo as SnackbarUndo;
      undoLock.current = true;
      pause();
      setQueue((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, undoPending: true } : entry
        )
      );
      try {
        await undo.run();
        await Promise.all(
          [
            "transactions",
            "monthly-summary",
            "invoices",
            "invoice-summary",
            "categories",
          ].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
        );
        setQueue((current) => [
          ...current.filter((entry) => entry.id !== item.id),
          {
            id: ++sequence.current,
            message: followupMessage(undo.kind),
            undoPending: false,
          },
        ]);
        remainingRef.current = LIFETIME_MS;
      } catch (error) {
        const message =
          error instanceof DatabaseError && error.code === "CONFLICT"
            ? "Não foi possível desfazer esta ação porque os dados foram alterados"
            : "Não foi possível desfazer";
        setQueue((current) =>
          current.map((entry) =>
            entry.id === item.id
              ? { ...entry, message, undoPending: false }
              : entry
          )
        );
        remainingRef.current = LIFETIME_MS;
      } finally {
        undoLock.current = false;
        resume();
      }
    },
    [pause, queryClient, resume]
  );

  useEffect(() => {
    let mounted = true;
    Promise.resolve(AccessibilityInfo.isScreenReaderEnabled())
      .then((enabled) => {
        if (mounted) setScreenReaderEnabled(Boolean(enabled));
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(
      "screenReaderChanged",
      setScreenReaderEnabled
    );
    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      const previous = appState.current;
      appState.current = next;
      if (previous === "active" && next !== "active") clear();
    });
    return () => subscription?.remove?.();
  }, [clear]);

  useEffect(() => {
    if (isLocked || isObscured) queueMicrotask(clear);
  }, [clear, isLocked, isObscured]);
  useEffect(() => {
    if (!activeId || isLocked || isObscured || paused || isScreenReaderEnabled)
      return;
    const delay = remainingRef.current;
    deadline.current = Date.now() + delay;
    timer.current = setTimeout(() => {
      timer.current = null;
      remainingRef.current = LIFETIME_MS;
      dismiss(activeId);
    }, delay);
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
        remainingRef.current = Math.max(0, deadline.current - Date.now());
      }
    };
  }, [activeId, dismiss, isLocked, isObscured, isScreenReaderEnabled, paused]);

  useEffect(() => {
    if (
      !active ||
      announced.current === active.id ||
      Platform.OS === "web" ||
      Platform.OS === "android"
    )
      return;
    announced.current = active.id;
    AccessibilityInfo.announceForAccessibility(active.message);
  }, [active]);

  const value: SnackbarContextValue = { showSuccess, clear };
  return (
    <SnackbarContext.Provider value={value}>
      {children}
      {active && !isLocked && !isObscured ? (
        <Snackbar
          message={active.undoPending ? "Desfazendo…" : active.message}
          undoLabel={active.undo ? "Desfazer" : undefined}
          undoPending={active.undoPending}
          onUndo={
            active.undo
              ? () => {
                  void runUndo(active);
                }
              : undefined
          }
          onDismiss={() => dismiss(active.id)}
          onPause={pause}
          onResume={resume}
          bottomOffset={Math.max(88, insets.bottom + 76)}
        />
      ) : null}
    </SnackbarContext.Provider>
  );
}

export function useSnackbar(): SnackbarContextValue {
  return useContext(SnackbarContext);
}
