import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import App from "../../../../App";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createTransaction,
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

it("opens a pending bill from the dashboard and resets its filters when Transactions is opened from the menu", async () => {
  const db = await createTestDatabase();
  const owner = (await getSelfOwner(db))!;
  await createTransaction(db, {
    name: "Mercado QA",
    amount: 85,
    type: "EXPENSE",
    ownerId: owner.id,
    dueDate: toLocalDateKey(),
  });
  jest.mocked(openDatabase).mockResolvedValue(db);
  const app = await render(<App />);
  try {
    await screen.findByTestId("home-summary");
    await fireEvent.press(screen.getByText("Ver todas em Transações"));
    expect(await screen.findByText("Mercado QA")).toBeTruthy();
    await fireEvent.press(screen.getByText("Início"));
    await screen.findByTestId("home-summary");
    await fireEvent.press(screen.getByLabelText("Categoria: Todas"));
    await fireEvent.press(screen.getByRole("radio", { name: "Sem categoria" }));
    await screen.findByLabelText("Categoria: Sem categoria");
    await fireEvent.press(await screen.findByText("Mercado QA"));
    const dialog = await screen.findByTestId("transaction-actions-modal");
    expect(within(dialog).getByText("Mercado QA")).toBeTruthy();
    await fireEvent.press(
      within(dialog).getByRole("button", { name: "Fechar" })
    );
    expect(screen.queryByTestId("transaction-actions-modal")).toBeNull();
    expect(screen.getByLabelText("Remover filtro Sem categoria")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Abrir menu de ações"));
    await fireEvent.press(
      within(screen.getByTestId("action-menu")).getByRole("button", {
        name: "Transações",
      })
    );
    expect(await screen.findByText("Mercado QA")).toBeTruthy();
    expect(screen.queryByLabelText("Remover filtro Sem categoria")).toBeNull();
  } finally {
    await app.unmount();
    await db.closeAsync();
  }
});
