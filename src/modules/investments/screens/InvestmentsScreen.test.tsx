import { QueryClient } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  screen,
  userEvent,
  waitFor,
  within,
} from "@testing-library/react-native";
import { type SQLiteDatabase } from "expo-sqlite";
import { StyleSheet } from "react-native";
import {
  createContribution,
  createInvestment,
  listInvestments,
} from "../../../database";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createInvestmentsQueryClient,
  INVESTMENTS_NOW,
  renderInvestments,
} from "../../../../tests/helpers/renderInvestments";
import { queryKeys } from "../../../shared/query/queryKeys";
import { useDatabase } from "../../../state/database";
import { useColumns } from "../../../theme/breakpoints";
import { controlHeight, spacing } from "../../../theme/tokens";
import { InvestmentsScreen } from "./InvestmentsScreen";

const mockShowSuccess = jest.fn();
jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));
jest.mock("../../../theme/breakpoints", () => ({
  useIsWide: jest.fn().mockReturnValue(false),
  useColumns: jest.fn(),
}));

describe("InvestmentsScreen", () => {
  let db: SQLiteDatabase;
  let client: QueryClient;
  const onBack = jest.fn();
  const onOpenInvestment = jest.fn();

  beforeEach(async () => {
    jest.setSystemTime(INVESTMENTS_NOW);
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    jest.mocked(useColumns).mockReturnValue(1);
    client = createInvestmentsQueryClient();
    onBack.mockClear();
    onOpenInvestment.mockClear();
    mockShowSuccess.mockClear();
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    client.clear();
    await db.closeAsync();
  });

  async function open(options: { hidden?: boolean; withBack?: boolean } = {}) {
    return renderInvestments(
      <InvestmentsScreen
        onBack={options.withBack === false ? undefined : onBack}
        onOpenInvestment={onOpenInvestment}
      />,
      { client, hidden: options.hidden }
    );
  }

  async function seed() {
    const selic = await createInvestment(db, {
      name: "Tesouro Selic",
      type: "Renda fixa",
      institution: "Banco X",
      currentBalance: 1500,
    });
    await createContribution(db, {
      investmentId: selic.id,
      amount: 1000,
      contributedAt: "2026-11-04",
    });
    await createContribution(db, {
      investmentId: selic.id,
      amount: 200.5,
      contributedAt: "2026-11-05",
    });
    const acoes = await createInvestment(db, {
      name: "Ações",
      currentBalance: 99.99,
    });
    const bare = await createInvestment(db, {
      name: "Zebra",
      institution: "Corretora",
    });
    await createContribution(db, {
      investmentId: bare.id,
      amount: 10,
      contributedAt: "2026-11-01",
    });
    return { selic, acoes, bare };
  }

  it("shows the loading state while the list is being read", async () => {
    jest
      .spyOn(db, "getAllAsync")
      .mockImplementationOnce(() => new Promise(() => undefined));
    await open();
    expect(screen.getByText("Carregando investimentos…")).toBeTruthy();
    expect(screen.queryByTestId("investments-summary")).toBeNull();
    expect(
      screen.getByTestId("investments-loading").props.accessibilityState
    ).toEqual({ busy: true });
  });

  it("lets the title shrink, keeps the add button fixed and spaces the header", async () => {
    await open();
    await screen.findByTestId("investments-empty");
    const title = StyleSheet.flatten(
      screen.getByRole("header", { name: "Investimentos" }).props.style
    );
    const add = StyleSheet.flatten(
      screen.getByRole("button", { name: "Novo investimento" }).props.style
    );
    const header = StyleSheet.flatten(
      screen.getByRole("header", { name: "Investimentos" }).parent!.props.style
    );
    expect(title.flexShrink).toBe(1);
    expect(add.flexShrink).toBe(0);
    expect(header.gap).toBe(spacing.s12);
  });

  it("shows the title, the round add button and the back button on mobile", async () => {
    await open();
    await screen.findByTestId("investments-empty");
    expect(screen.getByRole("header", { name: "Investimentos" })).toBeTruthy();
    const add = screen.getByRole("button", { name: "Novo investimento" });
    const style = StyleSheet.flatten(add.props.style);
    expect(style).toMatchObject({
      width: controlHeight.touch,
      height: controlHeight.touch,
    });
    await fireEvent.press(screen.getByTestId("investments-back-button"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("omits the back button on wide layouts", async () => {
    await open({ withBack: false });
    await screen.findByTestId("investments-empty");
    expect(screen.queryByTestId("investments-back-button")).toBeNull();
  });

  it("explains the empty state without a summary and opens the form", async () => {
    await open();
    expect(
      await screen.findByText("Nenhum investimento cadastrado")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Cadastre seus investimentos para acompanhar quanto você já aportou e o saldo de cada um."
      )
    ).toBeTruthy();
    expect(screen.queryByTestId("investments-summary")).toBeNull();
    await fireEvent.press(screen.getByTestId("investments-empty-add-button"));
    expect(await screen.findByTestId("investment-form-modal")).toBeTruthy();
    expect(
      screen.getByRole("header", { name: "Novo investimento" })
    ).toBeTruthy();
  });

  it("creates an investment from the empty state and lists it with a neutral snackbar", async () => {
    await open();
    await fireEvent.press(await screen.findByTestId("investments-add-button"));
    await fireEvent.changeText(
      await screen.findByTestId("investment-name-input"),
      "Tesouro Selic 2029"
    );
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    expect(
      await screen.findByLabelText(/^Tesouro Selic 2029\. Saldo atual/)
    ).toBeTruthy();
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Investimento criado",
    });
    await waitFor(() =>
      expect(screen.queryByTestId("investment-form-modal-content")).toBeNull()
    );
    expect((await listInvestments(db)).length).toBe(1);
  });

  it("totals contributions and balances and lists each investment in repository order", async () => {
    const { selic, acoes, bare } = await seed();
    await open();
    expect(await screen.findByTestId("investments-total")).toHaveTextContent(
      /R\$\s1\.210,50/
    );
    expect(screen.getByTestId("investments-balance")).toHaveTextContent(
      /R\$\s1\.599,99/
    );
    expect(screen.getByText("Total investido")).toBeTruthy();
    expect(
      within(screen.getByTestId("investments-summary")).getByText("Saldo atual")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Total investido soma os aportes registrados. Saldo atual é o valor que você informa em cada investimento."
      )
    ).toBeTruthy();
    const summaryGroup = screen.getByLabelText(
      /^Total investido R\$.*1\.210,50\. Saldo atual R\$.*1\.599,99\.$/
    );
    expect(summaryGroup.props.accessible).toBe(true);
    const cards = within(screen.getByTestId("investments-list")).getAllByRole(
      "button"
    );
    expect(cards.map((card) => card.props.testID)).toEqual([
      `investment-card-${acoes.id}`,
      `investment-card-${selic.id}`,
      `investment-card-${bare.id}`,
    ]);
    const selicCard = screen.getByTestId(`investment-card-${selic.id}`);
    expect(within(selicCard).getByText("Tesouro Selic")).toBeTruthy();
    expect(within(selicCard).getByText("Renda fixa · Banco X")).toBeTruthy();
    expect(
      within(selicCard).getByText(/^Investido R\$\s1\.200,50 · 2 aportes$/)
    ).toBeTruthy();
    expect(selicCard.props.accessibilityLabel).toMatch(
      /^Tesouro Selic\. Saldo atual R\$.1\.500,00\. Investido R\$.1\.200,50 em 2 aportes\. Abrir detalhes\.$/
    );
    const acoesCard = screen.getByTestId(`investment-card-${acoes.id}`);
    expect(
      within(acoesCard).getAllByText("Nenhum aporte registrado")
    ).toHaveLength(1);
    expect(acoesCard.props.accessibilityLabel).toMatch(
      /^Ações\. Saldo atual R\$.99,99\. Nenhum aporte registrado\. Abrir detalhes\.$/
    );
    const bareCard = screen.getByTestId(`investment-card-${bare.id}`);
    expect(within(bareCard).getByText("Corretora")).toBeTruthy();
    expect(bareCard.props.accessibilityLabel).toMatch(/em 1 aporte\./);
    expect(within(bareCard).getByText(/· 1 aporte$/)).toBeTruthy();
    expect(StyleSheet.flatten(selicCard.props.style).minHeight).toBe(
      controlHeight.touch
    );
    expect(selicCard.props.accessibilityRole ?? selicCard.props.role).toBe(
      "button"
    );
    await userEvent.setup().press(selicCard);
    expect(onOpenInvestment).toHaveBeenCalledWith(selic.id);
  });

  it("omits the metadata line when there is neither type nor institution", async () => {
    const { acoes } = await seed();
    await open();
    const card = await screen.findByTestId(`investment-card-${acoes.id}`);
    expect(within(card).queryByText(/·/)).toBeNull();
  });

  it("hides and shows values with the eye button, using spoken privacy text", async () => {
    const { selic } = await seed();
    await open();
    await screen.findByTestId("investments-total");
    await fireEvent.press(
      screen.getByRole("button", { name: "Ocultar valores" })
    );
    expect(await screen.findByTestId("investments-total")).toHaveTextContent(
      "R$ ••••"
    );
    expect(screen.getByTestId("investments-balance")).toHaveTextContent(
      "R$ ••••"
    );
    expect(
      screen.getByLabelText(
        "Total investido valor oculto. Saldo atual valor oculto."
      )
    ).toBeTruthy();
    expect(
      screen.getByTestId(`investment-card-${selic.id}`).props.accessibilityLabel
    ).toBe(
      "Tesouro Selic. Saldo atual valor oculto. Investido valor oculto em 2 aportes. Abrir detalhes."
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Mostrar valores" })
    );
    expect(await screen.findByTestId("investments-total")).toHaveTextContent(
      /1\.210,50/
    );
  });

  it.each([
    [1_000, 32],
    [1_000_000, 28],
    [999_999_999, 24],
  ])("sizes a total of %d at %d", async (amount, fontSize) => {
    const holder = await createInvestment(db, { name: "Grande" });
    await createContribution(db, {
      investmentId: holder.id,
      amount,
      contributedAt: "2026-11-01",
    });
    await open();
    const total = await screen.findByTestId("investments-total");
    const style = StyleSheet.flatten(total.props.style);
    expect(style.fontSize).toBe(fontSize);
    expect(style.fontVariant).toEqual(["tabular-nums"]);
  });

  it("limits the list to two columns on wide screens", async () => {
    await seed();
    jest.mocked(useColumns).mockReturnValue(3);
    await open({ withBack: false });
    const card = (await screen.findAllByLabelText(/Abrir detalhes/))[0];
    const style = StyleSheet.flatten(card.props.style);
    expect(style.flexBasis).toBe("48%");
    expect(style.flexGrow).toBe(0);
  });

  it("uses a single column on narrow screens", async () => {
    await seed();
    await open();
    const card = (await screen.findAllByLabelText(/Abrir detalhes/))[0];
    expect(StyleSheet.flatten(card.props.style).flexBasis).toBe("100%");
  });

  it("shows an error with retry that recovers", async () => {
    jest.spyOn(db, "getAllAsync").mockRejectedValueOnce(new Error("boom"));
    await open();
    expect(
      await screen.findByText("Não foi possível carregar seus investimentos.")
    ).toBeTruthy();
    expect(screen.queryByTestId("investments-summary")).toBeNull();
    expect(
      screen.getByText("Não foi possível carregar seus investimentos.").props
        .accessibilityRole
    ).toBe("alert");
    await fireEvent.press(screen.getByText("Tentar novamente"));
    expect(await screen.findByTestId("investments-empty")).toBeTruthy();
  });

  it("keeps the cached list when a refetch fails", async () => {
    await seed();
    await open();
    expect(await screen.findByTestId("investments-list")).toBeTruthy();
    jest.spyOn(db, "getAllAsync").mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.investments.all() });
    });
    expect(screen.queryByTestId("investments-error")).toBeNull();
    expect(screen.getByTestId("investments-list")).toBeTruthy();
  });

  it("fits the total to a single line", async () => {
    await seed();
    await open();
    const total = await screen.findByTestId("investments-total");
    expect(total.props.numberOfLines).toBe(1);
    expect(total.props.adjustsFontSizeToFit).toBe(true);
  });
});
