import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { AccessibilityInfo, BackHandler, Platform } from "react-native";
import {
  authenticateWithBiometrics,
  hasDeviceAuthentication,
} from "../biometrics";
import { DatabaseErrorScreen } from "./DatabaseErrorScreen";

jest.mock("../biometrics", () => ({
  authenticateWithBiometrics: jest.fn(),
  hasDeviceAuthentication: jest.fn(),
}));

const mockAuthenticate = jest.mocked(authenticateWithBiometrics);
const mockHasDeviceAuthentication = jest.mocked(hasDeviceAuthentication);

type BackListener = {
  callback: Parameters<typeof BackHandler.addEventListener>[1];
  active: boolean;
};

const ERROR_TITLE = "Não foi possível abrir seus dados";
const RESET_TITLE = "Redefinir dados locais?";
const AUTH_PROMPT = "Confirme sua identidade para redefinir os dados locais";

function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function title(): string {
  return screen.getByTestId("database-error-title").props.children;
}

async function renderScreen(
  onRetry: () => Promise<void> = jest.fn().mockRejectedValue(new Error("x")),
  onReset: () => Promise<void> = jest.fn().mockResolvedValue(undefined)
): Promise<void> {
  await render(<DatabaseErrorScreen onRetry={onRetry} onReset={onReset} />);
}

async function failRetry(): Promise<void> {
  await fireEvent.press(screen.getByTestId("database-error-retry-button"));
  await screen.findByTestId("database-error-retry-alert");
}

async function goToConfirmation(): Promise<void> {
  await failRetry();
  await fireEvent.press(screen.getByTestId("database-reset-start-button"));
  await fireEvent.press(screen.getByTestId("database-reset-continue-button"));
}

async function typeConfirmation(value: string): Promise<void> {
  await fireEvent.changeText(
    screen.getByTestId("database-reset-confirmation-input"),
    value
  );
}

async function pressTwiceQuickly(testID: string): Promise<void> {
  const { onClick } = screen.getByTestId(testID).props as {
    onClick: (event: unknown) => void;
  };
  const accessibilityClick = { nativeEvent: {}, target: 1, currentTarget: 1 };
  await act(async () => {
    onClick(accessibilityClick);
    onClick(accessibilityClick);
  });
}

function confirmButtonDisabled(): boolean | undefined {
  return screen.getByTestId("database-reset-confirm-button").props
    .accessibilityState.disabled;
}

