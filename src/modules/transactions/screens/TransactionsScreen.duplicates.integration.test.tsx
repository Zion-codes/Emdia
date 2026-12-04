import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { createTransaction, getSelfOwner } from "../../../database";
import { TransactionsScreen } from "./TransactionsScreen";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";

const TODAY = "2026-11-15";

describe("duplicate detection by type with real in-memory SQLite (ZIO-48)", () => {
  let env: FinancialTestDatabase;

  beforeEach(async () => {
    env = await setupFinancialTestDatabase();
    const owner = await getSelfOwner(env.db);
    await createTransaction(env.db, {
      name: "Reembolso",
      type: "EXPENSE",
      amount: 80,
      dueDate: TODAY,
      ownerId: owner!.id,
    });
  });

  afterEach(async () => {
    await env.cleanup();
  });

  const countByType = async (type: "INCOME" | "EXPENSE") =>
    (
      await env.db.getFirstAsync<{ total: number }>(
        "SELECT COUNT(*) AS total FROM transactions WHERE type = ? AND deleted_at IS NULL",
        type
      )
    )?.total;

  async function fillAndSave(type: "income" | "expense"): Promise<void> {
    await fireEvent.press(screen.getByTestId("add-transaction-button"));
    await fireEvent.press(await screen.findByTestId(`tx-form-type-${type}`));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Reembolso"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "80,00"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
  }

  it("registers an income equal to an existing expense without the duplicate warning", async () => {
    await env.renderScreens(<TransactionsScreen />);

    await fillAndSave("income");

    await waitFor(async () => {
      expect(screen.queryByTestId("tx-form-name-input")).toBeNull();
      expect(await countByType("INCOME")).toBe(1);
    });
    expect(screen.queryByTestId("tx-form-confirm-duplicate-button")).toBeNull();
    expect(await countByType("EXPENSE")).toBe(1);
  });

  it("still warns about a second income equal to the first", async () => {
    const owner = await getSelfOwner(env.db);
    await createTransaction(env.db, {
      name: "Reembolso",
      type: "INCOME",
      amount: 80,
      dueDate: TODAY,
      ownerId: owner!.id,
    });
    await env.renderScreens(<TransactionsScreen />);

    await fillAndSave("income");

    expect(
      await screen.findByTestId("tx-form-confirm-duplicate-button")
    ).toBeTruthy();
    expect(await countByType("INCOME")).toBe(1);
  });
});
