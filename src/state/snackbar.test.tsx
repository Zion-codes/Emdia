import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Pressable, Text } from "react-native";
import { queryKeys } from "../shared/query/queryKeys";
import { SnackbarProvider, useSnackbar } from "./snackbar";
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);

jest.mock("./appLock", () => ({
  useAppLock: () => ({ isLocked: false, isObscured: false }),
}));
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQueryClient: () => ({
    invalidateQueries: mockInvalidateQueries,
  }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

function SnackbarHarness(): React.JSX.Element {
  const { showSuccess, clear } = useSnackbar();
  const [count, setCount] = useState(0);
  return (
    <>
      <Pressable
        testID="enqueue"
        onPress={() => {
          setCount((value) => value + 1);
          showSuccess({ message: `Mensagem ${count + 1}` });
        }}
      >
        <Text>enqueue</Text>
      </Pressable>
      <Pressable testID="clear" onPress={clear}>
        <Text>clear</Text>
      </Pressable>
    </>
  );
}

describe("SnackbarProvider", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    mockInvalidateQueries.mockClear();
  });

  it("shows messages FIFO and expires each after ten seconds while visible", async () => {
    await render(
      <SnackbarProvider>
        <SnackbarHarness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("enqueue"));
    await fireEvent.press(screen.getByTestId("enqueue"));
    expect(screen.getByText("Mensagem 1")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(9_999);
    });
    expect(screen.getByText("Mensagem 1")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByText("Mensagem 2")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(screen.queryByTestId("snackbar")).toBeNull();
  });

  it("runs undo once and reports completion, with failure still retryable", async () => {
    const run = jest
      .fn()
      .mockRejectedValueOnce(new Error("failure"))
      .mockResolvedValue(undefined);
    function UndoHarness(): React.JSX.Element {
      const { showSuccess } = useSnackbar();
      return (
        <Pressable
          testID="undo-enqueue"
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
    await render(
      <SnackbarProvider>
        <UndoHarness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("undo-enqueue"));
    await fireEvent.press(screen.getByTestId("snackbar-undo"));
    expect(await screen.findByText("Não foi possível desfazer")).toBeTruthy();
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("snackbar-undo"));
    expect(await screen.findByText("Exclusão desfeita")).toBeTruthy();
    expect(run).toHaveBeenCalledTimes(2);
    expect(mockInvalidateQueries).toHaveBeenCalledTimes(7);
    for (const queryKey of [
      queryKeys.transactions.all(),
      queryKeys.monthlySummary.all(),
      queryKeys.invoices.all(),
      queryKeys.invoiceSummary.all(),
      queryKeys.categories.all(),
      queryKeys.owners.all(),
      queryKeys.investments.all(),
    ]) {
      expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey });
    }
  });

  it("clears queued messages when requested and when unmounted", async () => {
    const view = await render(
      <SnackbarProvider>
        <SnackbarHarness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("enqueue"));
    await fireEvent.press(screen.getByTestId("clear"));
    expect(screen.queryByTestId("snackbar")).toBeNull();
    await fireEvent.press(screen.getByTestId("enqueue"));
    await view.unmount();
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
  });
});
