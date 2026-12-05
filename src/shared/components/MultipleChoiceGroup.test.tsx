import { fireEvent, render, screen } from "@testing-library/react-native";
import { createRef } from "react";
import { View } from "react-native";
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
});
