import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import App from "../../../../App";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  advanceRecurringInstallment,
  createTransaction,
  getSelfOwner,
  openDatabase,
} from "../../../database";

jest.mock("../../../database", () => ({
  ...jest.requireActual<typeof import("../../../database")>(
    "../../../database"
  ),
  openDatabase: jest.fn(),
}));

it("shows a November recurrence in December without recording an installment", async () => {
  jest.setSystemTime(new Date(2026, 10, 15, 12));
  const db = await createTestDatabase();
  const ownerId = (await getSelfOwner(db))!.id;
  const expense = {
    type: "EXPENSE" as const,
    amount: 85,
    dueDate: "2026-11-20",
    recurrence: true,
    ownerId,
  };
  const projected = await createTransaction(db, {
    ...expense,
    name: "Academia",
  });
  const recorded = await createTransaction(db, {
    ...expense,
    name: "Internet",
  });
  await advanceRecurringInstallment(db, recorded.id);
  await createTransaction(db, {
    ...expense,
    name: "Assinatura encerrada",
    active: false,
  });
  jest.mocked(openDatabase).mockResolvedValue(db);
  const app = await render(<App />);
  try {
    await screen.findByLabelText("Quitar Academia");
    await fireEvent.press(
      screen.getByLabelText("Contas de novembro, trocar mês")
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Dezembro" }));
    await screen.findByLabelText("Quitar Internet");
    expect(screen.getAllByText("Internet")).toHaveLength(1);
    expect(screen.queryByText("Assinatura encerrada")).toBeNull();
    const bill = screen.getByRole("button", { name: /Academia/ });
    expect(within(bill).getByText(/20 de dez/)).toBeTruthy();
    expect(within(bill).getByText(/85,00/)).toBeTruthy();
    expect(screen.queryByLabelText("Quitar Academia")).toBeNull();
    await fireEvent.press(bill);
    const dialog = within(
      await screen.findByTestId("transaction-actions-modal")
    );
    expect(dialog.getByText("Academia")).toBeTruthy();
    expect(dialog.getByTestId("actions-projected-notice")).toBeTruthy();
    expect(dialog.queryByTestId("action-pay-button")).toBeNull();
    expect(dialog.queryByTestId("action-revert-button")).toBeNull();
    expect(
      await db.getFirstAsync(
        "SELECT COUNT(*) AS count FROM installments WHERE transaction_id = ?",
        projected.id
      )
    ).toEqual({ count: 1 });
  } finally {
    await app.unmount();
    await db.closeAsync();
  }
});
