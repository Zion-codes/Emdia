import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { processColor } from "react-native";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { expectFinanceInvalidated } from "../../../../tests/helpers/queryExpectations";
import {
  createTransaction,
  getSelfOwner,
  listTransactions,
  type TransactionListItem,
} from "../../../database";
import { iconPaths } from "../../../shared/icons/iconPaths";
import { palettes } from "../../../theme/colors";
import { useDatabase } from "../../../state/database";
import { PrivacyProvider } from "../../../state/privacy";
import { HomeBills } from "./HomeBills";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: jest.fn(), clear: jest.fn() }),
}));

it("shows the four earliest pending bills, opens projected bills without offering payment and records a local payment", async () => {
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
    const renderBills = (
      bills: TransactionListItem[],
      hasPreviousMonthsOverdue?: boolean
    ) => (
      <QueryClientProvider client={client}>
        <PrivacyProvider>
          <HomeBills
            bills={bills}
            month="2026-11"
            ownerLabel="Ana"
            hasPreviousMonthsOverdue={hasPreviousMonthsOverdue}
            onOpen={onOpen}
          />
        </PrivacyProvider>
      </QueryClientProvider>
    );
    const view = await render(renderBills([]));
    expect(
      await screen.findByText("Nenhuma conta a pagar pendente em novembro.")
    ).toBeTruthy();
    const doneIcon = screen.getByTestId("home-bills-empty-icon", {
      includeHiddenElements: true,
    });
    expect(
      doneIcon.queryAll((node) => typeof node.props.d === "string")[0].props
    ).toMatchObject({
      d: iconPaths["checkmark-circle"],
      fill: { payload: processColor(palettes.light.success), type: 0 },
    });

    await view.rerender(renderBills([], true));
    expect(
      screen.getByText("Nenhuma conta a pagar pendente em novembro.")
    ).toBeTruthy();
    const neutralIcon = screen.getByTestId("home-bills-empty-icon", {
      includeHiddenElements: true,
    });
    expect(
      neutralIcon.queryAll((node) => typeof node.props.d === "string")[0].props
    ).toMatchObject({
      d: iconPaths["calendar-outline"],
      fill: { payload: processColor(palettes.light.textMuted), type: 0 },
    });
    const bill = { ...first, isOverdue: true };
    const extra = (id: string, changes: Partial<TransactionListItem>) => ({
      ...bill,
      name: id,
      installmentId: id,
      ...changes,
    });
    const projected = extra("projeção", {
      isProjected: true,
      recurrence: true,
      dueDate: "2026-11-26",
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
        projected,
        extra("paga", { status: "PAID" }),
        extra("receita", { type: "INCOME" }),
      ])
    );
    expect(screen.getByText("3 atrasadas")).toBeTruthy();
    expect(screen.getByText(/Projetada · 26 de nov/)).toBeTruthy();
    expect(screen.queryByLabelText("Quitar projeção")).toBeNull();
    await fireEvent.press(screen.getByText("projeção"));
    expect(onOpen).toHaveBeenCalledWith(projected);
    expect(screen.queryByText("dezembro")).toBeNull();
    expect(screen.getByText(/2\/3 · 28 de nov/)).toBeTruthy();
    expect(screen.getByText(/Recorrente · 28 de nov/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Ver mais 2 em Transações"));
    expect(onOpen).toHaveBeenCalledWith();
    await fireEvent.press(screen.getByText("Mercado"));
    expect(onOpen).toHaveBeenCalledWith(bill);
    await view.rerender(renderBills([bill], true));
    expect(screen.getByText("1 atrasada")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Quitar Mercado"));
    await fireEvent.press(screen.getByTestId("payment-settle-button"));
    await fireEvent.press(screen.getByTestId("payment-confirm-settle-button"));
    await waitFor(() => expectFinanceInvalidated(invalidate));
    const [settled] = await listTransactions(db, { month: "2026-11" });
    expect(settled.status).toBe("PAID");
  } finally {
    await db.closeAsync();
  }
});
