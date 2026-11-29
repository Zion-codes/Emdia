import { fireEvent, render, screen } from "@testing-library/react-native";
import { HomeExpenses } from "./HomeExpenses";
import { usePrivacy, useMoney } from "../../../state/privacy";
import { HIDDEN_MONEY } from "../../../shared/utils/format";

jest.mock("../../../state/privacy", () => ({
  usePrivacy: jest.fn(),
  useMoney: jest.fn(),
}));
const select = jest.fn();
const create = jest.fn();
const rows = Array.from({ length: 8 }, (_, i) => ({
  id: i === 0 ? null : String(i),
  name: i === 0 ? "Sem categoria" : `Categoria ${i}`,
  amount: i + 1,
  color: "#1E3A8A",
}));
function chart(expenses: typeof rows) {
  return (
    <HomeExpenses
      expenses={expenses}
      onSelect={select}
      onCreate={create}
      month="2026-11"
    />
  );
}
beforeEach(() => {
  jest
    .mocked(usePrivacy)
    .mockReturnValue({ isHidden: false, toggle: jest.fn() });
  jest.mocked(useMoney).mockReturnValue((n) => `R$ ${n}`);
});
it("opens a new entry from the empty state", async () => {
  await render(chart([]));
  expect(screen.getByText("Nenhuma saída neste mês")).toBeTruthy();
  await fireEvent.press(
    screen.getByRole("button", { name: "Cadastrar conta" })
  );
  expect(create).toHaveBeenCalledTimes(1);
});
it("groups the tail, filters by category and supports uncategorized expenses", async () => {
  const app = await render(chart(rows));
  expect(screen.getByText("R$ 36")).toBeTruthy();
  expect(screen.getByText("Outras")).toBeTruthy();
  await fireEvent.press(screen.getByText("Categoria 7"));
  expect(select).toHaveBeenCalledWith("7");
  await fireEvent.press(screen.getByRole("button", { name: "Barras" }));
  expect(screen.queryByText("em saídas")).toBeNull();
  await app.rerender(chart(rows.slice(0, 1)));
  await fireEvent.press(screen.getByText("Sem categoria"));
  expect(select).toHaveBeenCalledWith(null);
  await fireEvent.press(screen.getByRole("button", { name: "Rosca" }));
  expect(screen.getByText("100%")).toBeTruthy();
});
it("conceals values, proportions and bars in both chart modes", async () => {
  jest
    .mocked(usePrivacy)
    .mockReturnValue({ isHidden: true, toggle: jest.fn() });
  jest.mocked(useMoney).mockReturnValue(() => HIDDEN_MONEY);
  await render(chart(rows));
  expect(screen.getAllByText(HIDDEN_MONEY).length).toBeGreaterThan(1);
  expect(screen.queryByText(/%/)).toBeNull();
  await fireEvent.press(screen.getByRole("button", { name: "Barras" }));
  expect(screen.queryByText(/%/)).toBeNull();
  expect(screen.queryByText("R$ 8")).toBeNull();
});

it.each([
  ["R$ 123.456,78", 15, 19],
  ["R$ 12.345.678,90", 13, 16],
])(
  "fits a large total of %s in the donut center",
  async (label, fontSize, lineHeight) => {
    jest
      .mocked(useMoney)
      .mockReturnValue((amount) =>
        amount === 36 ? String(label) : `R$ ${amount}`
      );
    await render(chart(rows));
    expect(screen.getByText(String(label))).toHaveStyle({
      fontSize,
      lineHeight,
    });
  }
);
