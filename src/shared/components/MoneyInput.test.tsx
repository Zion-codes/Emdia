import { fireEvent, render, screen } from "@testing-library/react-native";
import { createRef, useState } from "react";
import { StyleSheet, TextInput } from "react-native";
import { MoneyInput, MONEY_INPUT_MAX_CENTS } from "./MoneyInput";

jest.mock("../../state/privacy", () => ({
  usePrivacy: () => ({ isHidden: true, toggle: jest.fn() }),
}));

function Harness({
  initial = "",
  disabled,
  hasError,
  onValue,
}: {
  initial?: string;
  disabled?: boolean;
  hasError?: boolean;
  onValue?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <MoneyInput
      value={value}
      onChangeValue={(next) => {
        setValue(next);
        onValue?.(next);
      }}
      accessibilityLabel="Valor total"
      disabled={disabled}
      hasError={hasError}
      testID="money"
    />
  );
}

async function type(text: string) {
  await fireEvent.changeText(screen.getByTestId("money"), text);
}

describe("MoneyInput", () => {
  it("uses the strong border for its functional field", async () => {
    await render(<Harness />);
    const input = screen.getByTestId("money");
    expect(StyleSheet.flatten(input.parent?.props.style)).toMatchObject({
      borderColor: "#7A8499",
    });
  });

  it("shifts digits in from the right using the pt-BR format", async () => {
    await render(<Harness />);
    const input = screen.getByTestId("money");
    expect(input).toHaveDisplayValue("");
    expect(screen.getByText("R$")).toBeTruthy();
    await type("1");
    expect(input).toHaveDisplayValue("0,01");
    await type("012");
    expect(input).toHaveDisplayValue("0,12");
    await type("0,123");
    expect(input).toHaveDisplayValue("1,23");
    await type("1,234");
    expect(input).toHaveDisplayValue("12,34");
    await type("12,345");
    await type("12,3456");
    expect(input).toHaveDisplayValue("1.234,56");
  });

  it("removes the last digit on backspace and clears at zero", async () => {
    await render(<Harness initial="1234,56" />);
    const input = screen.getByTestId("money");
    expect(input).toHaveDisplayValue("1.234,56");
    await type("1.234,5");
    expect(input).toHaveDisplayValue("123,45");
    await type("123,4");
    await type("12,3");
    await type("1,2");
    await type("0,1");
    expect(input).toHaveDisplayValue("0,01");
    await type("0,0");
    expect(input).toHaveDisplayValue("");
  });

  it("ignores non-digits, including pasted symbols", async () => {
    await render(<Harness />);
    const input = screen.getByTestId("money");
    await type("R$ 1.234,56");
    expect(input).toHaveDisplayValue("1.234,56");
    await type("abc");
    expect(input).toHaveDisplayValue("");
  });

  it("keeps an explicit zero and reports it", async () => {
    const onValue = jest.fn();
    await render(<Harness onValue={onValue} />);
    await type("0");
    expect(onValue).toHaveBeenLastCalledWith("0,00");
    expect(screen.getByTestId("money")).toHaveDisplayValue("0,00");
  });

  it("emits the value in the same string format the forms parse", async () => {
    const onValue = jest.fn();
    await render(<Harness onValue={onValue} />);
    await type("123456");
    expect(onValue).toHaveBeenLastCalledWith("1234,56");
  });

  it("enforces the maximum amount", async () => {
    await render(<Harness initial="999999999,99" />);
    const input = screen.getByTestId("money");
    expect(MONEY_INPUT_MAX_CENTS).toBe(99_999_999_999);
    await type("9.999.999.999,999");
    expect(input).toHaveDisplayValue("999.999.999,99");
  });

  it("shows the interpreted value preview and a spoken label", async () => {
    await render(<Harness initial="1234,56" />);
    const preview = screen.getByTestId("money-preview");
    expect(preview).toHaveTextContent(/Valor: R\$\s1\.234,56/);
    expect(preview.props.accessibilityLiveRegion).toBe("polite");
    expect(screen.getByTestId("money").props.accessibilityLabel).toBe(
      "Valor total, 1234 reais e 56 centavos"
    );
    await type("101");
    expect(screen.getByTestId("money").props.accessibilityLabel).toBe(
      "Valor total, 1 real e 1 centavo"
    );
  });

  it("never uses secureTextEntry, even with privacy mode on", async () => {
    await render(<Harness />);
    const input = screen.getByTestId("money");
    expect(input.props.secureTextEntry).toBeUndefined();
    expect(input.props.keyboardType).toBe("number-pad");
  });

  it("supports disabled and error states", async () => {
    await render(<Harness initial="10,00" disabled hasError />);
    const input = screen.getByTestId("money");
    expect(input.props.editable).toBe(false);
    expect(input.props.accessibilityState).toEqual({ disabled: true });
  });

  it("works without a testID and with an invalid initial value", async () => {
    await render(
      <MoneyInput
        value="abc"
        onChangeValue={jest.fn()}
        accessibilityLabel="Valor"
      />
    );
    expect(screen.getByLabelText(/^Valor/)).toHaveDisplayValue("0,00");
    expect(screen.getByText(/Valor: R\$\s0,00/)).toBeTruthy();
  });

  it("forwards the input ref and associates an accessible field error", async () => {
    const ref = createRef<TextInput>();
    await render(
      <MoneyInput
        ref={ref}
        value="0,00"
        onChangeValue={jest.fn()}
        accessibilityLabel="Valor total"
        errorMessage="Informe um valor válido maior que zero."
        testID="amount"
      />
    );

    const input = screen.getByTestId("amount");
    const error = screen.getByTestId("amount-error");
    expect(ref.current).toBeTruthy();
    expect(input.props.accessibilityHint).toBe(
      "Informe um valor válido maior que zero."
    );
    expect(error.props.nativeID).toBe("amount-error");
    expect(error.props.accessibilityLiveRegion).toBe("polite");
  });

  it("generates an accessible error ID when no testID is provided", async () => {
    await render(
      <MoneyInput
        value=""
        onChangeValue={jest.fn()}
        accessibilityLabel="Valor"
        errorMessage="Informe um valor válido maior que zero."
      />
    );

    const error = screen.getByText("Informe um valor válido maior que zero.");
    expect(error.props.nativeID).toMatch(/^money-input-.+-error$/);
    expect(screen.getByLabelText(/^Valor/).props.accessibilityHint).toBe(
      "Informe um valor válido maior que zero."
    );
  });
});
