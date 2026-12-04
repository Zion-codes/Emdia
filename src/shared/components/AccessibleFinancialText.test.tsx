import { render } from "@testing-library/react-native";
import { Text } from "react-native";
import { AccessibleFinancialText } from "./AccessibleFinancialText";
import { HIDDEN_MONEY } from "../utils/format";

describe("AccessibleFinancialText", () => {
  it("preserves visual content and exposes the normalized phrase", async () => {
    const view = await render(
      <AccessibleFinancialText
        accessibilityLabel={`Falta pagar: ${HIDDEN_MONEY}`}
      >
        <Text>{HIDDEN_MONEY}</Text>
      </AccessibleFinancialText>
    );
    expect(view.getByText(HIDDEN_MONEY)).toBeTruthy();
    expect(view.getByLabelText("Falta pagar: valor oculto")).toBeTruthy();
  });
});
