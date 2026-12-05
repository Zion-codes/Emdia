import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import * as ReactNative from "react-native";
import App from "./App";
import {
  closeDatabase,
  createContribution,
  createInvestment,
} from "./src/database";
import { createTestDatabase } from "./tests/helpers/inMemorySqlite";

async function openSeededApp(): Promise<void> {
  await closeDatabase();
  const db = await createTestDatabase();
  const investment = await createInvestment(db, {
    name: "Tesouro Selic",
    currentBalance: 1500,
  });
  await createContribution(db, {
    investmentId: investment.id,
    amount: 1000,
    contributedAt: "2026-11-04",
  });
  jest.mocked(SQLite.openDatabaseAsync).mockResolvedValueOnce(db);
  await render(<App />);
}

describe("App investments navigation", () => {
  it("opens the investment detail from the Início shortcut and returns to the list", async () => {
    await openSeededApp();
    await fireEvent.press(
      await screen.findByTestId("home-shortcut-investments")
    );
    const card = await screen.findByLabelText(
      /^Tesouro Selic\. Saldo atual .*Abrir detalhes\.$/
    );
    await fireEvent.press(card);
    expect(await screen.findByTestId("investment-detail")).toBeTruthy();
    expect(
      await screen.findByRole("header", { name: "Tesouro Selic" })
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId("investment-detail-back-button"));
    expect(await screen.findByTestId("investments-screen")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("investments-back-button"));
    await waitFor(() => {
      expect(screen.getByTestId("home-screen")).toBeTruthy();
    });
  });

  it("opens the investment detail from the wide Investimentos tab without a back button", async () => {
    const dimensions = jest
      .spyOn(ReactNative.Dimensions, "get")
      .mockReturnValue({ width: 900, height: 800, scale: 1, fontScale: 1 });
    try {
      await openSeededApp();
      await fireEvent.press(await screen.findByTestId("tab-investments"));
      expect(await screen.findByTestId("investments-screen")).toBeTruthy();
      expect(screen.queryByTestId("investments-back-button")).toBeNull();
      await fireEvent.press(await screen.findByTestId(/^investment-card-/));
      expect(await screen.findByTestId("investment-detail")).toBeTruthy();
      await fireEvent.press(
        screen.getByTestId("investment-detail-back-button")
      );
      expect(await screen.findByTestId("investments-screen")).toBeTruthy();
    } finally {
      dimensions.mockRestore();
    }
  });
});
