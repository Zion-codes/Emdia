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
