import {
  fireEvent,
  render,
  screen,
  userEvent,
} from "@testing-library/react-native";
import { Animated, Platform } from "react-native";
import * as motion from "../shared/hooks/useReducedMotion";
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

it("compresses the plus icon on touch and respects reduced motion", async () => {
  const preference = jest
    .spyOn(motion, "useReducedMotion")
    .mockReturnValue(false);
  const timing = jest.spyOn(Animated, "timing");
  try {
    const view = await render(<ActionMenuButton wide onSelect={jest.fn()} />);
    const button = screen.getByRole("button", { name: "Abrir menu de ações" });
    await fireEvent(button, "pressIn");
    await fireEvent(button, "pressOut");
    expect(timing.mock.calls.map(([, config]) => config.toValue)).toEqual([
      0.85, 1,
    ]);

    preference.mockReturnValue(true);
    await view.rerender(<ActionMenuButton wide onSelect={jest.fn()} />);
    timing.mockClear();
    await fireEvent(button, "pressIn");
    await fireEvent(button, "pressOut");
    expect(timing).not.toHaveBeenCalled();
  } finally {
    timing.mockRestore();
    preference.mockRestore();
  }
});

it("opens transactions from the menu with a full touch gesture", async () => {
  const onSelect = jest.fn();
  const user = userEvent.setup();
  await render(<ActionMenuButton wide={false} onSelect={onSelect} />);
  await user.press(screen.getByRole("button", { name: "Abrir menu de ações" }));
  await user.press(screen.getByRole("button", { name: "Transações" }));
  expect(onSelect).toHaveBeenCalledWith("transactions");
});
