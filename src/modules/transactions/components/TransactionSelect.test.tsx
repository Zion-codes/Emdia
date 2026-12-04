import { type ElementRef, createRef } from "react";
import { StyleSheet, TouchableOpacity } from "react-native";
import { palettes } from "../../../theme/colors";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { TransactionSelect } from "./TransactionSelect";

describe("TransactionSelect", () => {
  const options = [
    { id: "owner-1", name: "Você" },
    { id: "owner-2", name: "Maria" },
  ];

  it("announces an associated error on the trigger", async () => {
    const ref = createRef<ElementRef<typeof TouchableOpacity>>();
    await render(
      <TransactionSelect
        label="Responsável"
        testID="owner"
        value=""
        options={options}
        onChange={jest.fn()}
        errorMessage="Selecione um responsável."
        ref={ref}
      />
    );

    const trigger = screen.getByTestId("owner");
    expect(trigger).toHaveStyle({ borderColor: "#B91C1C" });
    expect(trigger.props).toMatchObject({
      accessibilityHint: "Selecione um responsável.",
      accessibilityState: { expanded: false },
    });
    expect(screen.getByTestId("owner-error").props.nativeID).toBe(
      "owner-error"
    );
    expect(ref.current).toBeTruthy();
    expect(screen.queryByTestId("owner-owner-1")).toBeNull();
  });

  it("keeps expanded and checked option state while selecting", async () => {
    const onChange = jest.fn();
    await render(
      <TransactionSelect
        label="Responsável"
        testID="owner"
        value="owner-1"
        options={options}
        onChange={onChange}
      />
    );

    const trigger = screen.getByTestId("owner");
    const borderColor = StyleSheet.flatten(trigger.props.style).borderColor;
    expect([palettes.light.borderStrong, palettes.dark.borderStrong]).toContain(
      borderColor
    );
    await fireEvent.press(trigger);
    expect(screen.getByTestId("owner").props.accessibilityState).toEqual({
      expanded: true,
    });
    expect(
      screen.getByTestId("owner-owner-1").props.accessibilityState
    ).toEqual({
      checked: true,
    });
    await fireEvent.press(screen.getByTestId("owner-owner-2"));
    expect(onChange).toHaveBeenCalledWith("owner-2");
  });
});
