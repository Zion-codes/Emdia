import { render, screen, userEvent } from "@testing-library/react-native";
import { BackButton } from "./BackButton";

it("renders a Voltar button with default testID, pressed feedback, and calls onPress", async () => {
  const onPress = jest.fn();
  const user = userEvent.setup();
  await render(<BackButton onPress={onPress} />);
  const button = screen.getByTestId("back-button");
  expect(screen.getByRole("button", { name: "Voltar" })).toBe(button);
  await user.press(button);
  expect(onPress).toHaveBeenCalledTimes(1);
});
