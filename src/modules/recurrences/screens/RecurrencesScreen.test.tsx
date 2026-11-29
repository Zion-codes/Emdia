import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { type SQLiteDatabase } from "expo-sqlite";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import { createTransaction, getSelfOwner } from "../../../database";
import { setStored } from "../../../shared/storage";
import { useDatabase } from "../../../state/database";
import { PrivacyProvider } from "../../../state/privacy";
import { useIsWide } from "../../../theme/breakpoints";
import { RecurrencesScreen } from "./RecurrencesScreen";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../theme/breakpoints", () => ({ useIsWide: jest.fn() }));

describe("RecurrencesScreen", () => {
  let db: SQLiteDatabase;
  let client: QueryClient;
  beforeEach(async () => {
    jest.setSystemTime(new Date(2026, 10, 25, 12));
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(async () => {
    client.clear();
    await db.closeAsync();
  });

  async function open() {
    await render(
      <QueryClientProvider client={client}>
        <PrivacyProvider>
          <RecurrencesScreen />
        </PrivacyProvider>
      </QueryClientProvider>
    );
  }

  it.each([
    { wide: false, hidden: true },
    { wide: true, hidden: false },
  ])(
    "shows the next charge, date and next month's commitment with hidden=$hidden",
    async ({ wide, hidden }) => {
      jest.mocked(useIsWide).mockReturnValue(wide);
      await setStored("hide_values", String(hidden));
      const owner = (await getSelfOwner(db))!;
      await createTransaction(db, {
        name: "Academia",
        type: "EXPENSE",
        amount: 85,
        dueDate: "2026-11-20",
        ownerId: owner.id,
        recurrence: true,
      });
      await open();
      expect(await screen.findByText("Academia")).toBeTruthy();
      expect(screen.getByText("Vence em 20/12/2026")).toBeTruthy();
      expect(screen.getByText("Comprometido em dezembro de 2026")).toBeTruthy();
      if (hidden) {
        expect(screen.getAllByText("R$ ••••")).toHaveLength(2);
        expect(screen.queryByText(/85,00/)).toBeNull();
      } else {
        expect(screen.getAllByText(/85,00/)).toHaveLength(2);
      }
    }
  );

  it("retries a failed local read and explains how to create the first recurrence", async () => {
    jest
      .spyOn(db, "getAllAsync")
      .mockRejectedValueOnce(new Error("read failed"));
    await open();
    await fireEvent.press(
      await screen.findByRole("button", { name: "Tentar novamente" })
    );
    expect(
      await screen.findByText("Nenhuma despesa recorrente ativa")
    ).toBeTruthy();
    expect(screen.getByText(/ative “Recorrência mensal”/)).toBeTruthy();
  });
});
