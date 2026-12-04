import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { expectFinanceInvalidated } from "../../../../tests/helpers/queryExpectations";
import {
  createOwner,
  createSplitTransaction,
  getSelfOwner,
  getTransactionById,
  registerInstallmentPayment,
  settlePurchaseBalance,
  settleTransactionGroup,
} from "../../../database";
import { useDatabase } from "../../../state/database";
import { invalidateFinance } from "../../../shared/query/invalidateFinance";
import { PrivacyProvider } from "../../../state/privacy";
import { PurchasePaymentActions } from "./PurchasePaymentActions";

jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: jest.fn(), clear: jest.fn() }),
}));

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));

it("confirms the selected share separately from the month of the entire group", async () => {
  const db = await createTestDatabase();
  const client = new QueryClient();
  jest.mocked(useDatabase).mockReturnValue(db);
  const invalidateSpy = jest.spyOn(client, "invalidateQueries");
  const onSuccess = jest.fn(() => invalidateFinance(client));
  try {
    const self = (await getSelfOwner(db))!;
    const other = await createOwner(db, { name: "Ana" });
    const [mine, theirs] = await createSplitTransaction(db, {
      name: "Mesa",
      totalAmount: 100,
      type: "EXPENSE",
      dueDate: "2026-12-10",
      parts: [
        { ownerId: self.id, amount: 60, installmentsCount: 2 },
        { ownerId: other.id, amount: 40, installmentsCount: 2 },
      ],
    });
    const groupId = mine.groupId!;
    await registerInstallmentPayment(db, {
      installmentId: mine.installments[0].id,
      amount: 10,
    });
    const actions = (remainingAmount: number, groupAmount: number) => (
      <QueryClientProvider client={client}>
        <PrivacyProvider>
          <PurchasePaymentActions
            name="Mesa"
            transactionId={mine.id}
            type="EXPENSE"
            remainingAmount={remainingAmount}
            groupId={groupId}
            groupSettlement={{ month: "2026-12", remainingAmount: groupAmount }}
            onSuccess={onSuccess}
          />
        </PrivacyProvider>
      </QueryClientProvider>
    );
    const view = await render(actions(60, 40));
    const openShare = () =>
      fireEvent.press(
        screen.getByRole("button", { name: "Pagar toda esta parte" })
      );
    const confirm = () =>
      fireEvent.press(screen.getByRole("button", { name: "Confirmar" }));
    await openShare();
    await fireEvent.press(screen.getByLabelText("Fechar"));
    expect(onSuccess).not.toHaveBeenCalled();
    await openShare();
    await confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent(/saldo mudou/);
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
    invalidateSpy.mockClear();
    expect(
      (await getTransactionById(db, mine.id))!.installments[1].paidAmount
    ).toBe(0);
    await view.rerender(actions(50, 40));
    await fireEvent.press(
      screen.getByRole("button", { name: /Pagar tudo de dezembro/ })
    );
    expect(screen.getByText(/todos os responsáveis/)).toHaveTextContent(
      /40,00/
    );
    await confirm();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
    expect(
      (await getTransactionById(db, theirs.id))!.installments.map(
        (i) => i.paidAmount
      )
    ).toEqual([20, 0]);
    invalidateSpy.mockClear();
    await expect(
      settleTransactionGroup(db, groupId, {
        month: "2026-12",
        confirmed: true,
        expectedRemainingAmount: 40,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await view.rerender(actions(30, 30));
    await openShare();
    expect(screen.getByText(/vencimentos futuros/)).toHaveTextContent(/30,00/);
    await confirm();
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(2));
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
    invalidateSpy.mockClear();
    expect(
      (await getTransactionById(db, mine.id))!.installments.map(
        (i) => i.paidAmount
      )
    ).toEqual([30, 30]);
    expect(
      (await getTransactionById(db, theirs.id))!.installments[1].paidAmount
    ).toBe(0);
    await expect(settlePurchaseBalance(db, mine.id, 30)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await view.rerender(
      <QueryClientProvider client={client}>
        <PrivacyProvider>
          <PurchasePaymentActions
            name="Salário"
            transactionId="income"
            type="INCOME"
            remainingAmount={25}
            groupId={null}
            groupSettlement={null}
            onSuccess={onSuccess}
          />
        </PrivacyProvider>
      </QueryClientProvider>
    );
    expect(screen.getByRole("button", { name: "Receber tudo" })).toBeTruthy();
    await view.unmount();
  } finally {
    client.clear();
    await db.closeAsync();
  }
});
