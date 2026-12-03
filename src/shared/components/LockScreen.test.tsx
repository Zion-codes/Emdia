import { fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, BackHandler, Platform } from "react-native";
import { useAppLock } from "../../state/appLock";
import { LockScreen } from "./LockScreen";

jest.mock("../../state/appLock", () => ({
  useAppLock: jest.fn(),
}));

const mockUseAppLock = jest.mocked(useAppLock);

describe("LockScreen", () => {
  const originalOs = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: originalOs,
    });
  });

  it("renders hidden modal when unlocked", async () => {
    mockUseAppLock.mockReturnValue({
      isInitialized: true,
      isEnabled: false,
      isAvailable: true,
      isLocked: false,
      isObscured: false,
      isAuthenticating: false,
      errorMessage: null,
      enable: jest.fn(),
      disable: jest.fn(),
      unlock: jest.fn(),
      lockIssue: null,
      retry: jest.fn(),
      disableWithoutAuthentication: jest.fn(),
    });

    await render(<LockScreen />);
    expect(screen.queryByTestId("lock-screen")).toBeNull();
  });

  it("renders native modal overlay, blocks Android back button, and triggers unlock", async () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "android",
    });

    let backCallback:
      Parameters<typeof BackHandler.addEventListener>[1] | null = null;
    const addSpy = jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((_eventName, callback) => {
        backCallback = callback;
        return { remove: jest.fn() };
      });

    const unlock = jest.fn().mockResolvedValue(true);
    mockUseAppLock.mockReturnValue({
      isInitialized: true,
      isEnabled: true,
      isAvailable: true,
      isLocked: true,
      isObscured: false,
      isAuthenticating: false,
      errorMessage: "Autenticação cancelada.",
      enable: jest.fn(),
      disable: jest.fn(),
      unlock,
      lockIssue: null,
      retry: jest.fn(),
      disableWithoutAuthentication: jest.fn(),
    });

    await render(<LockScreen />);

    expect(screen.getByTestId("lock-screen-modal")).toBeTruthy();
    expect(screen.getByTestId("lock-screen")).toBeTruthy();
    expect(screen.getByText("Em Dia bloqueado")).toBeTruthy();
    expect(screen.getByTestId("lock-screen-error")).toBeTruthy();
    expect(backCallback).not.toBeNull();
    expect(backCallback!({} as never)).toBe(true);

    await fireEvent(screen.getByTestId("lock-screen-modal"), "requestClose");
    expect(screen.getByTestId("lock-screen")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("lock-screen-unlock-button"));
    expect(unlock).toHaveBeenCalledTimes(1);

    addSpy.mockRestore();
  });

  it("disables unlock button while authenticating", async () => {
    const unlock = jest.fn().mockResolvedValue(true);
    mockUseAppLock.mockReturnValue({
      isInitialized: true,
      isEnabled: true,
      isAvailable: true,
      isLocked: true,
      isObscured: false,
      isAuthenticating: true,
      errorMessage: null,
      enable: jest.fn(),
      disable: jest.fn(),
      unlock,
      lockIssue: null,
      retry: jest.fn(),
      disableWithoutAuthentication: jest.fn(),
    });

    await render(<LockScreen />);

    expect(screen.getByText("Validando...")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("lock-screen-unlock-button"));
    expect(unlock).not.toHaveBeenCalled();
  });

  function mockIssue(
    lockIssue: "biometrics_unavailable" | "preference_unreadable",
    overrides: Partial<ReturnType<typeof useAppLock>> = {}
  ): {
    retry: jest.Mock;
    disableWithoutAuthentication: jest.Mock;
    unlock: jest.Mock;
  } {
    const retry = jest.fn().mockResolvedValue(true);
    const unlock = jest.fn().mockResolvedValue(true);
    const disableWithoutAuthentication = jest.fn().mockResolvedValue(true);
    mockUseAppLock.mockReturnValue({
      isInitialized: true,
      isEnabled: true,
      isAvailable: false,
      isLocked: true,
      isObscured: false,
      isAuthenticating: false,
      errorMessage: null,
      lockIssue,
      enable: jest.fn(),
      disable: jest.fn(),
      unlock,
      retry,
      disableWithoutAuthentication,
      ...overrides,
    });
    return { retry, unlock, disableWithoutAuthentication };
  }

  it("explains removed biometrics, retries and confirms before disabling", async () => {
    const { retry, unlock, disableWithoutAuthentication } = mockIssue(
      "biometrics_unavailable"
    );
    const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});

    await render(<LockScreen />);

    expect(screen.getByTestId("lock-screen-issue")).toHaveTextContent(
      "A biometria ou o bloqueio de tela do aparelho foi removido. Configure novamente nas configurações do aparelho e toque em Tentar novamente."
    );
    expect(screen.getByText("Tentar novamente")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("lock-screen-unlock-button"));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(unlock).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("lock-screen-disable-button"));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(disableWithoutAuthentication).not.toHaveBeenCalled();

    const [title, message, buttons] = alertSpy.mock.calls[0];
    expect(title).toBe("Desativar bloqueio?");
    expect(message).toBe(
      "Sem biometria nem senha no aparelho, o Em Dia ficará visível para quem estiver com ele. Desativar o bloqueio?"
    );
    expect(buttons?.[0]).toMatchObject({ style: "cancel" });
    expect(buttons?.[0].onPress).toBeUndefined();
    expect(buttons?.[1]).toMatchObject({ style: "destructive" });
    buttons?.[1].onPress?.();
    expect(disableWithoutAuthentication).toHaveBeenCalledTimes(1);

    alertSpy.mockRestore();
  });

  it("shows the unreadable preference message without the disable option", async () => {
    const { retry } = mockIssue("preference_unreadable");

    await render(<LockScreen />);

    expect(screen.getByTestId("lock-screen-issue")).toHaveTextContent(
      "Não foi possível verificar o bloqueio."
    );
    expect(screen.queryByTestId("lock-screen-disable-button")).toBeNull();

    await fireEvent.press(screen.getByTestId("lock-screen-unlock-button"));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("disables issue actions while authenticating", async () => {
    const { retry } = mockIssue("biometrics_unavailable", {
      isAuthenticating: true,
    });

    await render(<LockScreen />);

    await fireEvent.press(screen.getByTestId("lock-screen-unlock-button"));
    await fireEvent.press(screen.getByTestId("lock-screen-disable-button"));
    expect(retry).not.toHaveBeenCalled();
  });
});
