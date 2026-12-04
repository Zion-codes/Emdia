import {
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import {
  createCategory,
  createTransaction,
  getSelfOwner,
} from "../../../database";
import { TransactionsScreen } from "../../transactions/screens/TransactionsScreen";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";
import { CategoriesScreen } from "./CategoriesScreen";

describe("exclusão de categoria preserva o histórico, com SQLite real em memória (ZIO-46)", () => {
  let env: FinancialTestDatabase;
  let categoryId: string;
  let installmentId: string;

  beforeEach(async () => {
    env = await setupFinancialTestDatabase();
    const owner = await getSelfOwner(env.db);
    const category = await createCategory(env.db, {
      name: "Educação",
      budget: 400,
      month: "2026-08",
    });
    categoryId = category.id;
    for (const [name, dueDate] of [
      ["Matrícula", "2026-11-10"],
      ["Curso", "2026-09-10"],
    ] as const) {
      const created = await createTransaction(env.db, {
        name,
        type: "EXPENSE",
        amount: 100,
        dueDate,
        ownerId: owner!.id,
        categoryId,
      });
      if (name === "Curso") installmentId = created.installments[0].id;
    }
  });

  afterEach(async () => {
    await env.cleanup();
  });

  it("confirma quantos lançamentos são afetados e mantém a categoria no histórico", async () => {
    await env.renderScreens(<CategoriesScreen />);
    await fireEvent.press(
      await screen.findByRole("button", { name: "Excluir Educação" })
    );
    expect(
      screen.getByText("2 lançamentos mantêm a categoria no histórico.")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "1 orçamento será encerrado a partir de novembro de 2026. Os meses anteriores continuam nos relatórios."
      )
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Confirmar exclusão" })
    );
    await waitFor(() =>
      expect(screen.getByText("Nenhuma categoria cadastrada.")).toBeTruthy()
    );

    const stored = await env.db.getAllAsync<{ category_id: string }>(
      "SELECT category_id FROM transactions ORDER BY name"
    );
    expect(stored).toEqual([
      { category_id: categoryId },
      { category_id: categoryId },
    ]);

    await env.renderScreens(<TransactionsScreen />);
    await fireEvent.press(await screen.findByTestId("prev-month-button"));
    await fireEvent.press(await screen.findByTestId("prev-month-button"));
    await fireEvent.press(
      await screen.findByTestId(`transaction-item-${installmentId}`)
    );
    expect(await screen.findByText("Educação")).toBeTruthy();
    await fireEvent.press(await screen.findByTestId("action-edit-button"));
    expect(
      await screen.findByRole("button", {
        name: "Categoria, Educação",
      })
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Curso atualizado"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() =>
      expect(screen.queryByTestId("tx-form-save-button")).toBeNull()
    );
    await waitFor(() =>
      expect(
        within(
          screen.getByTestId(`transaction-item-${installmentId}`)
        ).getByText("Curso atualizado")
      ).toBeTruthy()
    );
    const edited = await env.db.getFirstAsync<{ category_id: string }>(
      "SELECT category_id FROM transactions WHERE name = 'Curso atualizado'"
    );
    expect(edited?.category_id).toBe(categoryId);
  });
});
