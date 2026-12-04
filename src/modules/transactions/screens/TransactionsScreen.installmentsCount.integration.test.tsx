import {
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import {
  createTransaction,
  getSelfOwner,
  settleInstallment,
} from "../../../database";
import { TransactionsScreen } from "./TransactionsScreen";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";

describe("installments_count após excluir parcelas abertas, com SQLite real em memória (ZIO-74)", () => {
  let env: FinancialTestDatabase;
  let transactionId: string;
  let firstInstallmentId: string;

  beforeEach(async () => {
    env = await setupFinancialTestDatabase();
    const owner = await getSelfOwner(env.db);
    const purchase = await createTransaction(env.db, {
      name: "Geladeira",
      type: "EXPENSE",
      amount: 400,
      dueDate: "2026-11-10",
      ownerId: owner!.id,
      installmentsCount: 4,
    });
    transactionId = purchase.id;
    firstInstallmentId = purchase.installments[0].id;
    for (const installment of purchase.installments.slice(0, 2)) {
      await settleInstallment(env.db, installment.id, {
        confirmed: true,
        paidAt: "2026-11-10",
      });
    }
  });

  afterEach(async () => {
    await env.cleanup();
  });

  const activeInstallments = () =>
    env.db.getAllAsync<{ number: number; status: string; due_date: string }>(
      `SELECT number, status, due_date FROM installments
       WHERE transaction_id = ? AND deleted_at IS NULL ORDER BY number`,
      transactionId
    );

  const storedCount = async () =>
    (
      await env.db.getFirstAsync<{ installments_count: number }>(
        "SELECT installments_count FROM transactions WHERE id = ?",
        transactionId
      )
    )?.installments_count;

  const rowTestId = () => `transaction-item-${firstInstallmentId}`;
  const row = () => screen.getByTestId(rowTestId());

  async function deleteOpenInstallments(): Promise<void> {
    await env.renderScreens(<TransactionsScreen />);
    await fireEvent.press(await screen.findByTestId(rowTestId()));
    await fireEvent.press(screen.getByTestId("action-delete-button"));
    await fireEvent.press(
      await screen.findByTestId("actions-confirm-execute-button")
    );
    await waitFor(() =>
      expect(
        within(screen.getByTestId("snackbar")).getByText(
          "Parcelas em aberto excluídas"
        )
      ).toBeTruthy()
    );
    expect(await activeInstallments()).toHaveLength(2);
  }

  /** Reabre a tela com cache novo, como ao voltar ao app depois da exclusão. */
  async function openEditForm(): Promise<void> {
    await env.renderScreens(<TransactionsScreen />);
    await fireEvent.press(await screen.findByTestId(rowTestId()));
    await fireEvent.press(await screen.findByTestId("action-edit-button"));
  }

  it("mostra a contagem real ao editar e salvar a data não recria as parcelas excluídas", async () => {
    await deleteOpenInstallments();
    expect(await storedCount()).toBe(4);

    await openEditForm();
    await waitFor(() =>
      expect(
        screen.getByTestId("tx-form-installments-input")
      ).toHaveDisplayValue("2")
    );

    await fireEvent.press(screen.getByTestId("tx-form-due-date"));
    await fireEvent(
      screen.getByTestId("native-date-time-picker"),
      "onChange",
      { type: "set", nativeEvent: {} },
      new Date(2026, 11, 25)
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() =>
      expect(screen.queryByTestId("tx-form-save-button")).toBeNull()
    );
    expect(await activeInstallments()).toEqual([
      expect.objectContaining({ number: 1, status: "PAID" }),
      expect.objectContaining({ number: 2, status: "PAID" }),
    ]);
    expect(await storedCount()).toBe(2);
    await waitFor(() => expect(within(row()).getByText(/^1\/2/)).toBeTruthy());
  });

  it("salvar só o nome também não recria parcelas e acerta a contagem", async () => {
    await deleteOpenInstallments();

    await openEditForm();
    await waitFor(() =>
      expect(
        screen.getByTestId("tx-form-installments-input")
      ).toHaveDisplayValue("2")
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Geladeira nova"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() =>
      expect(screen.queryByTestId("tx-form-save-button")).toBeNull()
    );
    expect(await activeInstallments()).toHaveLength(2);
    expect(await storedCount()).toBe(2);
  });

  it("aumentar as parcelas na edição cria só as novas abertas", async () => {
    await deleteOpenInstallments();

    await openEditForm();
    await waitFor(() =>
      expect(
        screen.getByTestId("tx-form-installments-input")
      ).toHaveDisplayValue("2")
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "3"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() =>
      expect(screen.queryByTestId("tx-form-save-button")).toBeNull()
    );
    expect(await activeInstallments()).toEqual([
      expect.objectContaining({ number: 1, status: "PAID" }),
      expect.objectContaining({ number: 2, status: "PAID" }),
      expect.objectContaining({ number: 3, status: "PENDING" }),
    ]);
    expect(await storedCount()).toBe(3);
  });
});
