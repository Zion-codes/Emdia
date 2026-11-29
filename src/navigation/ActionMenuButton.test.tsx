import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";
import * as sheets from "../shared/components/ModalSheet";
import { ActionMenuButton } from "./ActionMenuButton";

it("waits for iOS dismissal and discards cancelled or already handled actions", async () => {
  const os = jest.replaceProperty(Platform, "OS", "ios");
  const sheet = jest.spyOn(sheets, "ModalSheet");
  const onSelect = jest.fn();
  try {
    await render(<ActionMenuButton wide={false} onSelect={onSelect} />);
    const openMenu = () =>
      fireEvent.press(screen.getByLabelText("Abrir menu de ações"));
    const dismiss = () => sheet.mock.lastCall?.[0].onDismiss?.();

    await openMenu();
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    dismiss();
    expect(onSelect).not.toHaveBeenCalled();

    await openMenu();
    await fireEvent.press(
      screen.getByRole("button", { name: "Novo lançamento" })
    );
    expect(onSelect).not.toHaveBeenCalled();
    dismiss();
    dismiss();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith("create");
  } finally {
    sheet.mockRestore();
    os.restore();
  }
});
