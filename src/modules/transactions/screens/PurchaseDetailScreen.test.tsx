import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { SQLiteDatabase } from "expo-sqlite";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createOwner,
  createSplitTransaction,
  createTransaction,
  getSelfOwner,
  registerInstallmentPayment,
  settleInstallment,
} from "../../../database";
import { setStored } from "../../../shared/storage";
import { useDatabase } from "../../../state/database";
import { PrivacyProvider } from "../../../state/privacy";
import { PurchaseDetailScreen } from "./PurchaseDetailScreen";

jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));

describe("PurchaseDetailScreen", () => {
  let db: SQLiteDatabase;
  let client: QueryClient;
  const back = jest.fn();
  const openShare = jest.fn();
  beforeEach(async () => {
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });
  afterEach(async () => {
    client.clear();
    await db.closeAsync();
  });
  async function open(id: string) {
    return render(
      <QueryClientProvider client={client}>
        <PrivacyProvider>
          <PurchaseDetailScreen
            transactionId={id}
            onOpenShare={openShare}
            onBack={back}
          />
        </PrivacyProvider>
      </QueryClientProvider>
    );
  }
  it("pays part of an installment, settles its remainder and reverses it", async () => {
    const owner = (await getSelfOwner(db))!;
    const tx = await createTransaction(db, {
      name: "Geladeira",
      type: "EXPENSE",
      amount: 300,
      installmentsCount: 3,
      dueDate: "2026-12-01",
      ownerId: owner.id,
    });
    await open(tx.id);
    expect(await screen.findByText("Geladeira")).toBeTruthy();
    expect(screen.getByRole("progressbar").props.accessibilityValue).toEqual({
      min: 0,
      max: 3,
      now: 0,
    });
    await fireEvent.press(
      screen.getByRole("button", { name: "Pagar uma parte da parcela 1" })
    );
    await fireEvent.changeText(
      screen.getByTestId("payment-amount-input"),
      "40,00"
    );
    await fireEvent.press(screen.getByTestId("payment-submit-button"));
    expect(
      await screen.findByText(/Pago:.*40,00.*Restante:.*60,00/)
    ).toBeTruthy();
    expect(screen.getByTestId("installment-payments-1")).toHaveTextContent(
      /40,00/
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Quitar parcela 1" })
    );
    await fireEvent.press(screen.getByTestId("payment-confirm-settle-button"));
    expect(await screen.findByText("1 de 3 parcelas pagas")).toBeTruthy();
    expect(screen.getByText("33%")).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Estornar parcela 1" })
    );
    await fireEvent.press(screen.getByTestId("payment-confirm-revert-button"));
    expect(await screen.findByText("0 de 3 parcelas pagas")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    expect(back).toHaveBeenCalled();
  });

  it("keeps shared and partially received amounts private and opens the selected share", async () => {
    await setStored("hide_values", "true");
    const owner = (await getSelfOwner(db))!;
    const second = await createOwner(db, { name: "Ana" });
    const [tx, share] = await createSplitTransaction(db, {
      name: "Freelance",
      type: "INCOME",
      dueDate: "2026-12-01",
      totalAmount: 150,
      parts: [
        { ownerId: owner.id, amount: 120, installmentsCount: 2 },
        { ownerId: second.id, amount: 30 },
      ],
    });
    await registerInstallmentPayment(db, {
      installmentId: tx.installments[0].id,
      amount: 30,
      paidAt: "2026-11-25",
    });
    await settleInstallment(db, tx.installments[1].id, { confirmed: true });
    await open(tx.id);
    expect(await screen.findByText("Freelance")).toBeTruthy();
    expect(screen.getByText("1 de 2 parcelas recebidas")).toBeTruthy();
    expect(screen.getByText(/Recebida · Vence em/)).toBeTruthy();
    expect(
      screen.getByText(/Recebido: R\$ •••• · Restante: R\$ ••••/)
    ).toBeTruthy();
    expect(screen.getByTestId("installment-payments-1")).toHaveTextContent(
      "25/11/2026R$ ••••"
    );
    expect(
      screen.getByRole("button", { name: "Receber uma parte da parcela 1" })
    ).toBeTruthy();
    expect(screen.queryByText(/30,00|60,00|120,00|150,00/)).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: /Ana/ }));
    expect(openShare).toHaveBeenCalledWith(share.id);
  });

  it("shows an already settled purchase and retries a failed lookup", async () => {
    const owner = (await getSelfOwner(db))!;
    const tx = await createTransaction(db, {
      name: "Quitada",
      amount: 20,
      type: "EXPENSE",
      ownerId: owner.id,
      dueDate: "2026-12-01",
      installmentsCount: 2,
    });
    for (const item of tx.installments)
      await settleInstallment(db, item.id, { confirmed: true });
    jest.spyOn(db, "getFirstAsync").mockRejectedValueOnce(new Error("db"));
    await open(tx.id);
    await fireEvent.press(
      await screen.findByRole("button", { name: "Tentar novamente" })
    );
    expect(await screen.findByText("100%")).toBeTruthy();
    expect(screen.queryByText("Pagar tudo")).toBeNull();
  });
  it("reports an unavailable transaction", async () => {
    await open("missing");
    expect(await screen.findByText("Lançamento não encontrado.")).toBeTruthy();
  });
});
