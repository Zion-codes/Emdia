import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import {
  AccessibilityInfo,
  AppState,
  Platform,
  Pressable,
  Text,
} from "react-native";
import { DatabaseError } from "../database/errors";
import {
  clearPendingSnackbars,
  SnackbarProvider,
  useSnackbar,
} from "./snackbar";

jest.mock("./appLock", () => ({
  useAppLock: () => ({ isLocked: false, isObscured: false }),
}));
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQueryClient: () => ({
    invalidateQueries: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

function Harness(): React.JSX.Element {
  const { showSuccess } = useSnackbar();
  return (
    <Pressable
      testID="enqueue"
      onPress={() => showSuccess({ message: "Lançamento criado" })}
    >
      <Text>enqueue</Text>
    </Pressable>
  );
}

function FallbackHarness(): React.JSX.Element {
  const { clear, showSuccess } = useSnackbar();
  return (
    <Pressable
      testID="fallback-clear"
      onPress={() => {
        showSuccess({ message: "sem provider" });
        clear();
      }}
    >
      <Text>clear</Text>
    </Pressable>
  );
}

describe("Snackbar lifecycle", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("pauses expiration while touched and clears the queue in background", async () => {
    const subscribe = jest.spyOn(AppState, "addEventListener");
    const view = await render(
      <SnackbarProvider>
        <Harness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("enqueue"));
    await fireEvent(screen.getByTestId("snackbar-message"), "touchStart");
    await act(async () => jest.advanceTimersByTime(15_000));
    expect(screen.getByTestId("snackbar")).toBeTruthy();
    await fireEvent(screen.getByTestId("snackbar-message"), "touchEnd");
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(screen.queryByTestId("snackbar")).toBeNull();

    await fireEvent.press(screen.getByTestId("enqueue"));
    const listener = subscribe.mock.calls[0]?.[1];
    await act(async () => {
      if (typeof listener === "function") {
        listener("active");
        listener("background");
      }
      await Promise.resolve();
    });
    expect(screen.queryByTestId("snackbar")).toBeNull();
    await view.unmount();
    subscribe.mockRestore();
  });

  it("announces each native message once, reports conflicts, and dismisses", async () => {
    const platform = jest.replaceProperty(Platform, "OS", "ios");
    const announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => undefined);
    const run = jest
      .fn()
      .mockRejectedValue(
        new DatabaseError("CONFLICT", "internal conflict detail")
      );
    function NativeHarness(): React.JSX.Element {
      const { showSuccess } = useSnackbar();
      return (
        <Pressable
          testID="native-enqueue"
          onPress={() =>
            showSuccess({
              message: "Lançamento excluído",
              undo: { kind: "deletion", run },
            })
          }
        >
          <Text>enqueue</Text>
        </Pressable>
      );
    }
    try {
      await render(
        <SnackbarProvider>
          <NativeHarness />
        </SnackbarProvider>
      );
      await fireEvent.press(screen.getByTestId("native-enqueue"));
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith("Lançamento excluído");
      await fireEvent.press(screen.getByTestId("snackbar-undo"));
      expect(
        await screen.findByText(
          "Não foi possível desfazer esta ação porque os dados foram alterados"
        )
      ).toBeTruthy();
      expect(announce).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByTestId("snackbar-dismiss"));
      expect(screen.queryByTestId("snackbar")).toBeNull();
    } finally {
      announce.mockRestore();
      platform.restore();
    }
  });

  it("clears the global queue, tolerates unavailable reader status, and guards the hook", async () => {
    clearPendingSnackbars();
    const reader = jest
      .spyOn(AccessibilityInfo, "isScreenReaderEnabled")
      .mockRejectedValue(new Error("unavailable"));
    const view = await render(
      <SnackbarProvider>
        <Harness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("enqueue"));
    await act(async () => clearPendingSnackbars());
    expect(screen.queryByTestId("snackbar")).toBeNull();
    await view.unmount();
    const log = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const standalone = await render(<FallbackHarness />);
    await fireEvent.press(screen.getByTestId("fallback-clear"));
    expect(standalone).toBeTruthy();
    log.mockRestore();
    reader.mockRestore();
  });

  it("ignores a reader status that resolves after unmount", async () => {
    let resolve!: (value: boolean) => void;
    const reader = jest
      .spyOn(AccessibilityInfo, "isScreenReaderEnabled")
      .mockReturnValue(
        new Promise<boolean>((done) => {
          resolve = done;
        })
      );
    const view = await render(
      <SnackbarProvider>
        <Harness />
      </SnackbarProvider>
    );
    await view.unmount();
    await act(async () => resolve(true));
    reader.mockRestore();
  });

  it("uses a polite live region on web", async () => {
    const platform = jest.replaceProperty(Platform, "OS", "web");
    try {
      await render(
        <SnackbarProvider>
          <Harness />
        </SnackbarProvider>
      );
      await fireEvent.press(screen.getByTestId("enqueue"));
      expect(screen.getByTestId("snackbar-message").props).toMatchObject({
        accessibilityRole: "summary",
        accessibilityLiveRegion: "polite",
        "aria-live": "polite",
        role: "status",
      });
    } finally {
      platform.restore();
    }
  });

  it("keeps an asynchronous reversal undo single-shot and reports completion", async () => {
    let finish!: () => void;
    const run = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    function ReversalHarness(): React.JSX.Element {
      const { showSuccess } = useSnackbar();
      return (
        <Pressable
          testID="reversal-enqueue"
          onPress={() =>
            showSuccess({
              message: "Pagamento estornado",
              undo: { kind: "payment-reversal", run },
            })
          }
        >
          <Text>enqueue</Text>
        </Pressable>
      );
    }
    await render(
      <SnackbarProvider>
        <ReversalHarness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("reversal-enqueue"));
    await fireEvent.press(screen.getByTestId("snackbar-undo"));
    await act(async () => Promise.resolve());
    expect(screen.getAllByText("Desfazendo…")).toHaveLength(2);
    await fireEvent.press(screen.getByTestId("snackbar-undo"));
    expect(run).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(await screen.findByText("Estorno desfeito")).toBeTruthy();
  });

  it("pauses the timeout while a screen reader is active", async () => {
    const reader = jest
      .spyOn(AccessibilityInfo, "isScreenReaderEnabled")
      .mockResolvedValue(true);
    try {
      await render(
        <SnackbarProvider>
          <Harness />
        </SnackbarProvider>
      );
      await fireEvent.press(screen.getByTestId("enqueue"));
      await act(async () => Promise.resolve());
      act(() => jest.advanceTimersByTime(15_000));
      expect(screen.getByTestId("snackbar")).toBeTruthy();
    } finally {
      reader.mockRestore();
    }
  });
});
