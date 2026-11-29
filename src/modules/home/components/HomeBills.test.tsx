import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createTransaction,
  getSelfOwner,
  listTransactions,
  type TransactionListItem,
} from "../../../database";
import { useDatabase } from "../../../state/database";
import { PrivacyProvider } from "../../../state/privacy";
import { HomeBills } from "./HomeBills";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));

it("shows the four earliest pending bills, excludes projected bills and records a local payment", async () => {
  const db = await createTestDatabase();
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    const owner = (await getSelfOwner(db))!;
    await createTransaction(db, {
      name: "Mercado",
      amount: 85,
      type: "EXPENSE",
      dueDate: "2026-11-28",
      ownerId: owner.id,
    });
    const [first] = await listTransactions(db, { month: "2026-11" });
    const client = new QueryClient(),
      onOpen = jest.fn();
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const renderBills = (bills: TransactionListItem[]) => (
      <QueryClientProvider client={client}>
        <PrivacyProvider>
          <HomeBills
            bills={bills}
            month="2026-11"
            ownerName="Ana"
            onOpen={onOpen}
          />
        </PrivacyProvider>
      </QueryClientProvider>
    );
    const view = await render(renderBills([]));
    expect(
      await screen.findByText("Nenhuma conta a pagar pendente em novembro.")
    ).toBeTruthy();
    const bill = { ...first, isOverdue: true };
    const extra = (id: string, changes: Partial<TransactionListItem>) => ({
      ...bill,
      name: id,
      installmentId: id,
      ...changes,
    });
    await view.rerender(
      renderBills([
        extra("dezembro", { dueDate: "2026-11-30", isOverdue: false }),
        bill,
        extra("plano", {
          number: 2,
          installmentsCount: 3,
          paidAmount: 35,
          remainingAmount: 50,
        }),
        extra("assinatura", { recurrence: true }),
        extra("corrente", { isOverdue: false }),
        extra("projeção", { isProjected: true }),
        extra("paga", { status: "PAID" }),
        extra("receita", { type: "INCOME" }),
      ])
    );
    expect(screen.getByText("3 atrasadas")).toBeTruthy();
    expect(screen.queryByText("projeção")).toBeNull();
    expect(screen.queryByText("dezembro")).toBeNull();
    expect(screen.getByText(/2\/3 · 28 de nov/)).toBeTruthy();
    expect(screen.getByText(/Recorrente · 28 de nov/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Ver mais 1 em Transações"));
    expect(onOpen).toHaveBeenCalledWith();
    await fireEvent.press(screen.getByText("Mercado"));
    expect(onOpen).toHaveBeenCalledWith(bill);
    await view.rerender(renderBills([bill]));
    expect(screen.getByText("1 atrasada")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Quitar Mercado"));
    await fireEvent.press(screen.getByTestId("payment-settle-button"));
    await fireEvent.press(screen.getByTestId("payment-confirm-settle-button"));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["monthly-summary"] })
    );
    const [settled] = await listTransactions(db, { month: "2026-11" });
    expect(settled.status).toBe("PAID");
  } finally {
    await db.closeAsync();
  }
});
