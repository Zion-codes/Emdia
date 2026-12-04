import {
  fireEvent,
  render,
  screen,
  userEvent,
} from "@testing-library/react-native";
import { Animated } from "react-native";
import * as motion from "../shared/hooks/useReducedMotion";
import { ActionMenuButton } from "./ActionMenuButton";

it("renders a single create button without menu and invokes onPress directly", async () => {
  const onPress = jest.fn();
  const user = userEvent.setup();
  await render(<ActionMenuButton wide={false} onPress={onPress} />);
  expect(screen.queryByTestId("desktop-actions")).toBeNull();
  expect(screen.queryByTestId("action-menu")).toBeNull();
  const button = screen.getByTestId("action-create-transaction");
  expect(screen.getByRole("button", { name: "Novo lançamento" })).toBe(button);
  await user.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});

it("compresses the plus icon on touch and respects reduced motion", async () => {
  const preference = jest
    .spyOn(motion, "useReducedMotion")
    .mockReturnValue(false);
  const timing = jest.spyOn(Animated, "timing");
  try {
    const view = await render(<ActionMenuButton wide onPress={jest.fn()} />);
    expect(screen.getByTestId("desktop-actions")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Novo lançamento" });
    await fireEvent(button, "pressIn");
    await fireEvent(button, "pressOut");
    expect(timing.mock.calls.map(([, config]) => config.toValue)).toEqual([
      0.85, 1,
    ]);

    preference.mockReturnValue(true);
    await view.rerender(<ActionMenuButton wide onPress={jest.fn()} />);
    timing.mockClear();
    await fireEvent(button, "pressIn");
    await fireEvent(button, "pressOut");
    expect(timing).not.toHaveBeenCalled();
  } finally {
    timing.mockRestore();
    preference.mockRestore();
  }
});
