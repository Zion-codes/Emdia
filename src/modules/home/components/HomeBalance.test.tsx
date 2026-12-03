import { fireEvent, render, screen } from "@testing-library/react-native";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { getMonthlySummary } from "../../../database";
import { setStored } from "../../../shared/storage";
import { HIDDEN_MONEY } from "../../../shared/utils/format";
import { PrivacyProvider } from "../../../state/privacy";
import { HomeBalance } from "./HomeBalance";

it("shows local cash flow, scales long values and hides changes with privacy enabled", async () => {
  const db = await createTestDatabase();
  const summary = await getMonthlySummary(db, { month: "2026-11" });
  await db.closeAsync();
  await setStored("hide_values", "false");
  const renderCard = () => (
    <PrivacyProvider>
      <HomeBalance summary={summary} month="2026-11" ownerLabel="Ana" />
    </PrivacyProvider>
  );
  const view = await render(renderCard());
  expect(await screen.findByText("Nenhum lançamento em novembro")).toBeTruthy();
  expect(screen.queryByText("Tudo pago")).toBeNull();
  summary.totals.expenseTotal = 40;
  await view.rerender(renderCard());
  expect(screen.getByText("Tudo pago")).toBeTruthy();
  summary.totals.expenseTotal = 0;
  await view.rerender(renderCard());
  expect(screen.getByText("Responsável: Ana")).toBeTruthy();
  expect(screen.getByTestId("home-cash-flow")).toHaveStyle({ fontSize: 32 });
  summary.toPayAmount = 25;
  summary.totals.cashFlow = 25000000;
  summary.comparison.incomeChangePercent = 0;
  summary.comparison.expenseChangePercent = 5;
  await view.rerender(renderCard());
  expect(screen.getByText("Igual a outubro")).toBeTruthy();
  expect(screen.getByText("+5% vs. outubro")).toBeTruthy();
  expect(screen.getByTestId("home-cash-flow")).toHaveStyle({ fontSize: 28 });
  summary.totals.cashFlow = 25000000000;
  summary.comparison.expenseChangePercent = -20;
  await view.rerender(renderCard());
  expect(screen.getByText("−20% vs. outubro")).toBeTruthy();
  expect(screen.getByTestId("home-cash-flow")).toHaveStyle({ fontSize: 24 });
  await fireEvent.press(screen.getByLabelText("Ocultar valores"));
  expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(
    "Falta pagar " + HIDDEN_MONEY
  );
  expect(screen.getByTestId("home-cash-flow")).toHaveTextContent(HIDDEN_MONEY);
  expect(screen.queryByText("−20% vs. outubro")).toBeNull();
  await fireEvent.press(screen.getByLabelText("Mostrar valores"));
  expect(screen.getByText("−20% vs. outubro")).toBeTruthy();
});

it("renders previous-months overdue alert in all combinations and hides raw values for screen readers", async () => {
  const db = await createTestDatabase();
  const baseSummary = await getMonthlySummary(db, { month: "2026-11" });
  await db.closeAsync();
  await setStored("hide_values", "false");

  const renderSummary = (overrides: Partial<typeof baseSummary>) => {
    const next = {
      ...baseSummary,
      totals: { ...baseSummary.totals },
      comparison: { ...baseSummary.comparison },
      ...overrides,
    };
    return (
      <PrivacyProvider>
        <HomeBalance summary={next} month="2026-11" ownerLabel="Todos" />
      </PrivacyProvider>
    );
  };

  // 1. Nenhuma pendência mensal nem anterior (com lançamentos)
  const view = await render(
    renderSummary({
      totals: { ...baseSummary.totals, expenseTotal: 100 },
      toPayAmount: 0,
      previousMonthsOverdueCount: 0,
      previousMonthsOverdueAmount: 0,
    })
  );
  expect(await screen.findByText("Tudo pago")).toBeTruthy();
  expect(screen.queryByTestId("home-previous-overdue-alert")).toBeNull();

  // 2. Só dívida anterior (mês quitado com lançamentos) -> neutro, sem "Tudo pago"
  await view.rerender(
    renderSummary({
      totals: { ...baseSummary.totals, expenseTotal: 100 },
      toPayAmount: 0,
      previousMonthsOverdueCount: 1,
      previousMonthsOverdueAmount: 150,
    })
  );
  expect(screen.queryByText("Tudo pago")).toBeNull();
  expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(
    "Nenhuma pendência em novembro"
  );
  expect(
    screen.getByRole("header", { name: "Atrasado de meses anteriores" })
  ).toBeTruthy();
  expect(screen.getByTestId("home-previous-overdue-amount")).toHaveTextContent(
    /150,00/
  );
  expect(screen.getByText("1 conta atrasada")).toBeTruthy();

  // 3. Mês vazio com atraso anterior
  await view.rerender(
    renderSummary({
      totals: { ...baseSummary.totals, incomeTotal: 0, expenseTotal: 0 },
      toPayAmount: 0,
      previousMonthsOverdueCount: 1,
      previousMonthsOverdueAmount: 80,
    })
  );
  expect(screen.queryByText("Tudo pago")).toBeNull();
  expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(
    "Nenhum lançamento em novembro"
  );
  expect(screen.getByTestId("home-previous-overdue-alert")).toBeTruthy();

  // 4. Só mensal
  await view.rerender(
    renderSummary({
      totals: { ...baseSummary.totals, expenseTotal: 50 },
      toPayAmount: 50,
      previousMonthsOverdueCount: 0,
      previousMonthsOverdueAmount: 0,
    })
  );
  expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(
    /Falta pagar R\$.*50,00/
  );
  expect(screen.queryByTestId("home-previous-overdue-alert")).toBeNull();

  // 5. Ambas (mensal + anterior plural) + privacidade com leitor de tela
  await view.rerender(
    renderSummary({
      totals: { ...baseSummary.totals, expenseTotal: 50 },
      toPayAmount: 25,
      previousMonthsOverdueCount: 2,
      previousMonthsOverdueAmount: 320,
    })
  );
  expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(
    /Falta pagar R\$.*25,00/
  );
  expect(screen.getByTestId("home-previous-overdue-amount")).toHaveTextContent(
    /320,00/
  );
  expect(screen.getByText("2 contas atrasadas")).toBeTruthy();

  await fireEvent.press(screen.getByLabelText("Ocultar valores"));
  expect(screen.getByTestId("home-previous-overdue-amount")).toHaveTextContent(
    HIDDEN_MONEY
  );
  expect(screen.getByTestId("home-to-pay-amount")).toHaveTextContent(
    "Falta pagar " + HIDDEN_MONEY
  );
  expect(screen.getByText("2 contas atrasadas")).toBeTruthy();
  const root = screen.root;
  expect(root).not.toBeNull();
  const labels = root!
    .queryAll((node) => typeof node.props.accessibilityLabel === "string")
    .map((node) => node.props.accessibilityLabel as string);
  for (const label of labels) {
    expect(label).not.toMatch(/320|25/);
  }
});
