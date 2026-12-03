import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import App from "../../../../App";
import { createInMemorySqliteAdapter } from "../../../../tests/helpers/inMemorySqlite";
import {
  closeDatabase,
  createTransaction,
  listInvoices,
  listOwners,
  toLocalDateKey,
} from "../../../database";

it("creates, edits and settles the monthly invoice from the action menu", async () => {
  const db = createInMemorySqliteAdapter();
  jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(db);
  const app = await render(<App />);
  try {
    await fireEvent.press(await screen.findByLabelText("Abrir menu de ações"));
    await fireEvent.press(screen.getByRole("button", { name: "Faturas" }));
    await fireEvent.press(await screen.findByLabelText("Novo cartão"));
    await fireEvent.changeText(
      screen.getByTestId("invoice-name-input"),
      "Cartão local"
    );
    await fireEvent.changeText(
      screen.getByTestId("invoice-limit-input"),
      "70000"
    );
    await fireEvent.changeText(
      screen.getByTestId("invoice-due-day-input"),
      "10"
    );
    await fireEvent.press(screen.getByTestId("invoice-submit-button"));
    await screen.findByLabelText("Editar cartão");

    const [invoice] = await listInvoices(db);
    const [owner] = await listOwners(db);
    await createTransaction(db, {
      name: "Mercado",
      type: "EXPENSE",
      amount: 85,
      dueDate: toLocalDateKey(),
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    await fireEvent.press(screen.getByLabelText("Editar cartão"));
    await fireEvent.changeText(
      screen.getByTestId("invoice-name-input"),
      "Cartão principal"
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Salvar alterações" })
    );
    await screen.findByText("Mercado");
    expect(screen.getByTestId("invoice-month-pending")).toHaveTextContent(
      /85,00/
    );

    await fireEvent.press(screen.getByTestId("invoice-pay-button"));
    await fireEvent.press(screen.getByTestId("invoice-payment-mode-partial"));
    await fireEvent.changeText(
      screen.getByTestId("invoice-payment-amount-input"),
      "3500"
    );
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    await waitFor(() =>
      expect(screen.getByTestId("invoice-month-pending")).toHaveTextContent(
        /50,00/
      )
    );

    await fireEvent.press(screen.getByTestId("invoice-pay-button"));
    await fireEvent.press(screen.getByTestId("invoice-payment-mode-full"));
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    await waitFor(() =>
      expect(screen.queryByTestId("invoice-pay-button")).toBeNull()
    );
    expect(screen.getByTestId("invoice-month-pending")).toHaveTextContent(
      /0,00/
    );
    expect(await listInvoices(db)).toMatchObject([
      {
        name: "Cartão principal",
        monthTotal: 85,
        monthPaid: 85,
        monthPending: 0,
      },
    ]);
  } finally {
    await app.unmount();
    await closeDatabase();
  }
});
