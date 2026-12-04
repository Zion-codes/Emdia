import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { palettes } from "../../theme/colors";
import { DateField } from "./DateField";

describe("DateField", () => {
  it("opens native Android picker, updates date on set and closes on dismissed", async () => {
    const initialDate = new Date(2026, 4, 10);
    const nextDate = new Date(2026, 4, 20);
    const onChange = jest.fn();

    await render(
      <DateField label="Vencimento" value={initialDate} onChange={onChange} />
    );

    expect(screen.getByText("Vencimento")).toBeTruthy();
    expect(screen.getByText("10/05/2026")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Vencimento: 10/05/2026" }).props
        .accessibilityValue
    ).toEqual({ text: "10/05/2026" });
    expect(screen.queryByTestId("native-date-time-picker")).toBeNull();

    await fireEvent.press(screen.getByTestId("date-field-trigger"));
    const picker = screen.getByTestId("native-date-time-picker");
    expect(picker).toBeTruthy();

    await fireEvent(
      picker,
      "onChange",
      { type: "neutralButtonPressed", nativeEvent: {} },
      undefined
    );
    expect(screen.getByTestId("native-date-time-picker")).toBeTruthy();

    await fireEvent(
      screen.getByTestId("native-date-time-picker"),
      "onChange",
      { type: "set", nativeEvent: {} },
      nextDate
    );
    expect(onChange).toHaveBeenCalledWith(nextDate);
    expect(screen.queryByTestId("native-date-time-picker")).toBeNull();

    await fireEvent.press(screen.getByTestId("date-field-trigger"));
    await fireEvent(
      screen.getByTestId("native-date-time-picker"),
      "onChange",
      { type: "dismissed", nativeEvent: {} },
      undefined
    );
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("native-date-time-picker")).toBeNull();
  });

  it("uses a strong border on the date trigger", async () => {
    await render(
      <DateField value={new Date(2026, 4, 10)} onChange={jest.fn()} />
    );
    const borderColor = StyleSheet.flatten(
      screen.getByTestId("date-field-trigger").props.style
    ).borderColor;
    expect([palettes.light.borderStrong, palettes.dark.borderStrong]).toContain(
      borderColor
    );
  });

  it("does not open when disabled", async () => {
    await render(
      <DateField value={new Date(2026, 4, 10)} onChange={jest.fn()} disabled />
    );

    await fireEvent.press(screen.getByTestId("date-field-trigger"));
    expect(screen.queryByTestId("native-date-time-picker")).toBeNull();
    expect(
      screen.getByTestId("date-field-trigger").props.accessibilityState
    ).toEqual({ disabled: true });
  });
});
