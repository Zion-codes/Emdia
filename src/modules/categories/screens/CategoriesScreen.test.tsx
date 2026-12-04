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
import {
  getCategoryBudgetForMonth,
  listCategories,
  setCategoryBudget,
} from "../../../database/repositories/categories";
import * as categories from "../../../database/repositories/categories";
import { DatabaseError } from "../../../database/errors";
import { createOwner } from "../../../database/repositories/owners";
import {
  createTransaction,
  listTransactions,
} from "../../../database/repositories/transactions";
import { formatMonthYear, toMonthKey } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { CategoriesScreen } from "./CategoriesScreen";

const fs = jest.requireActual<{
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
}>("node:fs");

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/privacy", () => ({
  useMoney: () => () => "R$ ••••",
}));

function openScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CategoriesScreen />
    </QueryClientProvider>
  );
}

async function press(label: string) {
  await fireEvent.press(await screen.findByRole("button", { name: label }));
}

it("retries loading, prevents duplicate writes and preserves input across failed saves", async () => {
  const db = await createTestDatabase();
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    jest
      .spyOn(categories, "listCategories")
      .mockRejectedValueOnce(new Error("read"));
    let fail!: (error: Error) => void;
    const pending = new Promise<categories.Category>((_, reject) => {
      fail = reject;
    });
    const save = jest
      .spyOn(categories, "createCategory")
      .mockReturnValueOnce(pending)
      .mockRejectedValueOnce(
        new DatabaseError("CONFLICT", "Categoria em conflito.")
      );
    await openScreen();
    await press("Tentar novamente");
    expect(
      await screen.findByText("Nenhuma categoria cadastrada.")
    ).toBeTruthy();
    await fireEvent(
      await screen.findByRole("button", { name: "Nova categoria" }),
      "responderGrant",
      {
        persist: () => {},
        nativeEvent: { touches: [], changedTouches: [] },
      }
    );
    await press("Nova categoria");
    expect(screen.getByLabelText("Nome da categoria")).toHaveStyle({
      borderColor: "#7A8499",
    });
    await fireEvent(
      screen.getByLabelText("Nome da categoria"),
      "submitEditing"
    );
    await fireEvent.changeText(
      screen.getByLabelText("Nome da categoria"),
      "Saúde"
    );
    const button = screen.getByRole("button", { name: "Salvar" });
    await act(async () => {
      await Promise.all([fireEvent.press(button), fireEvent.press(button)]);
    });
    expect(await screen.findByLabelText("Salvando")).toBeTruthy();
    screen.getByLabelText("Nome da categoria").props.onSubmitEditing();
    await press("Cancelar");
    expect(screen.getByLabelText("Nome da categoria")).toHaveDisplayValue(
      "Saúde"
    );
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error("write")));
    expect(
      await screen.findByText(
        "Não foi possível concluir a operação. Tente novamente."
      )
    ).toBeTruthy();
    await press("Salvar");
    expect(await screen.findByText("Categoria em conflito.")).toBeTruthy();
    await press("Salvar");
    expect(await screen.findByText("Saúde")).toBeTruthy();
    await fireEvent(
      await screen.findByRole("button", { name: "Nova categoria" }),
      "responderGrant",
      {
        persist: () => {},
        nativeEvent: { touches: [], changedTouches: [] },
      }
    );
    await press("Nova categoria");
    await fireEvent.changeText(
      screen.getByLabelText("Nome da categoria"),
      "Lazer"
    );
    await fireEvent(
      screen.getByLabelText("Nome da categoria"),
      "submitEditing"
    );
    expect(await screen.findByText("Lazer")).toBeTruthy();
    let rejectUpdate!: (error: Error) => void;
    const pendingUpdate = new Promise<categories.Category>((_, reject) => {
      rejectUpdate = reject;
    });
    jest
      .spyOn(categories, "updateCategory")
      .mockReturnValueOnce(pendingUpdate)
      .mockRejectedValueOnce(
        new DatabaseError("CONFLICT", "Conflito ao editar.")
      );
    await press("Editar Saúde");
    await press("Salvar");
    await press("Fechar");
    await press("Excluir Saúde");
    await act(async () => rejectUpdate(new Error("write")));
    expect(
      await screen.findByText(
        "Não foi possível concluir a operação. Tente novamente."
      )
    ).toBeTruthy();
    await press("Salvar");
    expect(await screen.findByText("Conflito ao editar.")).toBeTruthy();
  } finally {
    jest.restoreAllMocks();
    await db.closeAsync();
  }
});

