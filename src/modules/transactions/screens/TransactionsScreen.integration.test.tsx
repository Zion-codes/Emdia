import {
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import type { QueryClient } from "@tanstack/react-query";
import {
  createTransaction,
  getSelfOwner,
  type MonthlySummary,
  registerInstallmentPayment,
} from "../../../database";
import { queryKeys } from "../../../shared/query/queryKeys";
import { HomeScreen } from "../../home/screens/HomeScreen";
import { TransactionsScreen } from "./TransactionsScreen";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";

const TODAY = "2026-11-15";

type LedgerRow = { amount: number; paid_at: string; deleted_at: string | null };

describe("TransactionsScreen integration with real in-memory SQLite", () => {
  let env: FinancialTestDatabase;
  let queryClient: QueryClient;
  let expenseInstallmentId: string;
  let expenseTransactionId: string;

  beforeEach(async () => {
    env = await setupFinancialTestDatabase();
    const owner = await getSelfOwner(env.db);
    const expense = await createTransaction(env.db, {
      name: "Conta de luz",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-11-20",
      ownerId: owner!.id,
    });
    expenseInstallmentId = expense.installments[0].id;
    expenseTransactionId = expense.id;
    const income = await createTransaction(env.db, {
      name: "Salário",
      type: "INCOME",
      amount: 500,
      dueDate: "2026-11-05",
      ownerId: owner!.id,
    });
    await registerInstallmentPayment(env.db, {
      installmentId: income.installments[0].id,
      amount: 500,
      paidAt: "2026-11-05",
    });
  });

  afterEach(async () => {
    await env.cleanup();
  });

  const renderTransactionsAndHome = async () => {
    queryClient = await env.renderScreens(
      <>
        <HomeScreen />
        <TransactionsScreen />
      </>
    );
  };

  /** Realized balance from the summary that Início itself loaded. */
  const homeRealizedCashFlow = () =>
    queryClient.getQueryData<{ summary: MonthlySummary }>(
      queryKeys.monthlySummary.dashboard("2026-11", null, null)
    )?.summary.totals.realizedCashFlow;

  const transactions = () => within(screen.getByTestId("transactions-screen"));
  const expenseRow = () =>
    within(screen.getByTestId(`transaction-item-${expenseInstallmentId}`));

  const readLedger = (installmentId = expenseInstallmentId) =>
    env.db.getAllAsync<LedgerRow>(
      `SELECT amount, paid_at, deleted_at FROM installment_payments
       WHERE installment_id = ?
       ORDER BY created_at ASC, rowid ASC`,
      installmentId
    );

  /**
   * Início shows the competence cash flow and the amount still to pay; the
   * realized (cash) balance is not rendered, so it is read from the summary
   * query that the screen refetched after the write.
   */
  async function expectHome(
    realized: number,
    toPay: string,
    competence = { cashFlow: "R$ 400,00", expenses: "R$ 100,00" }
  ): Promise<void> {
    await waitFor(() => {
      expect(homeRealizedCashFlow()).toBe(realized);
      expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(toPay);
      // Competence totals never move with payments.
      expect(screen.getByTestId("home-cash-flow")).toHaveTextContent(
        competence.cashFlow
      );
      expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
        competence.expenses
      );
    });
  }

  async function payThroughToggle(amount: string): Promise<void> {
    await fireEvent.press(
      transactions().getByRole("button", { name: "Quitar Conta de luz" })
    );
    await fireEvent.changeText(
      screen.getByTestId("payment-amount-input"),
      amount
    );
    await fireEvent.press(screen.getByTestId("payment-submit-button"));
  }

  it("records partial and final payments and refreshes the realized balance", async () => {
    await renderTransactionsAndHome();
    await expectHome(500, "Falta pagar R$ 100,00");

    await payThroughToggle("40,00");

    await waitFor(() => {
      expect(expenseRow().getByText("Parcial")).toBeTruthy();
      expect(expenseRow().getByText("Falta R$ 60,00")).toBeTruthy();
    });
    await expectHome(460, "Falta pagar R$ 60,00");
    await waitFor(() =>
      expect(
        within(screen.getByTestId("snackbar")).getByText("Pagamento registrado")
      ).toBeTruthy()
    );

    await fireEvent.press(
      screen.getByTestId(`transaction-item-${expenseInstallmentId}`)
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Registrar pagamento" })
    );
    expect(screen.getByTestId("payment-amount-input")).toHaveDisplayValue(
      "60,00"
    );
    await fireEvent.press(screen.getByTestId("payment-submit-button"));

    await waitFor(() => {
      expect(expenseRow().getByText("Pago")).toBeTruthy();
      expect(expenseRow().queryByText(/^Falta /)).toBeNull();
    });
    await expectHome(400, "Tudo pago");

    await expect(readLedger()).resolves.toEqual([
      { amount: 4000, paid_at: TODAY, deleted_at: null },
      { amount: 6000, paid_at: TODAY, deleted_at: null },
    ]);
    await expect(
      env.db.getFirstAsync(
        "SELECT status, paid_amount, paid_at FROM installments WHERE id = ?",
        expenseInstallmentId
      )
    ).resolves.toEqual({ status: "PAID", paid_amount: 10000, paid_at: TODAY });

    // A fresh cache over the same database proves the payments persisted.
    await renderTransactionsAndHome();
    await waitFor(() => expect(expenseRow().getByText("Pago")).toBeTruthy());
    await expectHome(400, "Tudo pago");
  });

  it("writes nothing when the payment is cancelled", async () => {
    await renderTransactionsAndHome();
    await expectHome(500, "Falta pagar R$ 100,00");

    await fireEvent.press(
      transactions().getByRole("button", { name: "Quitar Conta de luz" })
    );
    await fireEvent.changeText(
      screen.getByTestId("payment-amount-input"),
      "40,00"
    );
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));

    await waitFor(() =>
      expect(screen.queryByTestId("payment-amount-input")).toBeNull()
    );
    await expect(readLedger()).resolves.toEqual([]);
    await expectHome(500, "Falta pagar R$ 100,00");
  });

  it("rejects an amount above the remaining balance without writing", async () => {
    await renderTransactionsAndHome();
    await expectHome(500, "Falta pagar R$ 100,00");

    await payThroughToggle("100,01");

    expect(screen.getByTestId("payment-error")).toHaveTextContent(
      "O valor informado excede o saldo restante."
    );
    await expect(readLedger()).resolves.toEqual([]);
    await expectHome(500, "Falta pagar R$ 100,00");
  });

  it("books a payment in the month it was paid, not the due month", async () => {
    const owner = await getSelfOwner(env.db);
    const october = await createTransaction(env.db, {
      name: "Internet",
      type: "EXPENSE",
      amount: 80,
      dueDate: "2026-10-10",
      ownerId: owner!.id,
    });
    await renderTransactionsAndHome();
    await expectHome(500, "Falta pagar R$ 100,00");

    await fireEvent.press(transactions().getByLabelText("Mês anterior"));
    await waitFor(() =>
      expect(
        transactions().getByRole("button", { name: "Quitar Internet" })
      ).toBeTruthy()
    );
    await fireEvent.press(
      transactions().getByRole("button", { name: "Quitar Internet" })
    );
    await fireEvent.press(screen.getByTestId("payment-submit-button"));

    await waitFor(() =>
      expect(
        within(
          screen.getByTestId(`transaction-item-${october.installments[0].id}`)
        ).getByText("Pago")
      ).toBeTruthy()
    );
    // Cash regime: the October bill paid today lowers November's balance,
    // while November's competence expenses stay at R$ 100,00.
    await expectHome(420, "Falta pagar R$ 100,00");
    await expect(readLedger(october.installments[0].id)).resolves.toEqual([
      { amount: 8000, paid_at: TODAY, deleted_at: null },
    ]);
  });

  it("reverts a payment and restores it with undo", async () => {
    await registerInstallmentPayment(env.db, {
      installmentId: expenseInstallmentId,
      amount: 100,
      paidAt: TODAY,
    });
    await renderTransactionsAndHome();
    await expectHome(400, "Tudo pago");

    await fireEvent.press(
      transactions().getByRole("button", { name: "Estornar Conta de luz" })
    );
    await fireEvent.press(screen.getByTestId("payment-confirm-revert-button"));

    await expectHome(500, "Falta pagar R$ 100,00");
    await expect(readLedger()).resolves.toEqual([
      { amount: 10000, paid_at: TODAY, deleted_at: expect.any(String) },
    ]);
    await waitFor(() =>
      expect(
        within(screen.getByTestId("snackbar")).getByText("Pagamento estornado")
      ).toBeTruthy()
    );

    await fireEvent.press(screen.getByTestId("snackbar-undo"));

    await expectHome(400, "Tudo pago");
    await waitFor(() => expect(expenseRow().getByText("Pago")).toBeTruthy());
    const ledger = await readLedger();
    expect(ledger.filter((row) => row.deleted_at === null)).toEqual([
      { amount: 10000, paid_at: TODAY, deleted_at: null },
    ]);
  });

  it("soft-deletes a transaction and removes it from both screens", async () => {
    await renderTransactionsAndHome();
    await expectHome(500, "Falta pagar R$ 100,00");

    await fireEvent.press(
      screen.getByTestId(`transaction-item-${expenseInstallmentId}`)
    );
    await fireEvent.press(screen.getByTestId("action-delete-button"));
    await fireEvent.press(
      await screen.findByTestId("actions-confirm-execute-button")
    );

    await waitFor(() =>
      expect(transactions().queryByText("Conta de luz")).toBeNull()
    );
    await expectHome(500, "Tudo pago", {
      cashFlow: "R$ 500,00",
      expenses: "R$ 0,00",
    });
    const row = await env.db.getFirstAsync<{ deleted_at: string | null }>(
      "SELECT deleted_at FROM transactions WHERE id = ?",
      expenseTransactionId
    );
    expect(row?.deleted_at).toEqual(expect.any(String));
  });
});
