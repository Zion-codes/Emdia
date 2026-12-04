import { fireEvent, render, screen } from "@testing-library/react-native";
import { Snackbar } from "./Snackbar";

describe("Snackbar", () => {
  it("renders with default offset and dismisses without an undo action", async () => {
    const onDismiss = jest.fn();
    await render(
      <Snackbar
        message="Pagamento registrado"
        onDismiss={onDismiss}
        onPause={jest.fn()}
        onResume={jest.fn()}
      />
    );
    expect(screen.queryByTestId("snackbar-undo")).toBeNull();
    await fireEvent.press(screen.getByTestId("snackbar-dismiss"));
    expect(onDismiss).toHaveBeenCalled();
  });

  it("shows undo with a default idle state", async () => {
    const onUndo = jest.fn();
    await render(
      <Snackbar
        message="Lançamento excluído"
        undoLabel="Desfazer"
        onUndo={onUndo}
        onDismiss={jest.fn()}
        onPause={jest.fn()}
        onResume={jest.fn()}
      />
    );
    await fireEvent.press(screen.getByTestId("snackbar-undo"));
    expect(onUndo).toHaveBeenCalled();
  });
});
