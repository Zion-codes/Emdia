import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { Pressable, Text } from "react-native";
import { DatabaseError } from "../database/errors";
import { SnackbarProvider, useSnackbar } from "./snackbar";

let mockLocked = false;
jest.mock("./appLock", () => ({
  useAppLock: () => ({ isLocked: mockLocked, isObscured: false }),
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

let run: jest.Mock;
function Harness(): React.JSX.Element {
  const { showSuccess } = useSnackbar();
  return (
    <Pressable
      testID="enqueue"
      onPress={() => {
        showSuccess({
          message: "Lançamento excluído",
          undo: { kind: "deletion", run },
        });
        showSuccess({ message: "Segunda mensagem" });
      }}
    >
      <Text>enqueue</Text>
    </Pressable>
  );
}

describe("SnackbarProvider guards", () => {
  beforeEach(() => {
    mockLocked = false;
  });

  it("ignores a second synchronous undo press and keeps queued items on failure", async () => {
    run = jest
      .fn()
      .mockRejectedValue(new DatabaseError("CONFLICT", "conflito"));
    await render(
      <SnackbarProvider>
        <Harness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("enqueue"));
    const undoButton = screen.getByTestId("snackbar-undo");
    await act(async () => {
      fireEvent.press(undoButton);
      fireEvent.press(undoButton);
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        "Não foi possível desfazer esta ação porque os dados foram alterados"
      )
    ).toBeTruthy();
  });

  it("hides the snackbar and clears the queue while locked", async () => {
    run = jest.fn();
    const view = await render(
      <SnackbarProvider>
        <Harness />
      </SnackbarProvider>
    );
    await fireEvent.press(screen.getByTestId("enqueue"));
    mockLocked = true;
    await act(async () => {
      await view.rerender(
        <SnackbarProvider>
          <Harness />
        </SnackbarProvider>
      );
    });
    expect(screen.queryByTestId("snackbar")).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    mockLocked = false;
    await act(async () => {
      await view.rerender(
        <SnackbarProvider>
          <Harness />
        </SnackbarProvider>
      );
    });
    expect(screen.queryByTestId("snackbar")).toBeNull();
  });
});
