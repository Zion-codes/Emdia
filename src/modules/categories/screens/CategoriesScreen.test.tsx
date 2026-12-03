import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { listCategories } from "../../../database/repositories/categories";
import * as categories from "../../../database/repositories/categories";
import { DatabaseError } from "../../../database/errors";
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
