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
import { createOwner, listOwners } from "../../../database/repositories/owners";
import * as owners from "../../../database/repositories/owners";
import { createTransaction } from "../../../database/repositories/transactions";
import { useDatabase } from "../../../state/database";
import { ResponsiblesScreen } from "./ResponsiblesScreen";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/privacy", () => ({
  useMoney: () => () => "R$ ••••",
}));

function openScreen(client = new QueryClient()) {
  client.setDefaultOptions({ queries: { retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <ResponsiblesScreen />
    </QueryClientProvider>
  );
}

async function press(label: string) {
  await fireEvent.press(await screen.findByRole("button", { name: label }));
}

describe("ResponsiblesScreen", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeEach(async () => {
    jest.setSystemTime(new Date(2026, 10, 15, 12, 0, 0));
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await db.closeAsync();
  });

  it("retries list and statement queries and pages through installments", async () => {
    const [self] = await listOwners(db);
    await createTransaction(db, {
      name: "Contrato",
      ownerId: self.id,
      type: "INCOME",
      amount: 300,
      dueDate: "2099-01-12",
      installmentsCount: 2,
    });
    const getStatement = owners.getOwnerStatement;
    jest.spyOn(owners, "listOwners").mockRejectedValueOnce(new Error("read"));
    jest
      .spyOn(owners, "getOwnerStatement")
      .mockRejectedValueOnce(new Error("read"))
      .mockImplementation(async (database, filter) => {
        const result = await getStatement(database, { ...filter, pageSize: 1 });
        if (result.page === 2) result.items[0].status = "PAID";
        return result;
      });
    await openScreen();
    await press("Tentar novamente");
    await press("Abrir extrato de Você");
    await press("Tentar novamente");
    expect(
      await screen.findByText(
        "Nenhum lançamento para este responsável neste período."
      )
    ).toBeTruthy();
    await fireEvent.press(await screen.findByRole("radio", { name: "Tudo" }));
    expect(await screen.findByText("Página 1 de 2")).toBeTruthy();
    expect(screen.getByText(/ · A receber$/)).toBeTruthy();
    expect(screen.getByText(/Parcela .* de 2/)).toBeTruthy();
    expect(screen.getByText("Entrada · R$ ••••")).toBeTruthy();
    await press("Próxima");
    expect(await screen.findByText("Página 2 de 2")).toBeTruthy();
    expect(screen.getByText(/ · Recebido$/)).toBeTruthy();
    await press("Anterior");
    expect(await screen.findByText("Página 1 de 2")).toBeTruthy();
  });

  it("keeps a pending form open, prevents duplicate saves and allows retry", async () => {
    let fail!: (reason: Error) => void;
    const pending = new Promise<owners.Owner>((_, reject) => {
      fail = reject;
    });
    const save = jest.spyOn(owners, "createOwner").mockReturnValueOnce(pending);
    await openScreen();
    await press("Novo responsável");
    await fireEvent.changeText(
      screen.getByLabelText("Nome do responsável"),
      "Ana"
    );
    const button = screen.getByRole("button", { name: "Salvar" });
    await act(async () => {
      const first = fireEvent.press(button);
      const second = fireEvent.press(button);
      await Promise.all([first, second]);
    });
    expect(await screen.findByLabelText("Salvando")).toBeTruthy();
    await press("Abrir extrato de Você");
    await press("Cancelar");
    expect(screen.getByLabelText("Nome do responsável")).toHaveStyle({
      borderColor: "#7A8499",
    });
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error("write")));
    expect(
      await screen.findByText(
        "Não foi possível concluir a operação. Tente novamente."
      )
    ).toBeTruthy();
    await press("Salvar");
    expect(await screen.findByText("Ana")).toBeTruthy();
  });

  it("identifies self and persists create, rename and confirmed deletion across screen mounts", async () => {
    const first = await openScreen();
    expect(await screen.findAllByText("Você")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Editar Você" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Excluir Você" })).toBeNull();
    await press("Abrir extrato de Você");
    expect(
      await screen.findByText(
        "Nenhum lançamento para este responsável neste período."
      )
    ).toBeTruthy();
    await press("Fechar");
    await press("Novo responsável");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    await fireEvent.changeText(
      screen.getByLabelText("Nome do responsável"),
      " Ana "
    );
    await press("Salvar");
    await press("Editar Ana");
    await fireEvent.changeText(
      screen.getByLabelText("Nome do responsável"),
      "Beatriz"
    );
    await press("Salvar");
    expect(await screen.findByText("Beatriz")).toBeTruthy();
    await first.unmount();
    await openScreen();
    await press("Excluir Beatriz");
    await press("Cancelar");
    expect((await listOwners(db)).map((owner) => owner.name)).toContain(
      "Beatriz"
    );
    await press("Excluir Beatriz");
    await press("Confirmar exclusão");
    await waitFor(() => expect(screen.queryByText("Beatriz")).toBeNull());
    expect((await listOwners(db)).map((owner) => owner.name)).toEqual(["Você"]);
  });

  it("shows only the selected person's installments, masks amounts and explains deletion conflicts", async () => {
    const owner = await createOwner(db, { name: "Bia" });
    const [self] = await listOwners(db);
    for (const [name, ownerId] of [
      ["Livro", owner.id],
      ["Café", self.id],
    ]) {
      await createTransaction(db, {
        name,
        ownerId,
        type: "EXPENSE",
        amount: 90,
        dueDate: "2026-11-15",
        installmentsCount: 1,
      });
    }
    await openScreen();
    const statementButton = await screen.findByRole("button", {
      name: "Abrir extrato de Bia",
    });
    await fireEvent(statementButton, "responderGrant", {
      persist: () => {},
      nativeEvent: { touches: [], changedTouches: [] },
    });
    await fireEvent.press(statementButton);
    expect(await screen.findByText("Livro")).toBeTruthy();
    expect(screen.queryByText("Café")).toBeNull();
    expect(screen.getByText("Saída · R$ ••••")).toBeTruthy();
    await press("Fechar");
    let failDelete!: (reason: Error) => void;
    const pendingDelete = new Promise<void>((_, reject) => {
      failDelete = reject;
    });
    jest.spyOn(owners, "deleteOwner").mockReturnValueOnce(pendingDelete);
    await press("Excluir Bia");
    await press("Confirmar exclusão");
    await press("Fechar");
    await act(async () => failDelete(new Error("unexpected")));
    expect(
      await screen.findByText(
        "Não foi possível concluir a operação. Tente novamente."
      )
    ).toBeTruthy();
    jest.restoreAllMocks();
    await press("Confirmar exclusão");
    expect(
      await screen.findByText(
        "Não é possível excluir um responsável com lançamentos vinculados."
      )
    ).toBeTruthy();
    expect((await listOwners(db)).map((owner) => owner.id)).toContain(owner.id);
  });

  it("refreshes the home dashboard after changing responsibles", async () => {
    const client = new QueryClient();
    const invalidate = jest.spyOn(client, "invalidateQueries");
    await openScreen(client);
    await press("Novo responsável");
    await fireEvent.changeText(
      screen.getByLabelText("Nome do responsável"),
      "Maria"
    );
    await press("Salvar");
    await waitFor(() => expectFinanceInvalidated(invalidate));
  });
});
