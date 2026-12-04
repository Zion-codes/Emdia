import { act, screen, waitFor, within } from "@testing-library/react-native";
import { createTransaction, getSelfOwner } from "../../../database";
import { RecurrenceSync } from "../../../state/recurrence";
import { HomeScreen } from "../../home/screens/HomeScreen";
import { TransactionsScreen } from "./TransactionsScreen";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";

const HOUR = 60 * 60 * 1000;

describe("Day rollover with the app open (real in-memory SQLite)", () => {
  let env: FinancialTestDatabase;
  let installmentId: string;

  beforeEach(async () => {
    // Local 2026-11-15 12:00 (see FIXED_NOW).
    env = await setupFinancialTestDatabase();
    const owner = await getSelfOwner(env.db);
    const bill = await createTransaction(env.db, {
      name: "Conta de luz",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-11-15",
      ownerId: owner!.id,
    });
    installmentId = bill.installments[0].id;
  });

  afterEach(async () => {
    await env.cleanup();
  });

  it("shows a bill that is due today as overdue after local midnight without any user action", async () => {
    await env.renderScreens(
      <>
        <RecurrenceSync />
        <HomeScreen />
        <TransactionsScreen />
      </>
    );

    const item = () => screen.getByTestId(`transaction-item-${installmentId}`);
    await waitFor(() => {
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Nenhuma conta atrasada, você está em dia"
      );
      expect(item()).toBeTruthy();
    });
    expect(within(item()).queryByText("Vencida")).toBeNull();

    // Just before midnight nothing changes.
    await act(async () => {
      jest.advanceTimersByTime(12 * HOUR - 1000);
    });
    expect(screen.getByTestId("home-status")).toHaveTextContent(
      "Nenhuma conta atrasada, você está em dia"
    );

    // Local 2026-11-16 00:00:00: the timer fires and queries are refetched.
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    await waitFor(() => {
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Você tem 1 conta atrasada"
      );
      expect(within(item()).getByText("Vencida")).toBeTruthy();
    });
  });
});