it("persists a category and its budget across SQLite connections and requires confirmation to delete", async () => {
  const directory = fs.mkdtempSync(".categories-test-");
  const path = `${directory}/local.sqlite`;
  let db = await createTestDatabase(path);
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    const first = await openScreen();
    expect(
      await screen.findByText("Nenhuma categoria cadastrada.")
    ).toBeTruthy();
    await fireEvent(
      await screen.findByRole("button", { name: "Nova categoria" }),
      "responderGrant",
      {
        persist: () => {},
        nativeEvent: { touches: [], changedTouches: [] },
      }
    );
    await press("Nova categoria");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    await fireEvent.changeText(
      screen.getByLabelText("Nome da categoria"),
      " Saúde "
    );
    await press("Salvar");
    await press("Editar Saúde");
    await fireEvent.changeText(
      screen.getByLabelText("Nome da categoria"),
      "Farmácia"
    );
    const input = screen.getByLabelText("Orçamento mensal");
    await fireEvent.changeText(input, "-2");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    await fireEvent.changeText(input, "1.234");
    expect(screen.getByText(/Use até duas casas decimais/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    await fireEvent.changeText(input, "1234.56");
    await press("Salvar");
    expect(await screen.findByText("Orçamento mensal · R$ ••••")).toBeTruthy();
    await first.unmount();
    await db.closeAsync();
    db = await createTestDatabase(path);
    jest.mocked(useDatabase).mockReturnValue(db);
    await openScreen();
    await press("Editar Farmácia");
    expect(screen.getByLabelText("Orçamento mensal")).toHaveDisplayValue(
      "1234,56"
    );
    await fireEvent.changeText(screen.getByLabelText("Orçamento mensal"), "");
    await press("Salvar");
    const monthLabel = formatMonthYear(new Date());
    expect(
      await screen.findByText(
        `Remover o orçamento de Farmácia a partir de ${monthLabel}? Os meses seguintes também ficarão sem orçamento. Meses anteriores não mudam.`
      )
    ).toBeTruthy();
    await press("Cancelar");
    expect(screen.getByLabelText("Orçamento mensal")).toBeTruthy();
    expect(
      await getCategoryBudgetForMonth(
        db,
        (await listCategories(db))[0].id,
        toMonthKey(new Date())
      )
    ).toBe(1234.56);
    await press("Salvar");
    await press("Remover");
    expect(await screen.findByText("Sem orçamento")).toBeTruthy();
    await press("Excluir Farmácia");
    await press("Cancelar");
    expect(await listCategories(db)).toHaveLength(1);
    await press("Excluir Farmácia");
    await press("Confirmar exclusão");
    await waitFor(() =>
      expect(screen.getByText("Nenhuma categoria cadastrada.")).toBeTruthy()
    );
    expect(await listCategories(db)).toHaveLength(0);
  } finally {
    await db.closeAsync();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

it("explains the empty state and opens creation from the Criar categoria button", async () => {
  const db = await createTestDatabase();
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    await openScreen();
    expect(
      await screen.findByText("Nenhuma categoria cadastrada.")
    ).toBeTruthy();
    expect(
      screen.getByText(/Categorias agrupam seus lançamentos/)
    ).toBeTruthy();
    await press("Criar categoria");
    expect(screen.getByLabelText("Nome da categoria")).toBeTruthy();
  } finally {
    await db.closeAsync();
  }
});

it("opens creation once when asked by another screen", async () => {
  const db = await createTestDatabase();
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    const onCreateHandled = jest.fn();
    const client = new QueryClient();
    const view = await render(
      <QueryClientProvider client={client}>
        <CategoriesScreen creating onCreateHandled={onCreateHandled} />
      </QueryClientProvider>
    );
    expect(await screen.findByLabelText("Nome da categoria")).toBeTruthy();
    expect(onCreateHandled).toHaveBeenCalled();
    await view.rerender(
      <QueryClientProvider client={client}>
        <CategoriesScreen creating={false} onCreateHandled={onCreateHandled} />
      </QueryClientProvider>
    );
    await press("Cancelar");
    expect(screen.queryByLabelText("Nome da categoria")).toBeNull();
  } finally {
    await db.closeAsync();
  }
});

it("confirms budget removal from the explicit button, invalidates queries, and preserves prior and unbudgeted future schedules", async () => {
  jest.setSystemTime(new Date(2026, 10, 15, 12));
  const db = await createTestDatabase();
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    const created = await categories.createCategory(db, {
      name: "Mercado",
      budget: 400,
      month: "2026-10",
    });
    await setCategoryBudget(db, created.id, "2026-12", 600);
    const futureOnly = await categories.createCategory(db, {
      name: "Viagem",
      budget: 900,
      month: "2026-12",
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    await render(
      <QueryClientProvider client={client}>
        <CategoriesScreen />
      </QueryClientProvider>
    );

    // Renomear categoria sem orçamento no mês atual preserva agenda futura.
    await press("Editar Viagem");
    expect(
      screen.queryByRole("button", { name: "Remover orçamento" })
    ).toBeNull();
    await fireEvent.changeText(
      screen.getByLabelText("Nome da categoria"),
      "Férias"
    );
    await press("Salvar");
    expect(await screen.findByText("Férias")).toBeTruthy();
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
    expect(await getCategoryBudgetForMonth(db, futureOnly.id, "2026-12")).toBe(
      900
    );

    // Remover orçamento pelo botão explícito com confirmação e tratamento de erro.
    await press("Editar Mercado");
    await press("Remover orçamento");
    expect(
      await screen.findByText(
        "Remover o orçamento de Mercado a partir de novembro de 2026? Os meses seguintes também ficarão sem orçamento. Meses anteriores não mudam."
      )
    ).toBeTruthy();

    await press("Cancelar");
    expect(screen.getByLabelText("Orçamento mensal")).toBeTruthy();
    expect(await getCategoryBudgetForMonth(db, created.id, "2026-12")).toBe(
      600
    );

    await press("Remover orçamento");
    const failOnce = jest
      .spyOn(categories, "removeCategoryBudget")
      .mockRejectedValueOnce(new Error("remove failed"));
    await press("Remover");
    expect(
      await screen.findByText(
        "Não foi possível concluir a operação. Tente novamente."
      )
    ).toBeTruthy();
    failOnce.mockRestore();

    invalidateSpy.mockClear();
    await press("Remover");
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Remover" })).toBeNull()
    );
    expectFinanceInvalidated(invalidateSpy);
    expect(await getCategoryBudgetForMonth(db, created.id, "2026-10")).toBe(
      400
    );
    expect(
      await getCategoryBudgetForMonth(db, created.id, "2026-11")
    ).toBeNull();
    expect(
      await getCategoryBudgetForMonth(db, created.id, "2026-12")
    ).toBeNull();
  } finally {
    jest.restoreAllMocks();
    await db.closeAsync();
  }
});

it("tells how many transactions keep the category and what happens to the budget before deleting", async () => {
  jest.setSystemTime(new Date(2026, 10, 15, 12));
  const db = await createTestDatabase();
  try {
    jest.mocked(useDatabase).mockReturnValue(db);
    const owner = await createOwner(db, { name: "Bia" });
    const many = await categories.createCategory(db, {
      name: "Mercado",
      budget: 400,
      month: "2026-10",
    });
    await categories.setCategoryBudget(db, many.id, "2026-12", 500);
    const one = await categories.createCategory(db, {
      name: "Lazer",
      budget: 200,
      month: "2027-01",
    });
    await categories.createCategory(db, { name: "Viagem" });
    const add = (name: string, categoryId: string, dueDate: string) =>
      createTransaction(db, {
        name,
        type: "EXPENSE",
        amount: 10,
        ownerId: owner.id,
        categoryId,
        dueDate,
      });
    await add("Feira", many.id, "2026-09-10");
    await add("Compras", many.id, "2026-11-10");
    await add("Cinema", one.id, "2026-10-10");

    await openScreen();

    await press("Excluir Mercado");
    expect(
      screen.getByText(/Ela deixa de ser oferecida para novos lançamentos\./)
    ).toBeTruthy();
    expect(
      screen.getByText("2 lançamentos mantêm a categoria no histórico.")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "2 orçamentos serão encerrados a partir de novembro de 2026. Os meses anteriores continuam nos relatórios."
      )
    ).toBeTruthy();
    expect(screen.queryByText(/ficarão sem categoria/)).toBeNull();
    await press("Cancelar");

    await press("Excluir Lazer");
    expect(
      screen.getByText("1 lançamento mantém a categoria no histórico.")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "1 orçamento será encerrado a partir de novembro de 2026. Os meses anteriores continuam nos relatórios."
      )
    ).toBeTruthy();
    await press("Cancelar");

    await press("Excluir Viagem");
    expect(
      screen.getByText("Nenhum lançamento usa esta categoria.")
    ).toBeTruthy();
    expect(screen.getByText("Nenhum orçamento será encerrado.")).toBeTruthy();
    await press("Confirmar exclusão");
    await waitFor(() => expect(screen.queryByText("Viagem")).toBeNull());

    await press("Excluir Mercado");
    await press("Confirmar exclusão");
    await waitFor(() => expect(screen.queryByText("Mercado")).toBeNull());
    const [feira] = await listTransactions(db, { month: "2026-09" });
    expect(feira).toMatchObject({ categoryName: "Mercado" });
  } finally {
    await db.closeAsync();
  }
});
