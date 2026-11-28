import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { createOwner, listOwners } from "../../../database/repositories/owners";
import { createTransaction } from "../../../database/repositories/transactions";
import { useDatabase } from "../../../state/database";
import { ResponsiblesScreen } from "./ResponsiblesScreen";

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
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("identifies self and persists create, rename and confirmed deletion across screen mounts", async () => {
    const first = await openScreen();
    expect(await screen.findByText("Você")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Editar EU" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Excluir EU" })).toBeNull();
    await press("Abrir extrato de EU");
    expect(
      await screen.findByText("Nenhum lançamento para este responsável.")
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
    expect((await listOwners(db)).map((owner) => owner.name)).toEqual(["EU"]);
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
    await press("Abrir extrato de Bia");
    expect(await screen.findByText("Livro")).toBeTruthy();
    expect(screen.queryByText("Café")).toBeNull();
    expect(screen.getByText("Despesa · R$ ••••")).toBeTruthy();
    await press("Fechar");
    await press("Excluir Bia");
    await press("Confirmar exclusão");
    expect(
      await screen.findByText(
        "Não é possível excluir um responsável com lançamentos vinculados."
      )
    ).toBeTruthy();
    expect((await listOwners(db)).map((owner) => owner.id)).toContain(owner.id);
  });
});
