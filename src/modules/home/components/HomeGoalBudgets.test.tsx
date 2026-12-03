import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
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
