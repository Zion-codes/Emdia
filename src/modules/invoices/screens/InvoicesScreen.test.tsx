import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import { type ReactElement } from "react";
import {
  createInvoice,
  deleteInvoice,
  getInvoiceMonthSummary,
  type Invoice,
  type InvoiceMonthSummary,
  listInvoices,
  payInvoice,
  updateInvoice,
} from "../../../database";
import { DatabaseError } from "../../../database/errors";
import { expectFinanceInvalidated } from "../../../../tests/helpers/queryExpectations";
import * as appearance from "../../../state/appearance";
import { HIDDEN_MONEY } from "../../../shared/utils/format";
import { palettes } from "../../../theme/colors";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { InvoicesScreen } from "./InvoicesScreen";

jest.mock("../../../database", () => {
  const actual =
    jest.requireActual<typeof import("../../../database")>("../../../database");
  return {
    ...actual,
    listInvoices: jest.fn(),
    getInvoiceMonthSummary: jest.fn(),
    createInvoice: jest.fn(),
    deleteInvoice: jest.fn(),
    payInvoice: jest.fn(),
    updateInvoice: jest.fn(),
  };
});

jest.mock("../../../state/database", () => ({
  useDatabase: jest.fn(),
}));

jest.mock("../../../state/privacy", () => ({
  useMoney: jest.fn(),
  usePrivacy: jest.fn(),
}));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: jest.fn(), clear: jest.fn() }),
}));

const mockListInvoices = jest.mocked(listInvoices);
const mockGetInvoiceMonthSummary = jest.mocked(getInvoiceMonthSummary);
const mockCreateInvoice = jest.mocked(createInvoice);
const mockDeleteInvoice = jest.mocked(deleteInvoice);
const mockPayInvoice = jest.mocked(payInvoice);
const mockUpdateInvoice = jest.mocked(updateInvoice);
const mockUseDatabase = jest.mocked(useDatabase);
const mockUseMoney = jest.mocked(useMoney);
const mockUsePrivacy = jest.mocked(usePrivacy);

function renderWithQuery(
  ui: ReactElement,
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
): ReturnType<typeof render> {
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
}

function createMockInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: "inv-1",
    name: "Nubank",
    limitAmount: 5000,
    usedLimit: 1200,
    availableLimit: 3800,
    monthTotal: 600,
    monthPaid: 100,
    monthPending: 500,
    color: "#3B82F6",
    dueDay: 10,
    closingDay: 3,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

function createMockSummary(
  invoice: Invoice,
  overrides: Partial<InvoiceMonthSummary> = {}
): InvoiceMonthSummary {
  return {
    invoice,
    month: "2026-11",
    totalAmount: 600,
    paidAmount: 100,
    pendingAmount: 500,
    overdueCount: 1,
    installments: [
      {
        installmentId: "inst-1",
        transactionId: "tx-1",
        name: "Notebook",
        type: "EXPENSE",
        amount: 400,
        paidAmount: 100,
        remainingAmount: 300,
        number: 2,
        installmentsCount: 5,
        dueDate: "2026-11-10",
        paidAt: null,
        status: "PENDING",
        isOverdue: false,
        categoryId: "cat-1",
        categoryName: "Eletrônicos",
        ownerId: "owner-1",
        ownerName: "EU",
      },
      {
        installmentId: "inst-2",
        transactionId: "tx-2",
        name: "Café",
        type: "EXPENSE",
        amount: 200,
        paidAmount: 200,
        remainingAmount: 0,
        number: 1,
        installmentsCount: 1,
        dueDate: "2026-11-05",
        paidAt: "2026-11-05",
        status: "PAID",
        isOverdue: false,
        categoryId: null,
        categoryName: null,
        ownerId: "owner-1",
        ownerName: "",
      },
    ],
    ...overrides,
  };
}

