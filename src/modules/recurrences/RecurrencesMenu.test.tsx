import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import App from "../../../App";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { createTransaction, getSelfOwner, openDatabase } from "../../database";
import { HIDDEN_MONEY } from "../../shared/utils/format";

jest.mock("../../database", () => ({
  ...jest.requireActual<typeof import("../../database")>("../../database"),
  openDatabase: jest.fn(),
}));

it("opens active recurring expenses from the menu and respects the privacy setting", async () => {
  jest.setSystemTime(new Date(2026, 10, 25, 12));
  const db = await createTestDatabase();
  const ownerId = (await getSelfOwner(db))!.id;
  const expense = {
    ownerId,
    type: "EXPENSE" as const,
    dueDate: "2026-11-20",
    recurrence: true,
  };
  await createTransaction(db, { ...expense, name: "Academia", amount: 85 });
  await createTransaction(db, { ...expense, name: "Internet", amount: 115 });
  await createTransaction(db, {
    ...expense,
    name: "Serviço encerrado",
    amount: 50,
    active: false,
  });
  jest.mocked(openDatabase).mockResolvedValue(db);
  const app = await render(<App />);
  const openRecurrences = async () => {
    await fireEvent.press(await screen.findByLabelText("Abrir menu de ações"));
    await fireEvent.press(screen.getByRole("button", { name: "Recorrências" }));
    const page = within(await screen.findByTestId("recurrences-screen"));
    await page.findByText("Academia");
    return page;
  };

  try {
    const page = await openRecurrences();
    expect(page.getByText("Internet")).toBeTruthy();
    expect(page.queryByText("Serviço encerrado")).toBeNull();
    expect(page.getByText(/dezembro de 2026/i)).toBeTruthy();
    expect(page.getAllByText(/20\/12\/2026/)).toHaveLength(2);
    expect(page.getByText(/200,00/)).toBeTruthy();
    expect(page.getByText(/85,00/)).toBeTruthy();
    expect(page.getByText(/115,00/)).toBeTruthy();

    await fireEvent.press(screen.getByText("Início"));
    await fireEvent.press(await screen.findByLabelText("Ocultar valores"));
    const hiddenPage = await openRecurrences();
    expect(hiddenPage.getAllByText(HIDDEN_MONEY)).toHaveLength(3);
    expect(hiddenPage.queryByText(/200,00|85,00|115,00/)).toBeNull();
  } finally {
    await app.unmount();
    await db.closeAsync();
  }
});
