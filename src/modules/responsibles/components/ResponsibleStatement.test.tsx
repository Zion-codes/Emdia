import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import * as owners from "../../../database/repositories/owners";
import { createOwner } from "../../../database/repositories/owners";
import { registerInstallmentPayment } from "../../../database/repositories/installments";
import { createTransaction } from "../../../database/repositories/transactions";
import { useDatabase } from "../../../state/database";
import { ResponsibleStatement } from "./ResponsibleStatement";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/privacy", () => ({
  useMoney: () =>
    jest.requireActual("../../../shared/utils/format").formatCurrency,
}));

const NOW = new Date(2026, 10, 15, 12, 0, 0);

async function openStatement(owner: owners.Owner) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ResponsibleStatement owner={owner} onClose={jest.fn()} />
    </QueryClientProvider>
  );
}

async function choose(name: string) {
  await fireEvent.press(await screen.findByRole("radio", { name }));
}

describe("ResponsibleStatement", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let bia: owners.Owner;

  beforeEach(async () => {
    jest.setSystemTime(NOW);
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    bia = await createOwner(db, { name: "Bia" });
    const base = { ownerId: bia.id, installmentsCount: 1 } as const;
    await createTransaction(db, {
      ...base,
      name: "Salário",
      type: "INCOME",
      amount: 1000,
      dueDate: "2026-11-05",
    });
    await createTransaction(db, {
      ...base,
      name: "Aluguel",
      type: "EXPENSE",
      amount: 400,
      dueDate: "2026-11-01",
    });
    await createTransaction(db, {
      ...base,
      name: "Mercado",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-11-20",
    });
    await createTransaction(db, {
      ...base,
      name: "Escola",
      type: "EXPENSE",
      amount: 70,
      dueDate: "2026-09-10",
    });
    await createTransaction(db, {
      ...base,
      name: "Antiga",
      type: "EXPENSE",
      amount: 50,
      dueDate: "2026-08-10",
    });
    await createTransaction(db, {
      ...base,
      name: "Projeto",
      type: "INCOME",
      amount: 300,
      dueDate: "2026-12-10",
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await db.closeAsync();
  });

  it("starts on the current month with entries and exits separated", async () => {
    await openStatement(bia);
    expect(await screen.findByText(/^Entradas · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^Recebido · R\$\s0,00$/)).toBeTruthy();
    expect(screen.getByText(/^A receber · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pago · R\$\s0,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pendente · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByText(/^Em atraso · R\$\s400,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saldo · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByText("Aluguel")).toBeTruthy();
    expect(screen.getByText("Salário")).toBeTruthy();
    expect(screen.queryByText("Escola")).toBeNull();
    expect(screen.queryByText("Projeto")).toBeNull();
    expect(screen.getByText(/ · Em atraso$/)).toBeTruthy();
    expect(screen.getByText(/ · A receber$/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Mês atual" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Todos" })).toBeChecked();
  });

  it("filters by type and hides the other side's totals", async () => {
    await openStatement(bia);
    await choose("Saídas");
    expect(await screen.findByText("Mercado")).toBeTruthy();
    expect(screen.queryByText("Salário")).toBeNull();
    expect(screen.queryByText(/^Entradas ·/)).toBeNull();
    expect(screen.queryByText(/^Saldo ·/)).toBeNull();
    expect(screen.getByText(/^Saídas · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Saídas" })).toBeChecked();

    await choose("Entradas");
    expect(await screen.findByText("Salário")).toBeTruthy();
    expect(screen.queryByText("Aluguel")).toBeNull();
    expect(screen.queryByText(/^Saídas ·/)).toBeNull();
    expect(screen.getByText(/^Entradas · R\$\s1\.000,00$/)).toBeTruthy();
  });

  it("filters by period: next month, last 3 months and everything", async () => {
    await openStatement(bia);
    const everything = await screen.findByRole("radio", { name: "Tudo" });
    await choose("Próximo mês");
    expect(await screen.findByText("Projeto")).toBeTruthy();
    // os filtros não remontam ao mudar a seleção: o foco do teclado é preservado
    expect(screen.getByRole("radio", { name: "Tudo" })).toBe(everything);
    expect(screen.queryByText("Salário")).toBeNull();
    expect(screen.getByText(/^Entradas · R\$\s300,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s0,00$/)).toBeTruthy();

    await choose("Últimos 3 meses");
    expect(await screen.findByText("Escola")).toBeTruthy();
    expect(screen.queryByText("Antiga")).toBeNull();
    expect(screen.queryByText("Projeto")).toBeNull();
    expect(screen.getByText(/^Saídas · R\$\s570,00$/)).toBeTruthy();
    expect(screen.getByText(/^Em atraso · R\$\s470,00$/)).toBeTruthy();

    await choose("Tudo");
    expect(await screen.findByText("Antiga")).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s620,00$/)).toBeTruthy();
    expect(screen.getByText(/^Entradas · R\$\s1\.300,00$/)).toBeTruthy();
  });

  it("goes back to the first page when a filter changes", async () => {
    const original = owners.getOwnerStatement;
    const spy = jest
      .spyOn(owners, "getOwnerStatement")
      .mockImplementation((database, filter) =>
        original(database, { ...filter, pageSize: 1 })
      );
    await openStatement(bia);
    await choose("Tudo");
    expect(await screen.findByText(/^Página 1 de 6$/)).toBeTruthy();
    await fireEvent.press(
      await screen.findByRole("button", { name: "Próxima" })
    );
    expect(await screen.findByText(/^Página 2 de 6$/)).toBeTruthy();
    await choose("Saídas");
    expect(await screen.findByText(/^Página 1 de 4$/)).toBeTruthy();
    expect(spy).toHaveBeenLastCalledWith(
      db,
      expect.objectContaining({ type: "EXPENSE", period: "all", page: 1 })
    );
  });

  it("labels paid exits as Pago and received entries as Recebido, apart from open ones", async () => {
    for (const [name, amount] of [
      ["Salário", 1000],
      ["Mercado", 100],
    ] as const) {
      const row = (await db.getFirstAsync<{ id: string }>(
        `SELECT i.id FROM installments i
         INNER JOIN transactions t ON t.id = i.transaction_id
         WHERE t.name = ?`,
        name
      ))!;
      await registerInstallmentPayment(db, {
        installmentId: row.id,
        amount,
        paidAt: "2026-11-10",
      });
    }
    await openStatement(bia);
    expect(await screen.findByText(/^Recebido · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^A receber · R\$\s0,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pago · R\$\s100,00$/)).toBeTruthy();
    expect(screen.getByText(/^Pendente · R\$\s400,00$/)).toBeTruthy();
    expect(screen.getByText(/ · Recebido$/)).toBeTruthy();
    expect(screen.getByText(/ · Pago$/)).toBeTruthy();
    const radio = screen.getByRole("radio", { name: "Tudo" });
    await fireEvent(radio, "responderGrant", {
      persist: () => {},
      nativeEvent: { touches: [], changedTouches: [] },
    });
    await fireEvent.press(radio);
    expect(await screen.findByText("Antiga")).toBeTruthy();
  });

  it("shows an empty message when the period has no entries", async () => {
    const empty = await createOwner(db, { name: "Caio" });
    await openStatement(empty);
    expect(
      await screen.findByText(
        "Nenhum lançamento para este responsável neste período."
      )
    ).toBeTruthy();
    expect(screen.getByText(/^Saldo · R\$\s0,00$/)).toBeTruthy();
  });
});
