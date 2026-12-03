import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import * as Native from "react-native";
import App from "../../../../App";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { openDatabase } from "../../../database";
import { setStored } from "../../../shared/storage";

jest.mock("../../../database", () => ({
  ...jest.requireActual<typeof import("../../../database")>(
    "../../../database"
  ),
  openDatabase: jest.fn(),
}));

async function selectAction(name: string) {
  await fireEvent.press(screen.getByLabelText("Abrir menu de ações"));
  await fireEvent.press(
    within(screen.getByTestId("action-menu")).getByRole("button", { name })
  );
}

it.each([
  { scheme: "light", hidden: false },
  { scheme: "light", hidden: true },
  { scheme: "dark", hidden: false },
  { scheme: "dark", hidden: true },
] as const)(
  "creates, finds, edits, settles and reverses an installment through the menu in $scheme mode with hide_values=$hidden",
  async ({ scheme, hidden }) => {
    const db = await createTestDatabase();
    const theme = jest.spyOn(Native, "useColorScheme").mockReturnValue(scheme);
    jest.mocked(openDatabase).mockResolvedValue(db);
    await setStored("hide_values", String(hidden));
    const app = await render(<App />);
    try {
      await screen.findByTestId("home-screen");
      await selectAction("Novo lançamento");
      await fireEvent.changeText(
        screen.getByTestId("tx-form-name-input"),
        "Luz"
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      const amountInput = screen.getByTestId("tx-form-amount-input");
      expect(amountInput.props.secureTextEntry).toBeUndefined();
      await fireEvent.changeText(amountInput, "47,50");
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await screen.findByLabelText("Quitar Luz");
      await selectAction("Transações");
      const search = screen.getByLabelText("Buscar por nome");
      await fireEvent.changeText(search, "Telefone");
      await screen.findByTestId("transactions-empty-clear-button");
      await fireEvent.changeText(search, "Luz");
      const amount = await screen.findByTestId(/^transaction-amount-/);
      expect(amount).toHaveTextContent(hidden ? /R\$ ••••/ : /47,50/);
      await fireEvent.press(screen.getByTestId(/^transaction-item-/));
      await fireEvent.press(screen.getByTestId("action-edit-button"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-name-input"),
        "Luz da casa"
      );
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await fireEvent.press(await screen.findByLabelText("Quitar Luz da casa"));
      expect(screen.getByTestId("payment-remaining-label")).toHaveTextContent(
        hidden ? /R\$ ••••/ : /47,50/
      );
      await fireEvent.press(screen.getByTestId("payment-settle-button"));
      await fireEvent.press(
        screen.getByTestId("payment-confirm-settle-button")
      );
      await fireEvent.press(
        await screen.findByRole("checkbox", {
          checked: true,
          name: "Estornar Luz da casa",
        })
      );
      await fireEvent.press(
        screen.getByTestId("payment-confirm-revert-button")
      );
      expect(
        await screen.findByRole("checkbox", {
          checked: false,
          name: "Quitar Luz da casa",
        })
      ).toBeTruthy();
    } finally {
      await app.unmount();
      theme.mockRestore();
      await db.closeAsync();
    }
  }
);
