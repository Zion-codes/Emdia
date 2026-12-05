import {
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import {
  createInvoice,
  createOwner,
  getSelfOwner,
  getTransactionGroup,
} from "../../../database";
import { TransactionsScreen } from "./TransactionsScreen";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";

describe("dividir compra na criação com SQLite real em memória", () => {
  let env: FinancialTestDatabase;

  beforeEach(async () => {
    env = await setupFinancialTestDatabase();
  });

  afterEach(async () => {
    await env.cleanup();
  });

  it("cria uma parte por responsável no mesmo grupo, no ciclo do cartão", async () => {
    const self = await getSelfOwner(env.db);
    const maria = await createOwner(env.db, { name: "Maria" });
    const card = await createInvoice(env.db, {
      name: "Nubank",
      dueDay: 17,
      closingDay: 10,
    });
    await env.renderScreens(<TransactionsScreen />);

    await fireEvent.press(await screen.findByTestId("add-transaction-button"));
    await fireEvent.changeText(
      await screen.findByTestId("tx-form-name-input"),
      "Geladeira"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "2"
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "10001"
    );
    await fireEvent.press(screen.getByTestId("tx-form-invoice"));
    await fireEvent.press(screen.getByTestId(`tx-form-invoice-${card.id}`));
    await fireEvent.press(screen.getByTestId("tx-form-due-date"));
    await fireEvent(
      screen.getByTestId("native-date-time-picker"),
      "onChange",
      { type: "set", nativeEvent: {} },
      new Date(2026, 10, 12)
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-notes-input"),
      "Dividida com Maria"
    );
    await fireEvent(
      screen.getByTestId("tx-form-split-switch"),
      "valueChange",
      true
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(screen.getByTestId("tx-form-split-remainder")).toHaveTextContent(
      "1 centavo a mais para você."
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() =>
      expect(
        within(screen.getByTestId("snackbar")).getByText(
          "Lançamento criado e dividido"
        )
      ).toBeTruthy()
    );
    const rows = await env.db.getAllAsync<{
      group_id: string | null;
      notes: string | null;
      purchase_date: string | null;
    }>(
      "SELECT group_id, notes, purchase_date FROM transactions WHERE deleted_at IS NULL"
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => [row.notes, row.purchase_date])).toEqual([
      ["Dividida com Maria", "2026-11-12"],
      ["Dividida com Maria", "2026-11-12"],
    ]);
    expect(rows[0].group_id).not.toBeNull();
    const group = await getTransactionGroup(env.db, rows[0].group_id!);
    const byOwner = Object.fromEntries(
      group.map((transaction) => [transaction.ownerId, transaction])
    );
    expect(byOwner[self!.id]).toEqual(
      expect.objectContaining({
        amount: 50.01,
        installmentsCount: 2,
        invoiceId: card.id,
        recurrence: false,
      })
    );
    expect(byOwner[maria.id]).toEqual(
      expect.objectContaining({ amount: 50, installmentsCount: 2 })
    );
    expect(
      byOwner[self!.id].installments.map((installment) => [
        installment.amount,
        installment.dueDate,
      ])
    ).toEqual([
      [25, "2026-12-17"],
      [25.01, "2027-01-17"],
    ]);
  });

  it("pede confirmação de duplicidade e grava com Salvar mesmo assim", async () => {
    await createOwner(env.db, { name: "Maria" });
    await env.renderScreens(<TransactionsScreen />);

    const fillAndSave = async (): Promise<void> => {
      await fireEvent.press(
        await screen.findByTestId("add-transaction-button")
      );
      await fireEvent.changeText(
        await screen.findByTestId("tx-form-name-input"),
        "Pizza"
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-amount-input"),
        "8000"
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent(
        screen.getByTestId("tx-form-split-switch"),
        "valueChange",
        true
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    };
    const count = async () =>
      (
        await env.db.getFirstAsync<{ total: number }>(
          "SELECT COUNT(*) AS total FROM transactions WHERE deleted_at IS NULL"
        )
      )?.total;

    await fillAndSave();
    await waitFor(async () => expect(await count()).toBe(2));
    await waitFor(() =>
      expect(screen.queryByTestId("tx-form-name-input")).toBeNull()
    );

    await fillAndSave();
    await fireEvent.press(
      await screen.findByTestId("tx-form-confirm-duplicate-button")
    );
    await waitFor(async () => expect(await count()).toBe(4));
  });

  it.each([
    ["1000", 1000],
    ["1001", 1001],
  ])(
    "divide %s por parcela igualmente e cada mês soma exatamente o valor da parcela",
    async (typed, perInstallmentCents) => {
      await createOwner(env.db, { name: "Maria" });
      await env.renderScreens(<TransactionsScreen />);

      await fireEvent.press(
        await screen.findByTestId("add-transaction-button")
      );
      await fireEvent.changeText(
        await screen.findByTestId("tx-form-name-input"),
        "Academia"
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-installments-input"),
        "3"
      );
      await fireEvent.press(screen.getByTestId("tx-form-amount-mode-per"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-amount-input"),
        typed
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent(
        screen.getByTestId("tx-form-split-switch"),
        "valueChange",
        true
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));

      await waitFor(() =>
        expect(
          within(screen.getByTestId("snackbar")).getByText(
            "Lançamento criado e dividido"
          )
        ).toBeTruthy()
      );
      const months = await env.db.getAllAsync<{
        number: number;
        total: number;
      }>(
        `SELECT i.number, SUM(i.amount) AS total
         FROM installments i
         INNER JOIN transactions t ON t.id = i.transaction_id
         WHERE t.deleted_at IS NULL AND i.deleted_at IS NULL
         GROUP BY i.number
         ORDER BY i.number`
      );
      expect(months.map((month) => month.total)).toEqual([
        perInstallmentCents,
        perInstallmentCents,
        perInstallmentCents,
      ]);
      const total = await env.db.getFirstAsync<{ total: number }>(
        "SELECT SUM(amount) AS total FROM transactions WHERE deleted_at IS NULL"
      );
      expect(total?.total).toBe(perInstallmentCents * 3);
    }
  );
});
