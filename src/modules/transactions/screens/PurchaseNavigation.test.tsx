import { fireEvent, render, screen } from "@testing-library/react-native";
import App from "../../../../App";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createOwner,
  createSplitTransaction,
  getSelfOwner,
  openDatabase,
  toLocalDateKey,
} from "../../../database";

jest.mock("../../../database", () => ({
  ...jest.requireActual<typeof import("../../../database")>(
    "../../../database"
  ),
  openDatabase: jest.fn(),
}));

it("opens an installment purchase from Transactions and navigates between its shares", async () => {
  const db = await createTestDatabase();
  const owner = (await getSelfOwner(db))!;
  const other = await createOwner(db, { name: "Beatriz" });
  const [mine] = await createSplitTransaction(db, {
    type: "EXPENSE",
    name: "Compra conjunta",
    totalAmount: 150,
    dueDate: toLocalDateKey(),
    parts: [
      { ownerId: owner.id, amount: 100, installmentsCount: 2 },
      { ownerId: other.id, amount: 50 },
    ],
  });
  jest.mocked(openDatabase).mockResolvedValue(db);
  const app = await render(<App />);
  try {
    await screen.findByTestId("home-summary");
    await fireEvent.press(screen.getByLabelText("Abrir menu de ações"));
    await fireEvent.press(screen.getByRole("button", { name: "Transações" }));
    await fireEvent.press(
      await screen.findByTestId("transaction-item-" + mine.installments[0].id)
    );
    await fireEvent.press(screen.getByText("Ver detalhes da compra"));
    await fireEvent.press(await screen.findByText("Beatriz"));
    await fireEvent.press(
      await screen.findByRole("button", { name: "Voltar" })
    );
    await screen.findByText("Beatriz");
    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    expect(
      await screen.findByTestId("transactions-screen", {}, { timeout: 5000 })
    ).toBeTruthy();
  } finally {
    await app.unmount();
    await db.closeAsync();
  }
});
