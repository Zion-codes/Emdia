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
import * as ScreenCapture from "expo-screen-capture";
import { AppState, type AppStateStatus } from "react-native";
import {
  authenticateWithBiometrics,
  type BiometricAuthResult,
  checkBiometricAvailability,
  hasDeviceAuthentication,
} from "../shared/biometrics";
import { readStored, setStored } from "../shared/storage";

const BIOMETRIC_LOCK_KEY = "biometric_lock_enabled";
const SCREEN_CAPTURE_TAG = "emdia-app-lock";

function setScreenCaptureBlocked(blocked: boolean): void {
  const request = blocked
    ? ScreenCapture.preventScreenCaptureAsync(SCREEN_CAPTURE_TAG)
    : ScreenCapture.allowScreenCaptureAsync(SCREEN_CAPTURE_TAG);

  request.catch(() => {
    console.warn("Não foi possível atualizar a proteção de captura de tela.");
  });
}

export type LockIssue = "biometrics_unavailable" | "preference_unreadable";

type AppLockContextValue = {
  isInitialized: boolean;
  isEnabled: boolean;
  isAvailable: boolean;
  isLocked: boolean;
  isObscured: boolean;
  isAuthenticating: boolean;
  errorMessage: string | null;
  lockIssue: LockIssue | null;
  enable: () => Promise<boolean>;
  disable: () => Promise<boolean>;
  unlock: () => Promise<boolean>;
  retry: () => Promise<boolean>;
  disableWithoutAuthentication: () => Promise<boolean>;
};

const AppLockContext = createContext<AppLockContextValue | null>(null);

function getAuthErrorMessage(
  result: Exclude<BiometricAuthResult, "authenticated">
): string {
  if (result === "cancelled") {
    return "Autenticação cancelada. Toque no botão para tentar novamente.";
  }

  if (result === "unavailable") {
    return "Biometria indisponível neste dispositivo.";
  }

  return "Não foi possível validar sua biometria. Tente novamente.";
}

