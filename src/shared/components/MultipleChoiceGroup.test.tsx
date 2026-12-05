import { fireEvent, render, screen } from "@testing-library/react-native";
import { createRef } from "react";
import { StyleSheet, View } from "react-native";
import { MultipleChoiceGroup } from "./MultipleChoiceGroup";

const options = [
  { id: "a", label: "Ana" },
  { id: "b", label: "Bia", disabled: true },
];

describe("MultipleChoiceGroup", () => {
  it("should render checkboxes with their checked and disabled states", async () => {
    const onToggle = jest.fn();
    const firstRef = createRef<View>();
    await render(
      <MultipleChoiceGroup
        label="Quem divide"
        options={options}
        values={["a"]}
        onToggle={onToggle}
        firstOptionRef={firstRef}
        testID="choices"
      />
    );

    const ana = screen.getByRole("checkbox", { name: "Ana" });
    expect(ana).toBeChecked();
    expect(ana).toHaveStyle({ minHeight: 48 });
    expect(screen.getByRole("checkbox", { name: "Bia" })).toBeDisabled();
    expect(firstRef.current).not.toBeNull();
    expect(screen.queryByTestId("choices-error")).toBeNull();
    expect(screen.queryByTestId("choices-helper")).toBeNull();

    await fireEvent.press(ana);
    await fireEvent.press(screen.getByTestId("choices-b"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith("a");
  });

  it("should show helper and error texts", async () => {
    await render(
      <MultipleChoiceGroup
        label="Quem divide"
        options={options}
        values={[]}
        onToggle={jest.fn()}
        helperText="Limite atingido."
        errorMessage="Selecione mais."
        testID="choices"
      />
    );

    expect(screen.getByTestId("choices-helper")).toHaveTextContent(
      "Limite atingido."
    );
    expect(screen.getByTestId("choices-error")).toHaveTextContent(
      "Selecione mais."
    );
    expect(screen.getByRole("checkbox", { name: "Ana" })).not.toBeChecked();
  });

  it("should let long labels wrap and keep the pill width when checked", async () => {
    await render(
      <MultipleChoiceGroup
        label="Quem divide"
        options={options}
        values={["a"]}
        onToggle={jest.fn()}
        accessibilityHint="Marque para incluir na divisão"
        testID="choices"
      />
    );

    const ana = screen.getByRole("checkbox", { name: "Ana" });
    const bia = screen.getByRole("checkbox", { name: "Bia" });
    expect(ana).toHaveStyle({ maxWidth: "100%" });
    expect(ana.props.accessibilityHint).toBe("Marque para incluir na divisão");
    expect(screen.getByText("Ana")).toHaveStyle({ flexShrink: 1 });
    const checkedSlot = StyleSheet.flatten(
      screen.getByTestId("choices-a-check").props.style
    );
    const emptySlot = StyleSheet.flatten(
      screen.getByTestId("choices-b-check").props.style
    );
    expect(checkedSlot).toEqual(emptySlot);
    expect(emptySlot).toEqual(expect.objectContaining({ width: 16 }));
    expect(screen.getByTestId("choices-a-check").children).toHaveLength(1);
    expect(screen.getByTestId("choices-b-check").children).toHaveLength(0);
    expect(bia.props.accessibilityHint).toBe("Marque para incluir na divisão");
  });
});
