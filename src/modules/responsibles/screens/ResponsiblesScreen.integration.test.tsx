import { fireEvent, screen } from "@testing-library/react-native";
import { createOwner, createTransaction } from "../../../database";
import {
  type FinancialTestDatabase,
  setupFinancialTestDatabase,
} from "../../../../tests/helpers/renderFinancialScreens";
import { ResponsiblesScreen } from "./ResponsiblesScreen";

describe("ResponsiblesScreen statement integration with real in-memory SQLite", () => {
  let env: FinancialTestDatabase;

  beforeEach(async () => {
    env = await setupFinancialTestDatabase();
    const owner = await createOwner(env.db, { name: "Bia" });
    const base = { ownerId: owner.id, installmentsCount: 1 } as const;
    const seed = [
      ["Salário", "INCOME", 1000, "2026-11-05"],
      ["Aluguel", "EXPENSE", 400, "2026-11-01"],
      ["Mercado", "EXPENSE", 100, "2026-11-20"],
      ["Escola", "EXPENSE", 70, "2026-09-10"],
      ["Antiga", "EXPENSE", 50, "2026-08-10"],
    ] as const;
    for (const [name, type, amount, dueDate] of seed) {
      await createTransaction(env.db, { ...base, name, type, amount, dueDate });
    }
  });

  afterEach(async () => {
    await env.cleanup();
  });

  const choose = async (name: string) =>
    fireEvent.press(await screen.findByRole("radio", { name }));

  it("shows separated entry and exit totals per period and type from the real database", async () => {
    await env.renderScreens(<ResponsiblesScreen />);
    await fireEvent.press(
      await screen.findByRole("button", { name: "Abrir extrato de Bia" })
    );

    expect(await screen.findByText(/^Entradas · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^A receber · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s500,00$/)).toBeTruthy();
    expect(screen.getByText(/^Em atraso · R\$\s400,00$/)).toBeTruthy();
    expect(screen.getByText(/^Saldo · R\$\s500,00$/)).toBeTruthy();
    expect(screen.queryByText("Escola")).toBeNull();

    await choose("Últimos 3 meses");
    expect(await screen.findByText("Escola")).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s570,00$/)).toBeTruthy();
    expect(screen.getByText(/^Em atraso · R\$\s470,00$/)).toBeTruthy();
    expect(screen.queryByText("Antiga")).toBeNull();

    await choose("Tudo");
    expect(await screen.findByText("Antiga")).toBeTruthy();
    expect(screen.getByText(/^Saídas · R\$\s620,00$/)).toBeTruthy();

    await choose("Entradas");
    expect(await screen.findByText(/^Entradas · R\$\s1\.000,00$/)).toBeTruthy();
    expect(screen.queryByText("Antiga")).toBeNull();
    expect(screen.queryByText(/^Saídas ·/)).toBeNull();
  });
});
