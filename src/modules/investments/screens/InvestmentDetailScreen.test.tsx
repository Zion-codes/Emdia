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
  getInvestmentById,
  type Investment,
  listContributions,
} from "../../../database";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createInvestmentsQueryClient,
  INVESTMENTS_NOW,
  renderInvestments,
} from "../../../../tests/helpers/renderInvestments";
import { queryKeys } from "../../../shared/query/queryKeys";
import { useDatabase } from "../../../state/database";
import { controlHeight } from "../../../theme/tokens";
import { InvestmentDetailScreen } from "./InvestmentDetailScreen";

const mockShowSuccess = jest.fn();
jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));

describe("InvestmentDetailScreen", () => {
  let db: SQLiteDatabase;
  let client: QueryClient;
  const onBack = jest.fn();

  beforeEach(async () => {
    jest.setSystemTime(INVESTMENTS_NOW);
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    client = createInvestmentsQueryClient();
    onBack.mockClear();
    mockShowSuccess.mockClear();
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    client.clear();
    await db.closeAsync();
  });

  async function open(id: string, options: { hidden?: boolean } = {}) {
    return renderInvestments(
      <InvestmentDetailScreen investmentId={id} onBack={onBack} />,
      { client, hidden: options.hidden }
    );
  }

  async function seed(
    overrides: Partial<Parameters<typeof createInvestment>[1]> = {}
  ): Promise<Investment> {
    const created = await createInvestment(db, {
      name: "Tesouro Selic",
      type: "Renda fixa",
      institution: "Banco X",
      currentBalance: 1500,
      notes: "Reserva de emergência",
      ...overrides,
    });
    return created;
  }

  async function addContributions(investmentId: string) {
    const older = await createContribution(db, {
      investmentId,
      amount: 100,
      contributedAt: "2026-10-05",
    });
    const newer = await createContribution(db, {
      investmentId,
      amount: 250.5,
      contributedAt: "2026-11-04",
      notes: "Aporte do mês",
    });
    return { older, newer };
  }

  it("shows the loading state, then the header, meta and summary", async () => {
    const investment = await seed();
    await addContributions(investment.id);
    jest
      .spyOn(db, "getFirstAsync")
      .mockImplementationOnce(() => new Promise(() => undefined));
    await open(investment.id);
    expect(screen.getByText("Carregando investimento…")).toBeTruthy();
    expect(screen.getByTestId("investment-detail-back-button")).toBeTruthy();
  });

  it("keeps loading while only the contributions are pending", async () => {
    const investment = await seed();
    jest
      .spyOn(db, "getAllAsync")
      .mockImplementationOnce(() => new Promise(() => undefined));
    await open(investment.id);
    expect(screen.getByText("Carregando investimento…")).toBeTruthy();
    expect(screen.queryByTestId("investment-summary")).toBeNull();
  });

  it("shows name, meta, summary figures, notes and the contributions newest first", async () => {
    const investment = await seed();
    const { older, newer } = await addContributions(investment.id);
    await open(investment.id);
    expect(
      await screen.findByRole("header", { name: "Tesouro Selic" })
    ).toBeTruthy();
    expect(screen.getByText("Renda fixa · Banco X")).toBeTruthy();
    const summary = screen.getByTestId("investment-summary");
    expect(within(summary).getByText("Total investido")).toBeTruthy();
    expect(within(summary).getByText(/R\$\s350,50/)).toBeTruthy();
    expect(within(summary).getByText("Saldo atual")).toBeTruthy();
    expect(within(summary).getByText(/R\$\s1\.500,00/)).toBeTruthy();
    expect(within(summary).getByText("Aportes")).toBeTruthy();
    expect(within(summary).getByText("2")).toBeTruthy();
    expect(
      within(screen.getByTestId("investment-notes")).getByText(
        "Reserva de emergência"
      )
    ).toBeTruthy();
    expect(screen.getByRole("header", { name: "Aportes" })).toBeTruthy();
    const rows = screen.getAllByTestId(/^contribution-row-/);
    expect(rows.map((row) => row.props.testID)).toEqual([
      `contribution-row-${newer.id}`,
      `contribution-row-${older.id}`,
    ]);
    expect(rows[0].props.accessibilityLabel).toMatch(
      /^Aporte de R\$.250,50 em 04\/11\/2026\. Editar aporte\.$/
    );
    expect(within(rows[0]).getByText("04/11/2026")).toBeTruthy();
    expect(within(rows[0]).getByText(/R\$\s250,50/)).toBeTruthy();
    const noteText = within(rows[0]).getByText("Aporte do mês");
    expect(noteText.props.numberOfLines).toBe(2);
    expect(within(rows[1]).queryByText("Aporte do mês")).toBeNull();
    expect(
      StyleSheet.flatten(
        screen.getByTestId("contribution-add-button").props.style
      ).minHeight
    ).toBe(controlHeight.touch);
    expect(StyleSheet.flatten(rows[0].props.style).minHeight).toBe(
      controlHeight.touch
    );
    expect(
      screen.getByTestId("investment-edit-button").props.accessibilityLabel
    ).toBe("Editar investimento");
  });

  it("omits meta and notes when absent and explains the empty contribution list", async () => {
    const investment = await seed({
      type: null,
      institution: null,
      notes: null,
    });
    await open(investment.id);
    expect(await screen.findByText("Nenhum aporte registrado")).toBeTruthy();
    expect(
      screen.getByText(
        "Registre cada valor que você colocou neste investimento para acompanhar o total investido."
      )
    ).toBeTruthy();
    expect(screen.queryByTestId("investment-notes")).toBeNull();
    expect(screen.queryByText(/·/)).toBeNull();
  });

  it("uses spoken privacy text when values are hidden", async () => {
    const investment = await seed();
    const { newer } = await addContributions(investment.id);
    await open(investment.id, { hidden: true });
    const row = await screen.findByTestId(`contribution-row-${newer.id}`);
    expect(row.props.accessibilityLabel).toBe(
      "Aporte de valor oculto em 04/11/2026. Editar aporte."
    );
    expect(
      within(screen.getByTestId("investment-summary")).getAllByText("R$ ••••")
    ).toHaveLength(2);
  });

  it("goes back from the header button", async () => {
    const investment = await seed();
    await open(investment.id);
    await fireEvent.press(
      await screen.findByTestId("investment-detail-back-button")
    );
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("edits the investment, refreshing the details", async () => {
    const investment = await seed();
    await open(investment.id);
    await fireEvent.press(await screen.findByTestId("investment-edit-button"));
    expect(await screen.findByTestId("investment-form-modal")).toBeTruthy();
    expect(
      screen.getByRole("header", { name: "Editar investimento" })
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "Tesouro IPCA"
    );
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    expect(
      await screen.findByRole("header", { name: "Tesouro IPCA" })
    ).toBeTruthy();
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Investimento atualizado",
    });
    await waitFor(() =>
      expect(screen.queryByTestId("investment-name-input")).toBeNull()
    );
  });

  it("deletes the investment and goes back to the list", async () => {
    const investment = await seed();
    await addContributions(investment.id);
    await open(investment.id);
    await fireEvent.press(await screen.findByTestId("investment-edit-button"));
    await fireEvent.press(
      await screen.findByTestId("investment-delete-button")
    );
    expect(
      screen.getByText(
        "Excluir o investimento Tesouro Selic? 2 aportes registrados também serão excluídos."
      )
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByTestId("investment-delete-confirm-box-confirm")
    );
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
    expect(await getInvestmentById(db, investment.id)).toBeNull();
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Investimento excluído",
    });
  });

  it("keeps the last content and never flashes not found after deleting while the screen stays mounted", async () => {
    const investment = await seed();
    await addContributions(investment.id);
    const readSpy = jest.spyOn(db, "getFirstAsync");
    await open(investment.id);
    await fireEvent.press(await screen.findByTestId("investment-edit-button"));
    await fireEvent.press(
      await screen.findByTestId("investment-delete-button")
    );
    await fireEvent.press(
      screen.getByTestId("investment-delete-confirm-box-confirm")
    );
    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
    const readsAfterDelete = readSpy.mock.calls.length;
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.investments.all() });
    });
    expect(screen.queryByTestId("investment-detail-not-found")).toBeNull();
    expect(screen.getByTestId("investment-summary")).toBeTruthy();
    expect(screen.getByRole("header", { name: "Tesouro Selic" })).toBeTruthy();
    expect(readSpy.mock.calls).toHaveLength(readsAfterDelete);
  });

  it("keeps showing the data when a refetch fails after a successful load", async () => {
    const investment = await seed();
    await addContributions(investment.id);
    await open(investment.id);
    expect(await screen.findByTestId("investment-summary")).toBeTruthy();
    jest.spyOn(db, "getFirstAsync").mockRejectedValueOnce(new Error("boom"));
    jest.spyOn(db, "getAllAsync").mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.investments.all() });
    });
    expect(screen.queryByTestId("investment-detail-error")).toBeNull();
    expect(screen.getByTestId("investment-summary")).toBeTruthy();
    expect(screen.getAllByTestId(/^contribution-row-/)).toHaveLength(2);
  });

  it("groups the summary into one spoken label and respects hidden values", async () => {
    const investment = await seed();
    await addContributions(investment.id);
    await open(investment.id);
    const summary = await screen.findByTestId("investment-summary");
    expect(summary.props.accessible).toBe(true);
    expect(summary.props.accessibilityLabel).toMatch(
      /^Total investido R\$.350,50\. Saldo atual R\$.1\.500,00\. 2 aportes\.$/
    );
  });

  it("speaks hidden values and the empty contribution count in the summary", async () => {
    const investment = await seed();
    await open(investment.id, { hidden: true });
    const summary = await screen.findByTestId("investment-summary");
    expect(summary.props.accessibilityLabel).toBe(
      "Total investido valor oculto. Saldo atual valor oculto. Nenhum aporte registrado."
    );
  });

  it("fits the total to one line", async () => {
    const investment = await seed();
    await open(investment.id);
    const total = await screen.findByTestId("investment-total");
    expect(total.props.numberOfLines).toBe(1);
    expect(total.props.adjustsFontSizeToFit).toBe(true);
  });

  it("marks the loading text as busy", async () => {
    const investment = await seed();
    jest
      .spyOn(db, "getFirstAsync")
      .mockImplementationOnce(() => new Promise(() => undefined));
    await open(investment.id);
    expect(
      screen.getByTestId("investment-detail-loading").props.accessibilityState
    ).toEqual({ busy: true });
  });

  it("registers a contribution and updates the totals", async () => {
    const investment = await seed();
    await open(investment.id);
    await userEvent
      .setup()
      .press(await screen.findByTestId("contribution-add-button"));
    expect(
      await screen.findByRole("header", { name: "Registrar aporte" })
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "12345"
    );
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(
      await screen.findByLabelText(/^Aporte de R\$.123,45 em 15\/11\/2026/)
    ).toBeTruthy();
    expect(
      within(screen.getByTestId("investment-summary")).getByText(/R\$\s123,45/)
    ).toBeTruthy();
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Aporte registrado",
    });
    expect(screen.queryByTestId("contributions-empty")).toBeNull();
  });

  it("edits a contribution from its row and deletes it", async () => {
    const investment = await seed();
    const { newer } = await addContributions(investment.id);
    await open(investment.id);
    await userEvent
      .setup()
      .press(await screen.findByTestId(`contribution-row-${newer.id}`));
    expect(
      await screen.findByRole("header", { name: "Editar aporte" })
    ).toBeTruthy();
    expect(screen.getByTestId("contribution-amount-input").props.value).toBe(
      "250,50"
    );
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "30000"
    );
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(
      await screen.findByLabelText(/^Aporte de R\$.300,00 em 04\/11\/2026/)
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`contribution-row-${newer.id}`));
    await fireEvent.press(
      await screen.findByTestId("contribution-delete-button")
    );
    await fireEvent.press(
      screen.getByTestId("contribution-delete-confirm-box-confirm")
    );
    await waitFor(() =>
      expect(screen.queryByTestId(`contribution-row-${newer.id}`)).toBeNull()
    );
    expect(await listContributions(db, investment.id)).toHaveLength(1);
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Aporte excluído",
    });
  });

  it("opens the contribution form empty after editing another one", async () => {
    const investment = await seed();
    const { newer } = await addContributions(investment.id);
    await open(investment.id);
    await fireEvent.press(
      await screen.findByTestId(`contribution-row-${newer.id}`)
    );
    await fireEvent.press(await screen.findByTestId("modal-sheet-close"));
    await waitFor(() =>
      expect(screen.queryByTestId("contribution-amount-input")).toBeNull()
    );
    await fireEvent.press(screen.getByTestId("contribution-add-button"));
    expect(
      await screen.findByRole("header", { name: "Registrar aporte" })
    ).toBeTruthy();
    expect(screen.getByTestId("contribution-amount-input").props.value).toBe(
      ""
    );
  });

  it("shows not found with a way back when the investment does not exist", async () => {
    await open("missing");
    expect(
      await screen.findByText("Investimento não encontrado.")
    ).toBeTruthy();
    expect(screen.queryByTestId("investment-summary")).toBeNull();
    await fireEvent.press(screen.getByText("Voltar para investimentos"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("shows an error with retry when the investment cannot be read", async () => {
    const investment = await seed();
    jest.spyOn(db, "getFirstAsync").mockRejectedValueOnce(new Error("boom"));
    await open(investment.id);
    expect(
      await screen.findByText("Não foi possível carregar o investimento.")
    ).toBeTruthy();
    expect(
      screen.getByTestId("investment-detail-error").props.accessibilityRole
    ).toBe("alert");
    await fireEvent.press(screen.getByText("Tentar novamente"));
    expect(
      await screen.findByRole("header", { name: "Tesouro Selic" })
    ).toBeTruthy();
  });

  it("shows an error with retry when the contributions cannot be read", async () => {
    const investment = await seed();
    jest.spyOn(db, "getAllAsync").mockRejectedValueOnce(new Error("boom"));
    await open(investment.id);
    expect(
      await screen.findByText("Não foi possível carregar o investimento.")
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId("investment-detail-retry-button"));
    expect(
      await screen.findByRole("header", { name: "Tesouro Selic" })
    ).toBeTruthy();
  });
});