describe("InvoicesScreen", () => {
  const fakeDb = {} as SQLite.SQLiteDatabase;

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseDatabase.mockReturnValue(fakeDb);
    mockUseMoney.mockReturnValue(
      (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`
    );
    mockUsePrivacy.mockReturnValue({
      isHidden: false,
      toggle: jest.fn(),
    });
  });

  it("shows loading, error retry, and empty state with add card CTA", async () => {
    let resolvePending!: (value: Invoice[]) => void;
    mockListInvoices.mockImplementationOnce(
      () =>
        new Promise<Invoice[]>((resolve) => {
          resolvePending = resolve;
        })
    );

    await renderWithQuery(<InvoicesScreen />);
    expect(screen.getByTestId("invoices-loading")).toBeTruthy();

    resolvePending([]);
    await waitFor(() => {
      expect(screen.getByTestId("invoices-empty")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("invoices-empty-add-button"));
    expect(screen.getByTestId("invoice-name-input")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));

    mockListInvoices.mockRejectedValueOnce(new Error("db error"));
    await fireEvent.press(screen.getByTestId("invoices-prev-month"));

    await waitFor(() => {
      expect(screen.getByTestId("invoices-error")).toBeTruthy();
    });

    mockListInvoices.mockResolvedValueOnce([]);
    await fireEvent.press(screen.getByTestId("invoices-retry-button"));

    await waitFor(() => {
      expect(screen.getByTestId("invoices-empty")).toBeTruthy();
    });
  });

  it("opens the card form when asked by another screen", async () => {
    mockListInvoices.mockResolvedValue([]);
    const onCreateHandled = jest.fn();
    await renderWithQuery(
      <InvoicesScreen creating onCreateHandled={onCreateHandled} />
    );
    expect(await screen.findByTestId("invoice-name-input")).toBeTruthy();
    expect(onCreateHandled).toHaveBeenCalled();
  });

  it("renders cards, switches selection, handles summary error, over-limit, and payments", async () => {
    const inv1 = createMockInvoice({ id: "inv-1", name: "Nubank" });
    const inv2 = createMockInvoice({
      id: "inv-2",
      name: "Inter",
      limitAmount: 1000,
      usedLimit: 1200,
      availableLimit: -200,
      color: null,
      closingDay: null,
    });

    mockListInvoices.mockResolvedValue([inv1, inv2]);
    mockGetInvoiceMonthSummary
      .mockResolvedValueOnce(createMockSummary(inv1))
      .mockRejectedValueOnce(new Error("summary fail"))
      .mockResolvedValueOnce(
        createMockSummary(inv2, {
          pendingAmount: 0,
          overdueCount: 2,
          installments: [],
        })
      );

    await renderWithQuery(<InvoicesScreen />);

    await waitFor(() => {
      expect(screen.getByTestId("invoice-card-inv-1")).toBeTruthy();
      expect(screen.getByTestId("invoice-installment-inst-1")).toBeTruthy();
      expect(screen.getByTestId("invoice-installment-inst-2")).toBeTruthy();
    });

    expect(screen.getByTestId("invoice-overdue-banner")).toBeTruthy();
    expect(screen.getByTestId("selected-invoice-color")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("invoice-card-inv-2"));

    await waitFor(() => {
      expect(screen.getByTestId("invoice-summary-error")).toBeTruthy();
    });

    expect(screen.getByTestId("invoice-over-limit")).toBeTruthy();
    expect(screen.queryByTestId("selected-invoice-color")).toBeNull();

    await fireEvent.press(screen.getByTestId("invoice-summary-retry-button"));

    await waitFor(() => {
      expect(screen.getByTestId("invoice-installments-empty")).toBeTruthy();
    });
    expect(screen.queryByTestId("invoice-pay-button")).toBeNull();

    await fireEvent.press(screen.getByTestId("invoice-edit-button"));
    expect(screen.getByTestId("invoice-name-input").props.value).toBe("Inter");
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
  });

  it("opens add modal from header, creates card, changes month and pays invoice", async () => {
    const inv1 = createMockInvoice({ id: "inv-1", name: "Nubank" });
    mockListInvoices.mockResolvedValue([inv1]);
    mockGetInvoiceMonthSummary.mockResolvedValue(
      createMockSummary(inv1, { overdueCount: 0 })
    );
    mockCreateInvoice.mockResolvedValue(
      createMockInvoice({ id: "inv-created", name: "XP" })
    );
    mockPayInvoice.mockResolvedValue({
      invoiceId: "inv-1",
      month: "2026-11",
      paidAmount: 500,
      remainingMonthAmount: 0,
      settledCount: 1,
      partiallyPaidCount: 0,
      updatedInstallments: [],
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    await renderWithQuery(<InvoicesScreen />, client);

    expect(screen.getByRole("header", { name: "Faturas" })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId("invoice-pay-button")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("invoice-pay-button"));
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(mockPayInvoice).toHaveBeenCalledWith(
        fakeDb,
        expect.objectContaining({
          invoiceId: "inv-1",
          expectedPendingAmount: 500,
        })
      );
    });
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
    invalidateSpy.mockClear();

    await fireEvent.press(screen.getByTestId("invoices-next-month"));
    await fireEvent.press(screen.getByTestId("invoices-add-button"));

    await fireEvent.changeText(screen.getByTestId("invoice-name-input"), "XP");
    await fireEvent.changeText(
      screen.getByTestId("invoice-due-day-input"),
      "12"
    );
    await fireEvent.press(screen.getByTestId("invoice-submit-button"));

    await waitFor(() => {
      expect(mockCreateInvoice).toHaveBeenCalled();
    });
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
  });

  it("invalidates categories after invoice payment conflicts and invoice edits", async () => {
    const invoice = createMockInvoice({ id: "inv-1", name: "Nubank" });
    mockListInvoices.mockResolvedValue([invoice]);
    mockGetInvoiceMonthSummary.mockResolvedValue(createMockSummary(invoice));
    mockPayInvoice.mockRejectedValueOnce(
      new DatabaseError("CONFLICT", "A fatura mudou durante o pagamento.")
    );
    mockUpdateInvoice.mockResolvedValue(
      createMockInvoice({ id: "inv-1", name: "Nubank atualizado" })
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    await renderWithQuery(<InvoicesScreen />, client);
    await waitFor(() =>
      expect(screen.getByTestId("invoice-pay-button")).toBeTruthy()
    );

    await fireEvent.press(screen.getByTestId("invoice-pay-button"));
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));

    invalidateSpy.mockClear();
    await fireEvent.press(screen.getByTestId("invoice-edit-button"));
    await fireEvent.changeText(
      screen.getByTestId("invoice-name-input"),
      "Nubank atualizado"
    );
    await fireEvent.press(screen.getByTestId("invoice-submit-button"));
    await waitFor(() => expect(mockUpdateInvoice).toHaveBeenCalled());
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
  });

  it.each(["light", "dark"] as const)(
    "shows the selected month outstanding balance in the %s theme",
    async (theme) => {
      const preference = jest
        .spyOn(appearance, "useAppearancePreference")
        .mockReturnValue(theme);
      try {
        const invoice = createMockInvoice();
        const nextInvoice = createMockInvoice({
          monthTotal: 0,
          monthPaid: 0,
          monthPending: 0,
        });
        mockListInvoices
          .mockResolvedValueOnce([invoice])
          .mockResolvedValueOnce([nextInvoice]);
        mockGetInvoiceMonthSummary
          .mockResolvedValueOnce(createMockSummary(invoice))
          .mockResolvedValueOnce(
            createMockSummary(nextInvoice, {
              totalAmount: 0,
              paidAmount: 0,
              pendingAmount: 0,
              installments: [],
              overdueCount: 0,
            })
          );
        await renderWithQuery(<InvoicesScreen />);
        const total = await screen.findByTestId("invoice-month-pending");
        expect(total).toHaveTextContent("R$ 500,00");
        expect(total).toHaveStyle({ color: palettes[theme].text });
        await fireEvent.press(screen.getByLabelText("Próximo mês"));
        await waitFor(() =>
          expect(screen.getByTestId("invoice-month-pending")).toHaveTextContent(
            "R$ 0,00"
          )
        );
        expect(screen.getByTestId("invoice-available-limit")).toHaveTextContent(
          "R$ 3800,00"
        );
        expect(screen.queryByTestId("invoice-pay-button")).toBeNull();
      } finally {
        preference.mockRestore();
      }
    }
  );

  it("shows a settled invoice separately from a month without purchases", async () => {
    const invoice = createMockInvoice({ monthPaid: 600, monthPending: 0 });
    mockListInvoices.mockResolvedValue([invoice]);
    mockGetInvoiceMonthSummary.mockResolvedValue(
      createMockSummary(invoice, {
        overdueCount: 0,
        paidAmount: 600,
        pendingAmount: 0,
      })
    );
    await renderWithQuery(<InvoicesScreen />);
    expect(await screen.findByText("Fatura paga")).toBeTruthy();
    expect(screen.getByTestId("invoice-month-pending")).toHaveTextContent(
      "R$ 0,00"
    );
    expect(screen.queryByTestId("invoice-pay-button")).toBeNull();
  });

  it("shows 120% usage with bar capped at 100%, excess amount, rules text, and keeps global limit on month switch", async () => {
    const invNov = createMockInvoice({
      id: "inv-1",
      name: "Nubank",
      limitAmount: 500,
      usedLimit: 600,
      availableLimit: -100,
      monthTotal: 200,
      monthPaid: 0,
      monthPending: 200,
    });
    const invDec = createMockInvoice({
      id: "inv-1",
      name: "Nubank",
      limitAmount: 500,
      usedLimit: 600,
      availableLimit: -100,
      monthTotal: 200,
      monthPaid: 50,
      monthPending: 150,
    });
    mockListInvoices
      .mockResolvedValueOnce([invNov])
      .mockResolvedValueOnce([invDec]);
    mockGetInvoiceMonthSummary
      .mockResolvedValueOnce(
        createMockSummary(invNov, {
          totalAmount: 200,
          paidAmount: 0,
          pendingAmount: 200,
          overdueCount: 0,
        })
      )
      .mockResolvedValueOnce(
        createMockSummary(invDec, {
          month: "2026-12",
          totalAmount: 200,
          paidAmount: 50,
          pendingAmount: 150,
          overdueCount: 0,
        })
      );

    await renderWithQuery(<InvoicesScreen />);

    expect(await screen.findByText("Limite usado agora")).toBeTruthy();
    expect(screen.getByText("Fatura do mês")).toBeTruthy();
    expect(screen.getByText("Pago neste mês")).toBeTruthy();
    expect(
      screen.getByText("Inclui parcelas pendentes de todos os meses")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Pagamentos liberam limite na hora; estornar um pagamento volta a consumi-lo"
      )
    ).toBeTruthy();
    expect(
      screen.getByText("Receitas vinculadas não abatem o limite nem a fatura")
    ).toBeTruthy();

    const percentText = screen.getByTestId("invoice-limit-percent");
    expect(percentText).toHaveTextContent("120% do limite utilizado");
    expect(percentText.props.accessibilityLabel).toBe(
      "120% do limite utilizado. Limite excedido em R$ 100,00"
    );

    const progressBar = screen.getByRole("progressbar");
    expect(progressBar.props.accessibilityLabel).toBe(
      "120% do limite utilizado. Limite excedido em R$ 100,00"
    );
    expect(progressBar.props.accessibilityValue).toEqual({
      min: 0,
      max: 100,
      now: 100,
    });

    const progressFill = screen.getByTestId("invoice-limit-progress");
    expect(progressFill.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ width: "100%" })])
    );

    expect(screen.getByTestId("invoice-over-limit")).toHaveTextContent(
      "Limite excedido em R$ 100,00"
    );
    expect(screen.getByTestId("invoice-month-pending")).toHaveTextContent(
      "R$ 200,00"
    );

    await fireEvent.press(screen.getByTestId("invoices-next-month"));

    await waitFor(() => {
      expect(screen.getByTestId("invoice-month-pending")).toHaveTextContent(
        "R$ 150,00"
      );
    });
    expect(screen.getByTestId("invoice-used-limit")).toHaveTextContent(
      "R$ 600,00"
    );
    expect(screen.getByTestId("invoice-available-limit")).toHaveTextContent(
      "R$ -100,00"
    );
    expect(screen.getByTestId("invoice-limit-percent")).toHaveTextContent(
      "120% do limite utilizado"
    );
  });

  it("treats zero limit as unconfigured without bar, percentage, or over-limit alert", async () => {
    const invoice = createMockInvoice({
      limitAmount: 0,
      usedLimit: 600,
      availableLimit: -600,
    });
    mockListInvoices.mockResolvedValue([invoice]);
    mockGetInvoiceMonthSummary.mockResolvedValue(
      createMockSummary(invoice, { overdueCount: 0 })
    );

    await renderWithQuery(<InvoicesScreen />);

    expect(await screen.findByTestId("invoice-total-limit")).toHaveTextContent(
      "Limite não informado"
    );
    expect(screen.getByTestId("invoice-used-limit")).toHaveTextContent(
      "R$ 600,00"
    );
    expect(screen.getByTestId("invoice-available-limit")).toHaveTextContent(
      "Disponível não calculado"
    );
    expect(screen.queryByTestId("invoice-limit-percent")).toBeNull();
    expect(screen.queryByTestId("invoice-limit-progress")).toBeNull();
    expect(screen.queryByTestId("invoice-limit-progressbar")).toBeNull();
    expect(screen.queryByTestId("invoice-over-limit")).toBeNull();
  });

  it("conceals the limit usage indicators, excess, and accessible values in privacy mode while keeping static rules", async () => {
    const invoice = createMockInvoice({
      limitAmount: 500,
      usedLimit: 600,
      availableLimit: -100,
    });
    mockListInvoices.mockResolvedValue([invoice]);
    mockGetInvoiceMonthSummary.mockResolvedValue(createMockSummary(invoice));
    mockUsePrivacy.mockReturnValue({ isHidden: true, toggle: jest.fn() });
    mockUseMoney.mockReturnValue(() => HIDDEN_MONEY);
    await renderWithQuery(<InvoicesScreen />);
    expect(
      await screen.findByTestId("invoice-month-pending")
    ).toHaveTextContent(HIDDEN_MONEY);
    expect(screen.getByTestId("invoice-total-limit")).toHaveTextContent(
      HIDDEN_MONEY
    );
    expect(screen.getByTestId("invoice-used-limit")).toHaveTextContent(
      HIDDEN_MONEY
    );
    expect(screen.getByTestId("invoice-available-limit")).toHaveTextContent(
      HIDDEN_MONEY
    );
    expect(screen.queryByTestId("invoice-limit-percent")).toBeNull();
    expect(screen.queryByTestId("invoice-limit-progress")).toBeNull();
    expect(screen.queryByTestId("invoice-limit-progressbar")).toBeNull();
    expect(screen.queryByTestId("invoice-over-limit")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByLabelText(/120%|100,00|500,00|600,00/)).toBeNull();
    expect(screen.getByText("Limite usado agora")).toBeTruthy();
    expect(
      screen.getByText("Inclui parcelas pendentes de todos os meses")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Pagamentos liberam limite na hora; estornar um pagamento volta a consumi-lo"
      )
    ).toBeTruthy();
    expect(
      screen.getByText("Receitas vinculadas não abatem o limite nem a fatura")
    ).toBeTruthy();
  });

  it("deletes a card from the edit modal without changing selection", async () => {
    const inv1 = createMockInvoice({ id: "inv-1", name: "Nubank" });
    const inv2 = createMockInvoice({ id: "inv-2", name: "Inter" });
    mockListInvoices.mockResolvedValue([inv1, inv2]);
    mockGetInvoiceMonthSummary.mockResolvedValue(createMockSummary(inv1));
    mockDeleteInvoice.mockResolvedValue(undefined);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(client, "invalidateQueries");
    await renderWithQuery(<InvoicesScreen />, client);

    await waitFor(() => {
      expect(screen.getByTestId("invoice-card-inv-1")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("invoice-edit-button"));
    expect(screen.getByTestId("invoice-name-input").props.value).toBe("Nubank");

    await fireEvent.press(screen.getByTestId("invoice-delete-button"));
    await fireEvent.press(screen.getByTestId("invoice-confirm-delete-button"));

    await waitFor(() => {
      expect(mockDeleteInvoice).toHaveBeenCalledWith(fakeDb, "inv-1");
    });
    await waitFor(() => expectFinanceInvalidated(invalidateSpy));
  });
});
