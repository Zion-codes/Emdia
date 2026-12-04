import type { QueryClient } from "@tanstack/react-query";
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import {
  createInvoice,
  createTransaction,
  getSelfOwner,
  type MonthlySummary,
  payInvoice,
} from "../../../database";
import { queryKeys } from "../../../shared/query/queryKeys";
import { HomeScreen } from "../../home/screens/HomeScreen";
import { InvoicesScreen } from "./InvoicesScreen";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";

const TODAY = "2026-11-15";
const MONTH = "2026-11";

type InvoiceState = {
  pending: string;
  paid: string;
  used: string;
  available: string;
};

describe("InvoicesScreen integration with real in-memory SQLite", () => {
  let env: FinancialTestDatabase;
  let queryClient: QueryClient;
  let invoiceId: string;
  let purchaseId: string;

  beforeEach(async () => {
    env = await setupFinancialTestDatabase();
    const owner = await getSelfOwner(env.db);
    const invoice = await createInvoice(env.db, {
      name: "Cartão Azul",
      dueDay: 20,
      limitAmount: 500,
    });
    invoiceId = invoice.id;
    const purchase = await createTransaction(env.db, {
      name: "Notebook",
      type: "EXPENSE",
      amount: 600,
      dueDate: "2026-11-20",
      installmentsCount: 3,
      ownerId: owner!.id,
      invoiceId,
    });
    purchaseId = purchase.id;
  });

  afterEach(async () => {
    await env.cleanup();
  });

  const renderInvoicesAndHome = async () => {
    queryClient = await env.renderScreens(
      <>
        <HomeScreen />
        <InvoicesScreen />
      </>
    );
  };

  const invoices = () => within(screen.getByTestId("invoices-screen"));

  const readLedger = () =>
    env.db.getAllAsync<{ amount: number; paid_at: string }>(
      `SELECT p.amount, p.paid_at
       FROM installment_payments p
       INNER JOIN installments i ON i.id = p.installment_id
       WHERE i.transaction_id = ? AND p.deleted_at IS NULL
       ORDER BY p.created_at ASC, p.rowid ASC`,
      purchaseId
    );

  async function expectInvoice(state: InvoiceState): Promise<void> {
    await waitFor(() => {
      expect(invoices().getByTestId("invoice-month-pending")).toHaveTextContent(
        state.pending
      );
      expect(invoices().getByTestId("invoice-month-paid")).toHaveTextContent(
        state.paid
      );
      expect(invoices().getByTestId("invoice-used-limit")).toHaveTextContent(
        state.used
      );
      expect(
        invoices().getByTestId("invoice-available-limit")
      ).toHaveTextContent(state.available);
    });
  }

  /** Realized balance from the summary that Início itself loaded. */
  const homeRealizedCashFlow = () =>
    queryClient.getQueryData<{ summary: MonthlySummary }>(
      queryKeys.monthlySummary.dashboard(MONTH, null, null)
    )?.summary.totals.realizedCashFlow;

  async function expectHome(realized: number, toPay: string): Promise<void> {
    await waitFor(() => {
      expect(homeRealizedCashFlow()).toBe(realized);
      expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(toPay);
      // Only November's installment counts by competence.
      expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
        "R$ 200,00"
      );
    });
  }

  async function openPaymentModal(): Promise<void> {
    await fireEvent.press(
      await invoices().findByRole("button", { name: "Pagar fatura" })
    );
    expect(screen.getByTestId("invoice-payment-modal")).toBeTruthy();
  }

  it("pays the invoice partially and then in full, refreshing limit and Início", async () => {
    await renderInvoicesAndHome();
    await expectInvoice({
      pending: "R$ 200,00",
      paid: "R$ 0,00",
      used: "R$ 600,00",
      available: "-R$ 100,00",
    });
    await expectHome(0, "Falta pagar R$ 200,00");

    await openPaymentModal();
    await fireEvent.press(screen.getByTestId("invoice-payment-mode-partial"));
    await fireEvent.changeText(
      screen.getByTestId("invoice-payment-amount-input"),
      "50,00"
    );
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await expectInvoice({
      pending: "R$ 150,00",
      paid: "R$ 50,00",
      used: "R$ 550,00",
      available: "-R$ 50,00",
    });
    await expectHome(-50, "Falta pagar R$ 150,00");
    await waitFor(() =>
      expect(
        within(screen.getByTestId("snackbar")).getByText("Fatura paga")
      ).toBeTruthy()
    );

    await openPaymentModal();
    expect(
      screen.getByTestId("invoice-payment-pending-label")
    ).toHaveTextContent("Saldo pendente: R$ 150,00");
    await fireEvent.press(
      screen.getByRole("button", { name: "Quitar R$ 150,00" })
    );

    await expectInvoice({
      pending: "R$ 0,00",
      paid: "R$ 200,00",
      used: "R$ 400,00",
      available: "R$ 100,00",
    });
    await expectHome(-200, "Tudo pago");
    expect(invoices().getByText("Fatura paga")).toBeTruthy();
    await expect(readLedger()).resolves.toEqual([
      { amount: 5000, paid_at: TODAY },
      { amount: 15000, paid_at: TODAY },
    ]);

    // A fresh cache over the same database proves the payments persisted.
    await renderInvoicesAndHome();
    await expectInvoice({
      pending: "R$ 0,00",
      paid: "R$ 200,00",
      used: "R$ 400,00",
      available: "R$ 100,00",
    });
    await expectHome(-200, "Tudo pago");
  });

  it("refreshes the pending amount after a concurrent payment without double charging", async () => {
    await renderInvoicesAndHome();
    await expectInvoice({
      pending: "R$ 200,00",
      paid: "R$ 0,00",
      used: "R$ 600,00",
      available: "-R$ 100,00",
    });

    await openPaymentModal();
    expect(
      screen.getByRole("button", { name: "Quitar R$ 200,00" })
    ).toBeTruthy();

    await payInvoice(env.db, {
      invoiceId,
      month: MONTH,
      amount: 30,
      paidAt: TODAY,
    });
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() =>
      expect(screen.getByTestId("invoice-payment-error")).toHaveTextContent(
        "O valor da fatura mudou para R$ 170,00. Confira e confirme novamente."
      )
    );
    expect(
      screen.getByTestId("invoice-payment-pending-label")
    ).toHaveTextContent("Saldo pendente: R$ 170,00");
    await expect(readLedger()).resolves.toEqual([
      { amount: 3000, paid_at: TODAY },
    ]);
    await expectInvoice({
      pending: "R$ 170,00",
      paid: "R$ 30,00",
      used: "R$ 570,00",
      available: "-R$ 70,00",
    });

    await fireEvent.press(
      screen.getByRole("button", { name: "Quitar R$ 170,00" })
    );

    await expectInvoice({
      pending: "R$ 0,00",
      paid: "R$ 200,00",
      used: "R$ 400,00",
      available: "R$ 100,00",
    });
    await expect(readLedger()).resolves.toEqual([
      { amount: 3000, paid_at: TODAY },
      { amount: 17000, paid_at: TODAY },
    ]);
  });

  it("writes nothing for an amount above the pending balance or a cancelled payment", async () => {
    await renderInvoicesAndHome();
    await expectInvoice({
      pending: "R$ 200,00",
      paid: "R$ 0,00",
      used: "R$ 600,00",
      available: "-R$ 100,00",
    });

    await openPaymentModal();
    await fireEvent.press(screen.getByTestId("invoice-payment-mode-partial"));
    await fireEvent.changeText(
      screen.getByTestId("invoice-payment-amount-input"),
      "200,01"
    );
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    expect(screen.getByTestId("invoice-payment-error")).toHaveTextContent(
      "O valor informado excede o saldo pendente da fatura."
    );
    await expect(readLedger()).resolves.toEqual([]);

    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    await waitFor(() =>
      expect(screen.queryByTestId("invoice-payment-amount-input")).toBeNull()
    );
    await expect(readLedger()).resolves.toEqual([]);
    await expectInvoice({
      pending: "R$ 200,00",
      paid: "R$ 0,00",
      used: "R$ 600,00",
      available: "-R$ 100,00",
    });
    await expectHome(0, "Falta pagar R$ 200,00");
  });
});