export function AppLockProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const [isInitialized, setIsInitialized] = useState(false);
  const [isEnabled, setIsEnabled] = useState(false);
  const [isAvailable, setIsAvailable] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [isObscured, setIsObscured] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockIssue, setLockIssue] = useState<LockIssue | null>(null);

  const isEnabledRef = useRef(false);
  const isAuthenticatingRef = useRef(false);
  const wentToBackgroundRef = useRef(false);
  const isCaptureBlockedRef = useRef(false);
  const lockIssueRef = useRef<LockIssue | null>(null);

  const updateLockIssue = useCallback((issue: LockIssue | null): void => {
    lockIssueRef.current = issue;
    setLockIssue(issue);
  }, []);

  const shouldBlockCapture = isEnabled || isLocked || lockIssue !== null;

  useEffect(() => {
    isEnabledRef.current = isEnabled;
  }, [isEnabled]);

  useEffect(() => {
    if (isCaptureBlockedRef.current === shouldBlockCapture) {
      return;
    }

    isCaptureBlockedRef.current = shouldBlockCapture;
    setScreenCaptureBlocked(shouldBlockCapture);
  }, [shouldBlockCapture]);

  useEffect(
    () => () => {
      if (isCaptureBlockedRef.current) {
        isCaptureBlockedRef.current = false;
        setScreenCaptureBlocked(false);
      }
    },
    []
  );

  const unlock = useCallback(async (): Promise<boolean> => {
    if (isAuthenticatingRef.current) {
      return false;
    }

    setErrorMessage(null);
    isAuthenticatingRef.current = true;
    setIsAuthenticating(true);

    try {
      const result = await authenticateWithBiometrics("Desbloquear o Em Dia");

      if (result === "authenticated") {
        updateLockIssue(null);
        setIsLocked(false);
        return true;
      }

      if (result === "unavailable" && !(await hasDeviceAuthentication())) {
        updateLockIssue("biometrics_unavailable");
        setIsAvailable(false);
        return false;
      }

      if (lockIssueRef.current === "biometrics_unavailable") {
        updateLockIssue(null);
      }
      setErrorMessage(
        getAuthErrorMessage(result === "unavailable" ? "error" : result)
      );
      return false;
    } finally {
      isAuthenticatingRef.current = false;
      setIsAuthenticating(false);
    }
  }, [updateLockIssue]);

  const retry = useCallback(async (): Promise<boolean> => {
    if (isAuthenticatingRef.current) {
      return false;
    }

    if (lockIssueRef.current === "preference_unreadable") {
      const stored = await readStored(BIOMETRIC_LOCK_KEY);

      if (!stored.ok) {
        return false;
      }

      if (stored.value !== "true") {
        updateLockIssue(null);
        setIsEnabled(false);
        isEnabledRef.current = false;
        setIsLocked(false);
        return true;
      }

      updateLockIssue(null);
    }

    return unlock();
  }, [unlock, updateLockIssue]);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([
      readStored(BIOMETRIC_LOCK_KEY),
      checkBiometricAvailability(),
    ]).then(([stored, available]) => {
      if (cancelled) {
        return;
      }

      const enabled = !stored.ok || stored.value === "true";
      if (!stored.ok) {
        updateLockIssue("preference_unreadable");
      }
      setIsAvailable(available);
      setIsEnabled(enabled);
      isEnabledRef.current = enabled;

      if (enabled) {
        setIsLocked(true);
        setIsInitialized(true);
        void unlock();
      } else {
        setIsInitialized(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [unlock, updateLockIssue]);

  useEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus): void => {
        if (nextState === "inactive") {
          if (isEnabledRef.current && !isAuthenticatingRef.current) {
            setIsObscured(true);
          }
          return;
        }

        if (nextState === "background") {
          if (isEnabledRef.current) {
            setIsObscured(true);
          }

          if (isEnabledRef.current && !isAuthenticatingRef.current) {
            wentToBackgroundRef.current = true;
            setIsLocked(true);
          }
          return;
        }

        if (nextState === "active") {
          setIsObscured(false);
        }

        if (
          nextState === "active" &&
          wentToBackgroundRef.current &&
          isEnabledRef.current &&
          !isAuthenticatingRef.current
        ) {
          wentToBackgroundRef.current = false;
          setIsLocked(true);
          void unlock();
        }
      }
    );

    return () => {
      subscription.remove();
    };
  }, [unlock]);

  const enable = useCallback(async (): Promise<boolean> => {
    if (isAuthenticatingRef.current) {
      return false;
    }

    setErrorMessage(null);
    isAuthenticatingRef.current = true;
    setIsAuthenticating(true);

    try {
      const available = await checkBiometricAvailability();
      setIsAvailable(available);

      if (!available) {
        setErrorMessage(
          "Biometria não disponível ou não cadastrada neste dispositivo."
        );
        return false;
      }

      const result = await authenticateWithBiometrics(
        "Confirmar biometria para ativar o bloqueio"
      );

      if (result === "authenticated") {
        await setStored(BIOMETRIC_LOCK_KEY, "true");
        setIsEnabled(true);
        isEnabledRef.current = true;
        return true;
      }

      setErrorMessage(getAuthErrorMessage(result));
      return false;
    } finally {
      isAuthenticatingRef.current = false;
      setIsAuthenticating(false);
    }
  }, []);

  const disableWithoutAuthentication =
    useCallback(async (): Promise<boolean> => {
      if (
        isAuthenticatingRef.current ||
        lockIssueRef.current !== "biometrics_unavailable"
      ) {
        return false;
      }

      if (await hasDeviceAuthentication()) {
        return unlock();
      }

      await setStored(BIOMETRIC_LOCK_KEY, "false");
      updateLockIssue(null);
      setErrorMessage(null);
      setIsEnabled(false);
      isEnabledRef.current = false;
      setIsAvailable(false);
      setIsLocked(false);
      return true;
    }, [unlock, updateLockIssue]);

  const disable = useCallback(async (): Promise<boolean> => {
    if (isAuthenticatingRef.current) {
      return false;
    }

    setErrorMessage(null);
    isAuthenticatingRef.current = true;
    setIsAuthenticating(true);

    try {
      const available = await checkBiometricAvailability();
      setIsAvailable(available);

      if (available || (await hasDeviceAuthentication())) {
        const result = await authenticateWithBiometrics(
          "Confirmar biometria para desativar o bloqueio"
        );

        if (result !== "authenticated") {
          setErrorMessage(getAuthErrorMessage(result));
          return false;
        }
      }

      await setStored(BIOMETRIC_LOCK_KEY, "false");
      setIsEnabled(false);
      isEnabledRef.current = false;
      setIsLocked(false);
      return true;
    } finally {
      isAuthenticatingRef.current = false;
      setIsAuthenticating(false);
    }
  }, []);

  return (
    <AppLockContext.Provider
      value={{
        isInitialized,
        isEnabled,
        isAvailable,
        isLocked,
        isObscured,
        isAuthenticating,
        errorMessage,
        lockIssue,
        enable,
        disable,
        unlock,
        retry,
        disableWithoutAuthentication,
      }}
    >
      {children}
    </AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockContextValue {
  const context = useContext(AppLockContext);

  if (!context) {
    throw new Error("useAppLock precisa estar dentro de AppLockProvider");
  }

  return context;
}
