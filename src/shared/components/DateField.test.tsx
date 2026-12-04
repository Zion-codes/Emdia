import { fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";
import { palettes } from "../../theme/colors";
import { DateField } from "./DateField";

describe("DateField", () => {
  const originalOs = ReactNative.Platform.OS;

  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(ReactNative.Platform, "OS", {
      configurable: true,
      value: originalOs,
    });
  });

  it("opens native Android picker, updates date on set and closes on dismissed", async () => {
    Object.defineProperty(ReactNative.Platform, "OS", {
      configurable: true,
      value: "android",
    });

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

  it("opens iOS modal sheet and handles cancel and confirm", async () => {
    Object.defineProperty(ReactNative.Platform, "OS", {
      configurable: true,
      value: "ios",
    });

    const initialDate = new Date(2026, 4, 10);
    const nextDate = new Date(2026, 4, 25);
    const onChange = jest.fn();

    await render(<DateField value={initialDate} onChange={onChange} />);

    await fireEvent.press(screen.getByTestId("date-field-trigger"));
    expect(screen.getByTestId("date-field-ios-modal")).toBeTruthy();

    const picker = screen.getByTestId("native-date-time-picker");
    await fireEvent(
      picker,
      "onChange",
      { type: "set", nativeEvent: {} },
      undefined
    );
    await fireEvent(
      picker,
      "onChange",
      { type: "set", nativeEvent: {} },
      nextDate
    );

    await fireEvent.press(screen.getByTestId("date-field-cancel"));
    expect(onChange).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId("date-field-trigger"));
    await fireEvent(
      screen.getByTestId("native-date-time-picker"),
      "onChange",
      { type: "set", nativeEvent: {} },
      nextDate
    );
    await fireEvent.press(screen.getByTestId("date-field-confirm"));
    expect(onChange).toHaveBeenCalledWith(nextDate);
  });

  it.each(["light", "dark"] as const)(
    "uses the %s palette in the iOS picker and sheet",
    async (scheme) => {
      Object.defineProperty(ReactNative.Platform, "OS", {
        configurable: true,
        value: "ios",
      });
      jest.spyOn(ReactNative, "useColorScheme").mockReturnValue(scheme);
      await render(
        <DateField value={new Date(2026, 4, 10)} onChange={jest.fn()} />
      );
      await fireEvent.press(screen.getByTestId("date-field-trigger"));

      expect(screen.getByTestId("native-date-time-picker")).toHaveProp(
        "themeVariant",
        scheme
      );
      expect(screen.getByTestId("native-date-time-picker")).toHaveProp(
        "textColor",
        palettes[scheme].text
      );
      expect(screen.getByTestId("modal-sheet-content")).toHaveStyle({
        backgroundColor: palettes[scheme].surface,
        borderColor: palettes[scheme].border,
      });
    }
  );

  it("uses a strong border on the date trigger", async () => {
    Object.defineProperty(ReactNative.Platform, "OS", {
      configurable: true,
      value: "android",
    });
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
    Object.defineProperty(ReactNative.Platform, "OS", {
      configurable: true,
      value: "android",
    });

    await render(
      <DateField value={new Date(2026, 4, 10)} onChange={jest.fn()} disabled />
    );

    await fireEvent.press(screen.getByTestId("date-field-trigger"));
    expect(screen.queryByTestId("native-date-time-picker")).toBeNull();
    expect(
      screen.getByTestId("date-field-trigger").props.accessibilityState
    ).toEqual({ disabled: true });
  });

  it("stacks iOS actions with the system font enlarged", async () => {
    Object.defineProperty(ReactNative.Platform, "OS", {
      configurable: true,
      value: "ios",
    });
    jest.spyOn(ReactNative.Dimensions, "get").mockReturnValue({
      width: 390,
      height: 844,
      scale: 1,
      fontScale: 2,
    });

    await render(
      <DateField value={new Date(2026, 4, 10)} onChange={jest.fn()} />
    );
    await fireEvent.press(screen.getByTestId("date-field-trigger"));

    expect(screen.getByTestId("date-field-cancel").parent).toHaveStyle({
      flexDirection: "column",
    });
    expect(screen.getByTestId("date-field-cancel")).toHaveStyle({
      minHeight: 46,
    });
  });

  it("keeps iOS actions in one row at the normal system font scale", async () => {
    Object.defineProperty(ReactNative.Platform, "OS", {
      configurable: true,
      value: "ios",
    });
    jest.spyOn(ReactNative.Dimensions, "get").mockReturnValue({
      width: 390,
      height: 844,
      scale: 1,
      fontScale: 1,
    });

    await render(
      <DateField value={new Date(2026, 4, 10)} onChange={jest.fn()} />
    );
    await fireEvent.press(screen.getByTestId("date-field-trigger"));

    expect(screen.getByTestId("date-field-cancel").parent).toHaveStyle({
      flexDirection: "row",
    });
  });
});