describe("DatabaseErrorScreen", () => {
  const originalOs = Platform.OS;
  let listeners: BackListener[];
  let focusSpy: jest.SpyInstance;
  let announceSpy: jest.SpyInstance;

  beforeEach(() => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "android",
    });
    listeners = [];
    jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation((_eventName, callback) => {
        const listener: BackListener = { callback, active: true };
        listeners.push(listener);
        return {
          remove: () => {
            listener.active = false;
          },
        };
      });
    focusSpy = jest
      .spyOn(AccessibilityInfo, "sendAccessibilityEvent")
      .mockImplementation(() => undefined);
    announceSpy = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => undefined);
    mockHasDeviceAuthentication.mockResolvedValue(true);
    mockAuthenticate.mockResolvedValue("authenticated");
  });

  afterEach(() => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: originalOs,
    });
    jest.restoreAllMocks();
  });

  async function pressBack(): Promise<boolean | null | undefined> {
    const active = listeners.filter((listener) => listener.active);
    if (active.length === 0) {
      return undefined;
    }
    let handled: boolean | null | undefined;
    await act(async () => {
      handled = active[active.length - 1].callback({} as never);
    });
    return handled;
  }

  it("should render the error step with header, message and retry button", async () => {
    await renderScreen();

    expect(screen.getByRole("header")).toHaveTextContent(ERROR_TITLE);
    expect(
      screen.getByText(
        "O Em dia não conseguiu abrir os dados salvos neste aparelho. Isso pode ser temporário. Tente novamente; se continuar, feche o app ou reinicie o aparelho."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
    expect(screen.queryByTestId("database-reset-section")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(focusSpy.mock.calls[0][1]).toBe("focus");
  });

  it("should keep the card visible and busy while retrying and stay silent on success", async () => {
    const pending = deferred();
    const onRetry = jest.fn(() => pending.promise);
    await renderScreen(onRetry);

    await fireEvent.press(screen.getByTestId("database-error-retry-button"));

    const button = screen.getByTestId("database-error-retry-button");
    expect(button).toHaveTextContent("Abrindo dados…");
    expect(button.props.accessibilityState).toEqual({
      disabled: true,
      busy: true,
    });
    expect(screen.getByText(ERROR_TITLE)).toBeTruthy();

    await act(async () => {
      pending.resolve();
    });

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("database-reset-section")).toBeNull();
  });

  it("should show the alert and the reset section only after a failed retry", async () => {
    const pending = deferred();
    await renderScreen(jest.fn(() => pending.promise));

    await fireEvent.press(screen.getByTestId("database-error-retry-button"));
    expect(screen.queryByTestId("database-reset-section")).toBeNull();

    await act(async () => {
      pending.reject(new Error("still broken"));
    });

    const alert = screen.getByTestId("database-error-retry-alert");
    expect(alert).toHaveTextContent("Ainda não foi possível abrir os dados.");
    expect(alert.props.accessibilityRole).toBe("alert");
    expect(alert.props.accessibilityLiveRegion).toBe("polite");
    expect(announceSpy).toHaveBeenCalledWith(
      "Ainda não foi possível abrir os dados."
    );
    expect(screen.getByText("Se o problema continuar")).toBeTruthy();
    expect(
      screen.getByText(
        "Você pode redefinir os dados locais e começar do zero. Depois, restaure um backup exportado, se tiver um."
      )
    ).toBeTruthy();
    expect(screen.getByTestId("database-error-retry-button")).toHaveTextContent(
      "Tentar novamente"
    );
  });

  it("should hide the alert and disable the reset button during a new retry", async () => {
    const second = deferred();
    const onRetry = jest
      .fn()
      .mockRejectedValueOnce(new Error("first"))
      .mockImplementationOnce(() => second.promise);
    await renderScreen(onRetry);
    await failRetry();

    await fireEvent.press(screen.getByTestId("database-error-retry-button"));

    expect(screen.queryByTestId("database-error-retry-alert")).toBeNull();
    expect(
      screen.getByTestId("database-reset-start-button").props.accessibilityState
    ).toEqual({ disabled: true });

    await act(async () => {
      second.reject(new Error("second"));
    });

    expect(screen.getByTestId("database-error-retry-alert")).toBeTruthy();
  });

  it("should walk from the error step to the explanation and back", async () => {
    await renderScreen();
    await failRetry();
    focusSpy.mockClear();

    await fireEvent.press(
      screen.getByRole("button", { name: "Redefinir dados locais" })
    );

    expect(title()).toBe(RESET_TITLE);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        "Todos os lançamentos, cartões, categorias, responsáveis, metas e investimentos deste aparelho serão apagados."
      )
    ).toBeTruthy();
    expect(screen.getByText("Não é possível desfazer.")).toBeTruthy();
    expect(
      screen.getByText(
        "Backups exportados não são afetados. Depois, restaure em Ajustes > Backup."
      )
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));

    expect(title()).toBe(ERROR_TITLE);
    expect(focusSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("database-reset-section")).toBeTruthy();
  });

  it("should open the confirmation step with an accessible empty field and a disabled reset button", async () => {
    await renderScreen();
    await goToConfirmation();

    expect(title()).toBe(RESET_TITLE);
    expect(screen.getByText("Para confirmar, digite APAGAR")).toBeTruthy();
    const input = screen.getByLabelText("Para confirmar, digite APAGAR");
    expect(input.props.value).toBe("");
    expect(input.props.autoCapitalize).toBe("characters");
    expect(input.props.autoCorrect).toBe(false);
    expect(confirmButtonDisabled()).toBe(true);
    expect(
      screen.getByTestId("database-reset-confirm-button").props
        .accessibilityHint
    ).toBe("Digite APAGAR para habilitar");

    await typeConfirmation("APAGAR");

    expect(
      screen.getByTestId("database-reset-confirm-button").props
        .accessibilityHint
    ).toBeUndefined();

    await fireEvent.press(
      screen.getByTestId("database-reset-confirm-back-button")
    );
    expect(screen.getByTestId("database-reset-continue-button")).toBeTruthy();
  });

  it.each([
    ["APAGAR", false],
    ["apagar", false],
    ["  Apagar  ", false],
    ["APAGA", true],
    ["APAGAR TUDO", true],
    ["", true],
  ])(
    "should set the reset button disabled=%s for typed value %p",
    async (value, disabled) => {
      await renderScreen();
      await goToConfirmation();

      await typeConfirmation(value);

      expect(confirmButtonDisabled()).toBe(disabled);
    }
  );

  it("should reset without authentication when the device has none", async () => {
    mockHasDeviceAuthentication.mockResolvedValueOnce(false);
    const onReset = jest.fn().mockResolvedValue(undefined);
    await renderScreen(undefined, onReset);
    await goToConfirmation();
    await typeConfirmation("apagar");

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
    expect(mockAuthenticate).not.toHaveBeenCalled();
  });

  it("should authenticate and then show the resetting state with everything disabled", async () => {
    const pending = deferred();
    const onReset = jest.fn(() => pending.promise);
    await renderScreen(undefined, onReset);
    await goToConfirmation();
    await typeConfirmation("APAGAR");
    focusSpy.mockClear();

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
    expect(mockAuthenticate).toHaveBeenCalledWith(AUTH_PROMPT);
    const button = screen.getByTestId("database-reset-confirm-button");
    expect(button).toHaveTextContent("Redefinindo dados…");
    expect(button.props.accessibilityState).toEqual({
      disabled: true,
      busy: true,
    });
    expect(
      screen.getByTestId("database-reset-confirm-back-button").props
        .accessibilityState
    ).toEqual({ disabled: true });
    expect(
      screen.getByTestId("database-reset-confirmation-input").props.editable
    ).toBe(false);
    expect(focusSpy).not.toHaveBeenCalled();
    expect(announceSpy).toHaveBeenCalledWith("Redefinindo dados");
    expect(await pressBack()).toBe(true);
    expect(title()).toBe(RESET_TITLE);
    expect(screen.getByTestId("database-reset-confirm-button")).toBeTruthy();

    await act(async () => {
      pending.resolve();
    });
  });

  it("should stay on the confirmation step silently when authentication is cancelled", async () => {
    mockAuthenticate.mockResolvedValueOnce("cancelled");
    const onReset = jest.fn();
    await renderScreen(undefined, onReset);
    await goToConfirmation();
    await typeConfirmation("APAGAR");

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    await waitFor(() => expect(mockAuthenticate).toHaveBeenCalledTimes(1));
    expect(onReset).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(confirmButtonDisabled()).toBe(false);
  });

  it.each(["error", "unavailable"] as const)(
    "should show the identity alert when authentication returns %s",
    async (result) => {
      mockAuthenticate.mockResolvedValueOnce(result);
      const onReset = jest.fn();
      await renderScreen(undefined, onReset);
      await goToConfirmation();
      await typeConfirmation("APAGAR");

      await fireEvent.press(
        screen.getByTestId("database-reset-confirm-button")
      );

      const alert = await screen.findByTestId("database-reset-auth-alert");
      expect(alert).toHaveTextContent(
        "Não foi possível confirmar sua identidade. Tente novamente."
      );
      expect(alert.props.accessibilityRole).toBe("alert");
      expect(alert.props.accessibilityLiveRegion).toBe("polite");
      expect(announceSpy).toHaveBeenCalledWith(
        "Não foi possível confirmar sua identidade. Tente novamente."
      );
      expect(onReset).not.toHaveBeenCalled();

      await fireEvent.press(
        screen.getByTestId("database-reset-confirm-button")
      );

      await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
      expect(screen.queryByTestId("database-reset-auth-alert")).toBeNull();
    }
  );

  it("should disable the reset button while authentication is in progress", async () => {
    const pending = deferred();
    mockHasDeviceAuthentication.mockImplementationOnce(async () => {
      await pending.promise;
      return true;
    });
    await renderScreen();
    await goToConfirmation();
    await typeConfirmation("APAGAR");

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    expect(confirmButtonDisabled()).toBe(true);

    await act(async () => {
      pending.resolve();
    });
  });

  it("should show the reset failure alert and allow a new attempt", async () => {
    const onReset = jest
      .fn()
      .mockRejectedValueOnce(new Error("reset failed"))
      .mockResolvedValueOnce(undefined);
    await renderScreen(undefined, onReset);
    await goToConfirmation();
    await typeConfirmation("APAGAR");

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    const alert = await screen.findByTestId("database-reset-failure-alert");
    expect(alert).toHaveTextContent(
      "Não foi possível redefinir os dados locais. Feche o app e tente de novo."
    );
    expect(alert.props.accessibilityRole).toBe("alert");
    expect(alert.props.accessibilityLiveRegion).toBe("polite");
    expect(announceSpy).toHaveBeenCalledWith(
      "Não foi possível redefinir os dados locais. Feche o app e tente de novo."
    );
    expect(confirmButtonDisabled()).toBe(false);
    expect(
      screen.getByTestId("database-reset-confirmation-input").props.value
    ).toBe("APAGAR");

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    await waitFor(() => expect(onReset).toHaveBeenCalledTimes(2));
  });

  it("should call onRetry only once when retry is pressed twice quickly", async () => {
    const pending = deferred();
    const onRetry = jest
      .fn()
      .mockImplementationOnce(() => pending.promise)
      .mockResolvedValueOnce(undefined);
    await renderScreen(onRetry);
    await pressTwiceQuickly("database-error-retry-button");

    expect(onRetry).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.reject(new Error("still broken"));
    });
    await fireEvent.press(screen.getByTestId("database-error-retry-button"));

    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("should call onReset only once when reset is confirmed twice quickly", async () => {
    mockHasDeviceAuthentication.mockResolvedValue(false);
    const pending = deferred();
    const onReset = jest.fn(() => pending.promise);
    await renderScreen(undefined, onReset);
    await goToConfirmation();
    await typeConfirmation("APAGAR");
    await pressTwiceQuickly("database-reset-confirm-button");

    await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
    expect(mockHasDeviceAuthentication).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve();
    });
  });

  it("should reopen the data after a successful reset", async () => {
    const onRetry = jest
      .fn()
      .mockRejectedValueOnce(new Error("broken"))
      .mockResolvedValueOnce(undefined);
    const onReset = jest.fn().mockResolvedValue(undefined);
    await renderScreen(onRetry, onReset);
    await goToConfirmation();
    await typeConfirmation("APAGAR");

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(2));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("database-reset-failure-alert")).toBeNull();
  });

  it("should return to the error step with the retry alert when reopening fails after a reset", async () => {
    const onReset = jest.fn().mockResolvedValue(undefined);
    await renderScreen(undefined, onReset);
    await goToConfirmation();
    await typeConfirmation("APAGAR");

    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));

    expect(
      await screen.findByTestId("database-error-retry-alert")
    ).toHaveTextContent("Ainda não foi possível abrir os dados.");
    expect(title()).toBe(ERROR_TITLE);
    expect(screen.getByTestId("database-reset-section")).toBeTruthy();
    expect(screen.queryByTestId("database-reset-failure-alert")).toBeNull();
    expect(screen.getByTestId("database-error-retry-button")).toHaveTextContent(
      "Tentar novamente"
    );
  });

  it("should clear the typed confirmation when entering the step again", async () => {
    await renderScreen();
    await goToConfirmation();
    await typeConfirmation("APAGAR");

    await fireEvent.press(
      screen.getByTestId("database-reset-confirm-back-button")
    );
    await fireEvent.press(screen.getByTestId("database-reset-continue-button"));

    expect(
      screen.getByTestId("database-reset-confirmation-input").props.value
    ).toBe("");
  });

  it("should use the default Android back behavior on the error step and step back elsewhere", async () => {
    await renderScreen();
    await failRetry();

    expect(await pressBack()).toBeUndefined();

    await fireEvent.press(screen.getByTestId("database-reset-start-button"));
    expect(await pressBack()).toBe(true);
    expect(title()).toBe(ERROR_TITLE);
    expect(await pressBack()).toBeUndefined();

    await fireEvent.press(screen.getByTestId("database-reset-start-button"));
    await fireEvent.press(screen.getByTestId("database-reset-continue-button"));
    expect(
      screen.getByTestId("database-reset-confirmation-input")
    ).toBeTruthy();

    expect(await pressBack()).toBe(true);
    expect(screen.getByTestId("database-reset-continue-button")).toBeTruthy();
    expect(await pressBack()).toBe(true);
    expect(title()).toBe(ERROR_TITLE);
  });
});
