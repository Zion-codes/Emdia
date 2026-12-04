import { act, fireEvent, render, screen } from "@testing-library/react-native";
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Platform,
  Text,
} from "react-native";
import { ModalSheet } from "./ModalSheet";

describe("ModalSheet", () => {
  const originalOs = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: originalOs,
    });
  });

  it("renders title, content and handles close actions on Android", async () => {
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

    const onClose = jest.fn();
    await render(
      <ModalSheet
        visible
        onClose={onClose}
        title="Editar perfil"
        testID="sheet"
      >
        <Text>Campos</Text>
      </ModalSheet>
    );

    expect(screen.getByText("Editar perfil")).toBeTruthy();
    expect(screen.getByText("Campos")).toBeTruthy();
    expect(screen.getByTestId("sheet").props).toMatchObject({
      statusBarTranslucent: true,
      navigationBarTranslucent: true,
    });

    expect(screen.getByTestId("modal-sheet-kav")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("modal-sheet-content"));
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(onClose).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId("modal-sheet-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);

    expect(backCallback).not.toBeNull();
    expect(backCallback!({} as never)).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(3);

    addSpy.mockRestore();
  });

  it("renders without title on iOS and uses padding behavior", async () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "ios",
    });

    const onClose = jest.fn();
    await render(
      <ModalSheet visible onClose={onClose}>
        <Text>Sem título</Text>
      </ModalSheet>
    );

    expect(screen.queryByTestId("modal-sheet-close")).toBeNull();
    expect(screen.getByText("Sem título")).toBeTruthy();
    expect(screen.getByTestId("modal-sheet-kav")).toBeTruthy();
  });

  it("fires onDismiss after a committed close on Android", async () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "android",
    });
    const onDismiss = jest.fn();
    const view = await render(
      <ModalSheet
        visible
        onClose={jest.fn()}
        onDismiss={onDismiss}
        testID="dismiss-sheet"
      >
        <Text>Conteúdo</Text>
      </ModalSheet>
    );
    await view.rerender(
      <ModalSheet
        visible={false}
        onClose={jest.fn()}
        onDismiss={onDismiss}
        testID="dismiss-sheet"
      >
        <Text>Conteúdo</Text>
      </ModalSheet>
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("uses the native iOS dismiss event without a duplicate fallback", async () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "ios",
    });
    const onDismiss = jest.fn();
    const view = await render(
      <ModalSheet
        visible
        onClose={jest.fn()}
        onDismiss={onDismiss}
        testID="dismiss-sheet"
      >
        <Text>Conteúdo</Text>
      </ModalSheet>
    );
    const nativeDismiss = view.getByTestId("dismiss-sheet").props.onDismiss;

    await view.rerender(
      <ModalSheet
        visible={false}
        onClose={jest.fn()}
        onDismiss={onDismiss}
        testID="dismiss-sheet"
      >
        <Text>Conteúdo</Text>
      </ModalSheet>
    );
    expect(onDismiss).not.toHaveBeenCalled();
    nativeDismiss();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("forwards all close requests to requestClose when supplied", async () => {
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
    const onClose = jest.fn();
    const requestClose = jest.fn();
    await render(
      <ModalSheet
        visible
        onClose={onClose}
        requestClose={requestClose}
        title="Formulário"
        testID="request-close-sheet"
      >
        <Text>Conteúdo</Text>
      </ModalSheet>
    );

    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    await fireEvent.press(screen.getByTestId("modal-sheet-backdrop"));
    screen.getByTestId("request-close-sheet").props.onRequestClose();
    expect(backCallback).not.toBeNull();
    backCallback!({} as never);
    expect(requestClose).toHaveBeenCalledTimes(4);
    expect(onClose).not.toHaveBeenCalled();
    addSpy.mockRestore();
  });

  it("animates only newly opened sheets and follows live motion preferences", async () => {
    const close = jest.fn();
    const surface = (visible: boolean) => (
      <ModalSheet visible={visible} onClose={close} testID="motion-sheet">
        <Text>Painel</Text>
      </ModalSheet>
    );
    const listener = jest.mocked(
      AccessibilityInfo.addEventListener as (
        event: "reduceMotionChanged",
        callback: (enabled: boolean) => void
      ) => { remove: () => void }
    );
    listener.mockClear();
    const timing = jest.spyOn(Animated, "timing");
    try {
      const view = await render(surface(false));
      await view.rerender(surface(true));
      expect(timing).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          useNativeDriver: true,
          toValue: 0,
        })
      );
      timing.mockClear();
      const [, notify] = listener.mock.calls[0];
      const sheet = screen.getByTestId("motion-sheet");
      const content = screen.getByText("Painel");
      expect(sheet.props.animationType).toBe("none");
      await act(() => notify(true));
      expect(screen.getByTestId("motion-sheet")).toBe(sheet);
      expect(sheet.props.animationType).toBe("none");
      expect(screen.getByText("Painel")).toBe(content);
      await view.rerender(surface(false));
      await view.rerender(surface(true));
      expect(screen.getByText("Painel")).toBeTruthy();
      expect(timing).not.toHaveBeenCalled();
      await view.unmount();
      expect(listener.mock.results[0].value.remove).toHaveBeenCalled();
    } finally {
      timing.mockRestore();
    }
  });

  it("retains reduced motion when the initial preference is unavailable or stale", async () => {
    const preference = jest.mocked(AccessibilityInfo.isReduceMotionEnabled);
    let resolveInitial!: (enabled: boolean) => void;
    preference
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveInitial = resolve;
        })
      );
    const surface = (
      <ModalSheet visible onClose={jest.fn()}>
        <Text>Teste</Text>
      </ModalSheet>
    );
    const unavailable = await render(surface);
    expect(screen.getByText("Teste")).toBeTruthy();
    await unavailable.unmount();
    const pending = await render(surface);
    await pending.unmount();
    await act(() => resolveInitial(false));
  });
});
