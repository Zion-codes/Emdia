import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { expectFinanceInvalidated } from "../../../../tests/helpers/queryExpectations";
import { getMonthlySummary, type MonthlySummary } from "../../../database";
import * as database from "../../../database/repositories/goals";
import { useDatabase } from "../../../state/database";
import { usePrivacy, useMoney } from "../../../state/privacy";
import { HIDDEN_MONEY } from "../../../shared/utils/format";
import { HomeGoal, HomeBudgets } from "./HomeGoalBudgets";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/privacy", () => ({
  usePrivacy: jest.fn(),
  useMoney: jest.fn(),
}));
const month = "2026-11";
const queryClient = new QueryClient();
function cards(summary: MonthlySummary) {
  return (
    <QueryClientProvider client={queryClient}>
      <HomeGoal summary={summary} month={month} />
      <HomeBudgets summary={summary} />
    </QueryClientProvider>
  );
}
beforeEach(() => {
  jest
    .mocked(usePrivacy)
    .mockReturnValue({ isHidden: false, toggle: jest.fn() });
  jest.mocked(useMoney).mockReturnValue((n) => `R$ ${n}`);
});
it("sets and edits the local goal, retaining the prior month and recovering from a write failure", async () => {
  const db = await createTestDatabase();
  jest.mocked(useDatabase).mockReturnValue(db);
  const initial = await getMonthlySummary(db, { month });
  const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
  const app = await render(cards(initial));
  try {
    await fireEvent.press(screen.getByLabelText("Definir meta de gastos"));
    await fireEvent.press(screen.getByRole("button", { name: "Salvar meta" }));
    expect(screen.getByText(/Use até duas casas decimais/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText(/^Valor da meta/), "0");
    await fireEvent.press(screen.getByRole("button", { name: "Salvar meta" }));
    expect(screen.getByText(/Informe um valor maior que zero/)).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText(/^Valor da meta/),
      "1.000,00"
    );
    const failure = jest
      .spyOn(database, "setGoalForMonth")
      .mockRejectedValueOnce(new Error("write"));
    await fireEvent.press(screen.getByRole("button", { name: "Salvar meta" }));
    expect(await screen.findByText(/Tente novamente/)).toBeTruthy();
    failure.mockRestore();
    await fireEvent.press(screen.getByRole("button", { name: "Salvar meta" }));
    await waitFor(() =>
      expect(screen.queryByLabelText(/^Valor da meta/)).toBeNull()
    );
    expectFinanceInvalidated(invalidateSpy);
    expect(
      (await getMonthlySummary(db, { month: "2026-10" })).goalAmount
    ).toBeNull();
    expect((await getMonthlySummary(db, { month: "2026-12" })).goalAmount).toBe(
      1000
    );
    for (const spent of [500, 810, 1050]) {
      await app.rerender(
        cards({
          ...initial,
          goalAmount: 1000,
          totals: { ...initial.totals, expenseTotal: spent },
          categoryBudgets: [
            {
              categoryId: "c1",
              categoryName: "Mercado",
              categoryIcon: null,
              categoryColor: null,
              budgetAmount: 1000,
              spentAmount: spent,
              remainingAmount: 1000 - spent,
              percentage: spent / 10,
              isExceeded: spent > 1000,
            },
          ],
        })
      );
      expect(screen.getAllByText(`${spent / 10}%`)).toHaveLength(2);
    }
    await fireEvent.press(screen.getByLabelText("Editar meta de gastos"));
    expect(screen.getByLabelText(/^Valor da meta/)).toHaveDisplayValue(
      "1.000,00"
    );
    await fireEvent.press(screen.getByLabelText("Fechar"));
    jest
      .mocked(usePrivacy)
      .mockReturnValue({ isHidden: true, toggle: jest.fn() });
    jest.mocked(useMoney).mockReturnValue(() => HIDDEN_MONEY);
    await app.rerender(
      cards({
        ...initial,
        goalAmount: 1000,
        categoryBudgets: [
          {
            categoryId: "c1",
            categoryName: "Mercado",
            categoryIcon: null,
            categoryColor: null,
            budgetAmount: 100,
            spentAmount: 60,
            remainingAmount: 40,
            percentage: 60,
            isExceeded: false,
          },
        ],
      })
    );
    expect(screen.queryByText(/%/)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Editar meta de gastos"));
    expect(screen.getByLabelText(/^Valor da meta/)).toHaveDisplayValue("");
    expect(
      screen.getByLabelText(/^Valor da meta/).props.secureTextEntry
    ).toBeUndefined();
    await fireEvent.changeText(
      screen.getByLabelText(/^Valor da meta/),
      "50000"
    );
    expect(screen.getByLabelText(/^Valor da meta/)).toHaveDisplayValue(
      "500,00"
    );
    await fireEvent.press(screen.getByRole("button", { name: "Salvar meta" }));
    await waitFor(async () =>
      expect((await getMonthlySummary(db, { month })).goalAmount).toBe(500)
    );
  } finally {
    await app.unmount();
    await db.closeAsync();
    queryClient.clear();
  }
});

it("confirms before removing the goal, cancels without removing, handles errors, and invalidates summary queries", async () => {
  const db = await createTestDatabase();
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    await database.setGoalForMonth(db, "2026-10", 800);
    await database.setGoalForMonth(db, month, 1000);
    await database.setGoalForMonth(db, "2026-12", 1200);
    const initial = await getMonthlySummary(db, { month });
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    const app = await render(cards(initial));
    try {
      await fireEvent.press(screen.getByLabelText("Editar meta de gastos"));
      await fireEvent.press(screen.getByTestId("home-goal-remove-button"));
      expect(
        screen.getByText(
          "Remover a meta a partir de novembro de 2026? Os meses seguintes também ficarão sem meta. Meses anteriores não mudam."
        )
      ).toBeTruthy();

      await fireEvent.press(
        screen.getByTestId("home-goal-cancel-remove-button")
      );
      expect(screen.queryByTestId("home-goal-remove-confirm-box")).toBeNull();
      expect((await getMonthlySummary(db, { month })).goalAmount).toBe(1000);

      await fireEvent.press(screen.getByTestId("home-goal-remove-button"));
      let rejectPending!: (error: Error) => void;
      const pending = new Promise<void>((_, reject) => {
        rejectPending = reject;
      });
      const removeSpy = jest
        .spyOn(database, "removeGoalFromMonth")
        .mockReturnValueOnce(pending);

      const pressPromise = fireEvent.press(
        screen.getByTestId("home-goal-confirm-remove-button")
      );
      await waitFor(() => expect(removeSpy).toHaveBeenCalledTimes(1));
      await fireEvent.press(screen.getByLabelText("Fechar"));
      expect(screen.getByTestId("home-goal-remove-confirm-box")).toBeTruthy();

      await act(async () => {
        rejectPending(new Error("remove failed"));
        await pressPromise;
      });
      expect(
        await screen.findByText(
          "Não foi possível remover a meta. Tente novamente."
        )
      ).toBeTruthy();
      removeSpy.mockRestore();

      await fireEvent.press(
        screen.getByTestId("home-goal-confirm-remove-button")
      );
      await waitFor(() =>
        expect(screen.queryByTestId("home-goal-remove-confirm-box")).toBeNull()
      );
      expectFinanceInvalidated(invalidateSpy);
      expect(
        (await getMonthlySummary(db, { month: "2026-10" })).goalAmount
      ).toBe(800);
      expect((await getMonthlySummary(db, { month })).goalAmount).toBeNull();
      expect(
        (await getMonthlySummary(db, { month: "2026-12" })).goalAmount
      ).toBeNull();
    } finally {
      await app.unmount();
    }
  } finally {
    jest.restoreAllMocks();
    await db.closeAsync();
    queryClient.clear();
  }
});
