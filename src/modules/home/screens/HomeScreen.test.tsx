import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { type SQLiteDatabase } from "expo-sqlite";
import { Dimensions, StyleSheet } from "react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createInvoice,
  createOwner,
  createCategory,
  createTransaction,
  getSelfOwner,
  setGoalForMonth,
  settleInstallment,
} from "../../../database";
import { useDatabase } from "../../../state/database";
import { PrivacyProvider } from "../../../state/privacy";
import { useIsWide } from "../../../theme/breakpoints";
import { controlHeight } from "../../../theme/tokens";
import { homeMonthLabel } from "../components/HomeFilters";
import { HomeScreen } from "./HomeScreen";

const mockNavigate = jest.fn();
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ navigate: mockNavigate }),
}));
let mockProfileName = "Ana Paula";
jest.mock("../../../state/profile", () => ({
  useProfile: () => ({ profile: { name: mockProfileName } }),
}));
jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../theme/breakpoints", () => ({ useIsWide: jest.fn() }));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: jest.fn(), clear: jest.fn() }),
}));

describe("HomeScreen", () => {
  let db: SQLiteDatabase;
  let ownerId: string;
  let client: QueryClient;
  const baseDimensions = Dimensions.get.bind(Dimensions);
  function mockFontScale(fontScale: number) {
    return jest.spyOn(Dimensions, "get").mockImplementation((dimension) => ({
      ...baseDimensions(dimension),
      fontScale,
    }));
  }

  beforeEach(async () => {
    mockFontScale(1);
    jest.setSystemTime(new Date(2026, 10, 15, 12));
    db = await createTestDatabase();
    ownerId = (await getSelfOwner(db))!.id;
    jest.mocked(useDatabase).mockReturnValue(db);
    jest.mocked(useIsWide).mockReturnValue(false);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mockNavigate.mockClear();
    mockProfileName = "Ana Paula";
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    client.clear();
    await db.closeAsync();
  });
  async function open() {
    return render(
      <QueryClientProvider client={client}>
        <PrivacyProvider>
          <HomeScreen />
        </PrivacyProvider>
      </QueryClientProvider>
    );
  }
  it("distinguishes months from past years in the selector", () => {
    expect(homeMonthLabel("2025-11")).toBe("novembro de 2025");
  });
  it("loads, retries a failed database read and opens manual entry", async () => {
    await createTransaction(db, {
      ownerId,
      name: "Salário",
      amount: 100,
      type: "INCOME",
      dueDate: "2026-11-01",
    });
    jest
      .spyOn(db, "getFirstAsync")
      .mockRejectedValueOnce(new Error("read failed"));
    await open();
    expect(await screen.findByTestId("home-error")).toBeTruthy();
    expect(screen.getByTestId("home-status")).toHaveTextContent(
      "Não foi possível carregar suas contas"
    );
    await fireEvent.press(screen.getByTestId("home-retry-button"));
    expect(await screen.findByTestId("home-summary")).toBeTruthy();
    expect(screen.getByTestId("home-greeting")).toHaveTextContent("Olá, Ana");
    expect(screen.getByTestId("home-status")).toHaveTextContent(
      "Nenhuma conta atrasada, você está em dia"
    );
    expect(
      screen.queryByRole("button", { name: "Novo lançamento" })
    ).toBeNull();
    const user = userEvent.setup();
    await user.press(screen.getByTestId("home-shortcut-transactions"));
    expect(mockNavigate).toHaveBeenCalledWith("Transactions", {
      create: false,
      dashboard: undefined,
    });
    await fireEvent.press(screen.getByTestId("home-shortcut-invoices"));
    expect(mockNavigate).toHaveBeenCalledWith("Invoices");
    await fireEvent.press(screen.getByTestId("home-shortcut-recurrences"));
    expect(mockNavigate).toHaveBeenCalledWith("Recurrences");
    await fireEvent.press(screen.getByTestId("home-shortcut-investments"));
    expect(mockNavigate).toHaveBeenCalledWith("Investments");
    expect(
      screen.getAllByTestId(/^home-shortcut-/).map((node) => node.props.testID)
    ).toEqual([
      "home-shortcut-transactions",
      "home-shortcut-invoices",
      "home-shortcut-recurrences",
      "home-shortcut-investments",
    ]);
    const label = screen.getByText("Investimentos");
    expect(label.props.numberOfLines).toBe(1);
    expect(label.props.adjustsFontSizeToFit).toBeUndefined();
    const shortcut = StyleSheet.flatten(
      screen.getByTestId("home-shortcut-investments").props.style
    );
    expect(shortcut).toMatchObject({
      flexDirection: "row",
      justifyContent: "flex-start",
      minHeight: controlHeight.touch,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId("home-shortcuts").props.style)
    ).toMatchObject({ flexDirection: "row", flexWrap: "wrap" });
    await fireEvent.press(
      screen.getByRole("button", { name: "Cadastrar conta" })
    );
    expect(mockNavigate).toHaveBeenCalledWith("Transactions", { create: true });
  });
  it("keeps the 2x2 shortcut grid with normal font scale", async () => {
    await open();
    const shortcut = StyleSheet.flatten(
      screen.getByTestId("home-shortcut-investments").props.style
    );
    expect(shortcut.flexBasis).toBe("45%");
    expect(screen.getByText("Investimentos").props.numberOfLines).toBe(1);
  });
  it("stacks shortcuts in one column with two label lines at large font scale", async () => {
    mockFontScale(1.5);
    await open();
    const shortcut = StyleSheet.flatten(
      screen.getByTestId("home-shortcut-investments").props.style
    );
    expect(shortcut.flexBasis).toBe("100%");
    expect(screen.getByText("Investimentos").props.numberOfLines).toBe(2);
  });
  it("switches between recorded months, comparing actual monthly spending with the ceiling in both layouts", async () => {
    jest.mocked(useIsWide).mockReturnValue(true);
    for (const [date, amount] of [
      ["2026-10-09", 300],
      ["2026-11-01", 750],
    ] as const) {
      await createTransaction(db, {
        ownerId,
        name: "Despesa",
        amount,
        type: "EXPENSE",
        dueDate: date,
      });
    }
    await setGoalForMonth(db, "2026-10", 1000);
    await setGoalForMonth(db, "2026-11", 500);
    await open();
    expect(await screen.findByTestId("home-goal-progress")).toHaveTextContent(
      /250,00 acima da meta/
    );
    expect(screen.getByTestId("home-status")).toHaveTextContent(
      "Você tem 2 contas atrasadas"
    );
    expect(
      screen.getByRole("header", { name: "Atrasado de meses anteriores" })
    ).toBeTruthy();
    expect(
      screen.getByTestId("home-previous-overdue-amount")
    ).toHaveTextContent(/300,00/);
    expect(
      screen.queryByRole("button", { name: "Novo lançamento" })
    ).toBeNull();
    expect(screen.queryByTestId("home-shortcuts")).toBeNull();
    await fireEvent.press(
      screen.getByRole("button", { name: "Contas de novembro, trocar mês" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Outubro" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-goal-progress")).toHaveTextContent(
        /300,00 de.*1.000,00.*restam.*700,00/
      )
    );
    expect(screen.getByTestId("home-status")).toHaveTextContent(
      "1 conta atrasada em outubro"
    );
    expect(screen.queryByTestId("home-previous-overdue-alert")).toBeNull();
    await fireEvent.press(
      screen.getByRole("button", { name: "Contas de outubro, trocar mês" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Novembro" }));
    expect(await screen.findByText(/250,00 acima da meta/)).toBeTruthy();
  });

  it("shows month-scoped headlines without global success on non-current months and scopes previous overdue by filters", async () => {
    const maria = await createOwner(db, { name: "Maria" });
    const paidSep = await createTransaction(db, {
      ownerId,
      name: "Quitada Setembro",
      amount: 100,
      type: "EXPENSE",
      dueDate: "2026-09-10",
    });
    await settleInstallment(db, paidSep.installments[0].id, {
      confirmed: true,
      paidAt: "2026-09-10",
    });
    await createTransaction(db, {
      ownerId,
      name: "Atrasada Outubro 1",
      amount: 80,
      type: "EXPENSE",
      dueDate: "2026-10-05",
    });
    await createTransaction(db, {
      ownerId: maria.id,
      name: "Atrasada Outubro Maria",
      amount: 120,
      type: "EXPENSE",
      dueDate: "2026-10-08",
    });

    await open();
    await screen.findByTestId("home-summary");
    expect(screen.getByTestId("home-status")).toHaveTextContent(
      "Você tem 2 contas atrasadas"
    );
    expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(
      "Nenhum lançamento em novembro"
    );
    expect(
      screen.getByTestId("home-previous-overdue-amount")
    ).toHaveTextContent(/200,00/);

    // Filtrar por Você -> 1 conta atrasada (80,00)
    await fireEvent.press(
      screen.getByRole("button", { name: "Responsável: Todos" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Você" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Você tem 1 conta atrasada"
      )
    );
    expect(
      screen.getByTestId("home-previous-overdue-amount")
    ).toHaveTextContent(/80,00/);

    // Voltar para Todos antes de trocar de mês
    await fireEvent.press(
      screen.getByRole("button", { name: "Responsável: Você" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Todos" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Você tem 2 contas atrasadas"
      )
    );

    // Mês passado com múltiplas atrasadas -> delimitado ao mês
    await fireEvent.press(
      screen.getByRole("button", { name: "Contas de novembro, trocar mês" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Outubro" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "2 contas atrasadas em outubro"
      )
    );
    expect(screen.queryByTestId("home-previous-overdue-alert")).toBeNull();

    // Mês passado quitado -> "Nenhuma conta atrasada em setembro", sem "você está em dia"
    await fireEvent.press(
      screen.getByRole("button", { name: "Contas de outubro, trocar mês" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Setembro" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Nenhuma conta atrasada em setembro"
      )
    );
    expect(screen.queryByText(/você está em dia/)).toBeNull();
    expect(screen.queryByTestId("home-previous-overdue-alert")).toBeNull();

    // Mês futuro vazio (Dezembro, acessível a partir de Novembro) -> "Nenhum lançamento neste mês" e sem alerta anterior
    await fireEvent.press(
      screen.getByRole("button", { name: "Contas de setembro, trocar mês" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Novembro" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Você tem 2 contas atrasadas"
      )
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Contas de novembro, trocar mês" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Dezembro" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Nenhum lançamento neste mês"
      )
    );
    expect(screen.queryByTestId("home-previous-overdue-alert")).toBeNull();
  });
  it("filters by category and carries the selected month, owner and bill to Transactions", async () => {
    const category = await createCategory(db, { name: "Mercado", budget: 300 });
    await createTransaction(db, {
      ownerId,
      name: "Compra",
      amount: 85,
      type: "EXPENSE",
      dueDate: "2026-11-01",
      categoryId: category.id,
    });
    await createTransaction(db, {
      ownerId,
      name: "Avulsa",
      amount: 40,
      type: "EXPENSE",
      dueDate: "2026-11-02",
    });
    await open();
    expect(await screen.findByTestId("home-summary")).toBeTruthy();
    expect(screen.getByTestId("home-status")).toHaveTextContent(
      "Você tem 2 contas atrasadas"
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Categoria: Todas" })
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Fechar seleção" })
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Categoria: Todas" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Mercado" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
        /85,00/
      )
    );
    expect(screen.queryByTestId("home-goal-card")).toBeNull();
    await fireEvent.press(screen.getByText("Compra"));
    expect(mockNavigate).toHaveBeenLastCalledWith("Transactions", {
      dashboard: expect.objectContaining({
        month: "2026-11",
        ownerId: undefined,
        categoryId: category.id,
        installmentId: expect.any(String),
      }),
    });
    await fireEvent.press(screen.getByText("Ver todas em Transações"));
    expect(mockNavigate).toHaveBeenLastCalledWith("Transactions", {
      dashboard: expect.objectContaining({
        month: "2026-11",
        ownerId: undefined,
        categoryId: category.id,
        installmentId: undefined,
      }),
    });
    await fireEvent.press(
      screen.getByRole("button", { name: "Categoria: Mercado" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Todas" }));
    expect(await screen.findByTestId("home-goal-empty")).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Categoria: Todas" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Sem categoria" }));
    await waitFor(() =>
      expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
        /40,00/
      )
    );
    expect(
      screen.getByRole("button", { name: "Categoria: Sem categoria" })
    ).toBeTruthy();
  });

  describe("aviso da meta mensal com filtros", () => {
    const CATEGORY_NOTICE =
      "Meta de gastos oculta enquanto o filtro de categoria está ativo. Selecione Todas para acompanhar a meta mensal.";
    const OWNER_NOTICE =
      "Meta de gastos oculta enquanto o filtro de responsável está ativo. Selecione Todos para acompanhar a meta mensal.";
    const BOTH_NOTICE =
      "Meta de gastos oculta enquanto há filtros ativos. Selecione Todas as categorias e Todos os responsáveis para acompanhar a meta mensal.";

    it("hides the goal card on category filter from selector and chart (including uncategorized) and restores total and percent on Todas", async () => {
      const market = await createCategory(db, { name: "Mercado" });
      const transport = await createCategory(db, { name: "Transporte" });
      await createTransaction(db, {
        ownerId,
        name: "Feira",
        amount: 150,
        type: "EXPENSE",
        dueDate: "2026-11-05",
        categoryId: market.id,
      });
      await createTransaction(db, {
        ownerId,
        name: "Ônibus",
        amount: 100,
        type: "EXPENSE",
        dueDate: "2026-11-06",
        categoryId: transport.id,
      });
      await createTransaction(db, {
        ownerId,
        name: "Avulsa",
        amount: 50,
        type: "EXPENSE",
        dueDate: "2026-11-07",
      });
      await setGoalForMonth(db, "2026-11", 500);

      await open();
      expect(await screen.findByTestId("home-goal-card")).toBeTruthy();
      expect(screen.getByTestId("home-goal-progress")).toHaveTextContent(
        /300,00 de.*500,00/
      );
      expect(screen.getByText("60%")).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Editar meta de gastos" })
      ).toBeTruthy();
      expect(screen.queryByTestId("home-goal-filter-notice")).toBeNull();

      // Filtra pelo seletor (Mercado)
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Todas" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Mercado" }));
      const selectorNotice = await screen.findByTestId(
        "home-goal-filter-notice"
      );
      expect(selectorNotice).toHaveTextContent(CATEGORY_NOTICE);
      expect(selectorNotice.props.accessible).toBe(true);
      expect(selectorNotice.props.accessibilityRole).toBe("text");
      expect(screen.queryByTestId("home-goal-card")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Editar meta de gastos" })
      ).toBeNull();

      // Volta para Todas e confirma retorno com total e percentual do mês
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Mercado" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Todas" }));
      expect(await screen.findByTestId("home-goal-card")).toBeTruthy();
      expect(screen.queryByTestId("home-goal-filter-notice")).toBeNull();
      expect(screen.getByTestId("home-goal-progress")).toHaveTextContent(
        /300,00 de.*500,00/
      );
      expect(screen.getByText("60%")).toBeTruthy();

      // Filtra pelo seletor ("Sem categoria")
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Todas" })
      );
      await fireEvent.press(
        screen.getByRole("radio", { name: "Sem categoria" })
      );
      await waitFor(() =>
        expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
          /50,00/
        )
      );
      expect(screen.getByTestId("home-goal-filter-notice")).toHaveTextContent(
        CATEGORY_NOTICE
      );
      expect(screen.queryByTestId("home-goal-card")).toBeNull();

      // Volta para Todas novamente
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Sem categoria" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Todas" }));
      expect(await screen.findByTestId("home-goal-card")).toBeTruthy();
      expect(screen.queryByTestId("home-goal-filter-notice")).toBeNull();
      expect(screen.getByTestId("home-goal-progress")).toHaveTextContent(
        /300,00 de.*500,00/
      );
      expect(screen.getByText("60%")).toBeTruthy();

      // Filtra pelo gráfico (Transporte)
      await fireEvent.press(screen.getByRole("button", { name: /Transporte/ }));
      expect(
        await screen.findByTestId("home-goal-filter-notice")
      ).toHaveTextContent(CATEGORY_NOTICE);
      expect(screen.queryByTestId("home-goal-card")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Editar meta de gastos" })
      ).toBeNull();

      // Volta para Todas novamente
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Transporte" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Todas" }));
      expect(await screen.findByTestId("home-goal-card")).toBeTruthy();
      expect(screen.getByText("60%")).toBeTruthy();
    });

    it("shows distinct notices for category, owner, and both filters in desktop layout", async () => {
      jest.mocked(useIsWide).mockReturnValue(true);
      const maria = await createOwner(db, { name: "Maria" });
      const market = await createCategory(db, { name: "Mercado" });
      await createTransaction(db, {
        ownerId,
        name: "Minha compra",
        amount: 100,
        type: "EXPENSE",
        dueDate: "2026-11-05",
        categoryId: market.id,
      });
      await createTransaction(db, {
        ownerId: maria.id,
        name: "Compra Maria",
        amount: 200,
        type: "EXPENSE",
        dueDate: "2026-11-06",
      });
      await setGoalForMonth(db, "2026-11", 500);

      await open();
      expect(await screen.findByTestId("home-goal-card")).toBeTruthy();

      // Só responsável
      await fireEvent.press(
        screen.getByRole("button", { name: "Responsável: Todos" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Maria" }));
      expect(
        await screen.findByTestId("home-goal-filter-notice")
      ).toHaveTextContent(OWNER_NOTICE);
      expect(screen.queryByTestId("home-goal-card")).toBeNull();

      // Responsável + Categoria
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Todas" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Mercado" }));
      expect(
        await screen.findByTestId("home-goal-filter-notice")
      ).toHaveTextContent(BOTH_NOTICE);
      expect(screen.queryByTestId("home-goal-card")).toBeNull();

      // Remove responsável, mantém só categoria
      await fireEvent.press(
        screen.getByRole("button", { name: "Responsável: Maria" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Todos" }));
      expect(
        await screen.findByTestId("home-goal-filter-notice")
      ).toHaveTextContent(CATEGORY_NOTICE);

      // Remove categoria -> meta volta
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Mercado" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Todas" }));
      expect(await screen.findByTestId("home-goal-card")).toBeTruthy();
      expect(screen.queryByTestId("home-goal-filter-notice")).toBeNull();
    });

    it("shows the notice even without a goal set and for an empty filtered category", async () => {
      const market = await createCategory(db, { name: "Mercado" });
      await createCategory(db, { name: "Lazer" });
      await createTransaction(db, {
        ownerId,
        name: "Feira",
        amount: 80,
        type: "EXPENSE",
        dueDate: "2026-11-05",
        categoryId: market.id,
      });

      await open();
      expect(await screen.findByTestId("home-goal-empty")).toBeTruthy();

      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Todas" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Lazer" }));
      await waitFor(() =>
        expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
          /0,00/
        )
      );
      expect(screen.getByTestId("home-goal-filter-notice")).toHaveTextContent(
        CATEGORY_NOTICE
      );
      expect(screen.queryByTestId("home-goal-card")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Definir meta de gastos" })
      ).toBeNull();

      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Lazer" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Todas" }));
      expect(await screen.findByTestId("home-goal-empty")).toBeTruthy();
    });

    it("keeps the notice when changing months with an active filter and stays readable with privacy mode enabled", async () => {
      const market = await createCategory(db, { name: "Mercado" });
      await createTransaction(db, {
        ownerId,
        name: "Feira Outubro",
        amount: 120,
        type: "EXPENSE",
        dueDate: "2026-10-10",
        categoryId: market.id,
      });
      await createTransaction(db, {
        ownerId,
        name: "Feira Novembro",
        amount: 80,
        type: "EXPENSE",
        dueDate: "2026-11-10",
        categoryId: market.id,
      });
      await setGoalForMonth(db, "2026-10", 400);
      await setGoalForMonth(db, "2026-11", 200);

      await open();
      expect(await screen.findByTestId("home-goal-card")).toBeTruthy();

      // Ativa privacidade
      await fireEvent.press(
        screen.getByRole("button", { name: "Ocultar valores" })
      );
      expect(screen.getByTestId("home-goal-progress")).toHaveTextContent(
        /••••/
      );
      expect(screen.queryByText(/%/)).toBeNull();

      // Filtra por categoria com privacidade ativa
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Todas" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Mercado" }));
      expect(
        await screen.findByTestId("home-goal-filter-notice")
      ).toHaveTextContent(CATEGORY_NOTICE);
      expect(screen.queryByTestId("home-goal-card")).toBeNull();

      // Troca de mês mantendo o filtro
      await fireEvent.press(
        screen.getByRole("button", { name: "Contas de novembro, trocar mês" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Outubro" }));
      expect(
        await screen.findByTestId("home-goal-filter-notice")
      ).toHaveTextContent(CATEGORY_NOTICE);
      expect(screen.queryByTestId("home-goal-card")).toBeNull();

      // Desativa privacidade e limpa filtro no mês de outubro -> mostra meta de outubro
      await fireEvent.press(
        screen.getByRole("button", { name: "Mostrar valores" })
      );
      await fireEvent.press(
        screen.getByRole("button", { name: "Categoria: Mercado" })
      );
      await fireEvent.press(screen.getByRole("radio", { name: "Todas" }));
      expect(await screen.findByTestId("home-goal-progress")).toHaveTextContent(
        /120,00 de.*400,00/
      );
      expect(screen.getByText("30%")).toBeTruthy();
    });
  });
  it("lets the user switch the responsible filter and explains it in the labels", async () => {
    const maria = await createOwner(db, { name: "Maria" });
    await createTransaction(db, {
      ownerId,
      name: "Minha",
      amount: 40,
      type: "EXPENSE",
      dueDate: "2026-11-02",
    });
    await createTransaction(db, {
      ownerId: maria.id,
      name: "Da Maria",
      amount: 300,
      type: "EXPENSE",
      dueDate: "2026-11-03",
    });
    jest.mocked(useIsWide).mockReturnValue(true);
    await open();
    expect(await screen.findByText("Responsável: Todos")).toBeTruthy();
    expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
      /340,00/
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Responsável: Todos" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Você" }));
    expect(await screen.findByText("Responsável: Você")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
        /40,00/
      )
    );
    await fireEvent.press(screen.getByText("Minha"));
    expect(mockNavigate).toHaveBeenLastCalledWith("Transactions", {
      dashboard: expect.objectContaining({ ownerId }),
    });
    await fireEvent.press(
      screen.getByRole("button", { name: "Responsável: Você" })
    );
    await fireEvent.press(screen.getByRole("radio", { name: "Maria" }));
    expect(await screen.findByText("Responsável: Maria")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId("home-expense-total")).toHaveTextContent(
        /300,00/
      )
    );
  });
  describe("primeiro uso", () => {
    const stepLabel = (id: string) =>
      screen.getByTestId(`home-first-use-${id}`).props.accessibilityLabel;

    it("shows the checklist instead of success messages when there are no transactions", async () => {
      await open();
      expect(await screen.findByTestId("home-first-use")).toBeTruthy();
      expect(screen.getByText("Comece por aqui")).toBeTruthy();
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Vamos organizar suas contas"
      );
      expect(screen.queryByText(/você está em dia/)).toBeNull();
      expect(screen.queryByText("Tudo pago")).toBeNull();
      expect(screen.queryByTestId("home-previous-overdue-alert")).toBeNull();
      expect(screen.queryByTestId("home-to-pay-amount")).toBeNull();
      expect(screen.queryByTestId("home-cash-flow")).toBeNull();
      expect(stepLabel("name")).toBe("Defina seu nome, concluído");
      expect(stepLabel("category")).toBe("Crie sua primeira categoria");
      expect(stepLabel("transaction")).toBe("Registre seu primeiro lançamento");
      expect(stepLabel("card")).toBe("Adicione um cartão, opcional");
      expect(screen.getByText("Opcional")).toBeTruthy();
    });

    it("sends each step to the existing flow", async () => {
      await open();
      await screen.findByTestId("home-first-use");
      await fireEvent(
        screen.getByTestId("home-first-use-name"),
        "responderGrant",
        { persist: () => {}, nativeEvent: { touches: [], changedTouches: [] } }
      );
      await fireEvent.press(screen.getByTestId("home-first-use-name"));
      expect(mockNavigate).toHaveBeenLastCalledWith("Settings");
      await fireEvent.press(screen.getByTestId("home-first-use-category"));
      expect(mockNavigate).toHaveBeenLastCalledWith("Categories", {
        create: true,
      });
      await fireEvent.press(screen.getByTestId("home-first-use-transaction"));
      expect(mockNavigate).toHaveBeenLastCalledWith("Transactions", {
        create: true,
      });
      await fireEvent.press(screen.getByTestId("home-first-use-card"));
      expect(mockNavigate).toHaveBeenLastCalledWith("Invoices", {
        create: true,
      });
    });

    it("marks steps as the data appears and hides the card after the first transaction", async () => {
      mockProfileName = "Você";
      await createCategory(db, { name: "Mercado" });
      await createInvoice(db, { name: "Nubank", dueDay: 10 });
      await open();
      await screen.findByTestId("home-first-use");
      expect(stepLabel("name")).toBe("Defina seu nome");
      expect(stepLabel("category")).toBe(
        "Crie sua primeira categoria, concluído"
      );
      expect(stepLabel("transaction")).toBe("Registre seu primeiro lançamento");
      expect(stepLabel("card")).toBe("Adicione um cartão, opcional, concluído");
      await createTransaction(db, {
        ownerId,
        name: "Aluguel",
        amount: 50,
        type: "EXPENSE",
        dueDate: "2025-01-05",
      });
      await act(async () => {
        await client.invalidateQueries();
      });
      await waitFor(() =>
        expect(screen.queryByTestId("home-first-use")).toBeNull()
      );
      expect(screen.getByTestId("home-cash-flow")).toBeTruthy();
    });

    it("keeps the checklist hidden for a transaction in a month other than the current one", async () => {
      await createTransaction(db, {
        ownerId,
        name: "Antiga",
        amount: 10,
        type: "INCOME",
        dueDate: "2024-02-01",
      });
      await open();
      expect(await screen.findByTestId("home-cash-flow")).toBeTruthy();
      expect(screen.queryByTestId("home-first-use")).toBeNull();
      expect(screen.getByTestId("home-status")).toHaveTextContent(
        "Nenhum lançamento neste mês"
      );
      expect(screen.queryByText("Tudo pago")).toBeNull();
    });
  });

  describe("saudação", () => {
    it("omits the name when it is the default Você", async () => {
      mockProfileName = "Você";
      await open();
      await screen.findByTestId("home-summary");
      expect(screen.getByTestId("home-greeting")).toHaveTextContent(/^Olá$/);
    });

    it("greets a custom name by its first word", async () => {
      await open();
      await screen.findByTestId("home-summary");
      expect(screen.getByTestId("home-greeting")).toHaveTextContent("Olá, Ana");
    });
  });
});
