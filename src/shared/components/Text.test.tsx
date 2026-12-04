import { render } from "@testing-library/react-native";
import { Text } from "./Text";
import { HIDDEN_MONEY } from "../utils/format";

describe("Text privacy announcement", () => {
  it("replaces masked values in complete and explicit spoken labels", async () => {
    const view = await render(
      <>
        <Text testID="summary">Falta pagar: {HIDDEN_MONEY}</Text>
        <Text testID="multiple">
          Total {HIDDEN_MONEY} e saldo {HIDDEN_MONEY}
        </Text>
        <Text testID="amounts">Pago R$ 0,00, ajuste -R$ 2,50</Text>
        <Text testID="nested">
          <Text>{HIDDEN_MONEY}</Text>
        </Text>
        <Text testID="plain">Sem valores mascarados</Text>
        <Text testID="empty" />
        <Text testID="explicit" accessibilityLabel={`Quitar ${HIDDEN_MONEY}`}>
          {HIDDEN_MONEY}
        </Text>
      </>
    );
    expect(view.getByTestId("summary").props.accessibilityLabel).toBe(
      "Falta pagar: valor oculto"
    );
    expect(view.getByTestId("explicit").props.accessibilityLabel).toBe(
      "Quitar valor oculto"
    );
    expect(view.getByTestId("nested").props.accessibilityLabel).toBe(
      "valor oculto"
    );
    expect(view.getByTestId("multiple").props.accessibilityLabel).toBe(
      "Total valor oculto e saldo valor oculto"
    );
    expect(
      view.getByTestId("amounts").props.accessibilityLabel
    ).toBeUndefined();
    expect(view.getByTestId("plain").props.accessibilityLabel).toBeUndefined();
    expect(view.getByTestId("empty").props.accessibilityLabel).toBeUndefined();
    expect(JSON.stringify(view.toJSON())).not.toContain("47,50");
  });
});
