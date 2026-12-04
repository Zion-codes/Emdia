import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import {
  type Category,
  createTransaction,
  deleteTransaction,
  type Invoice,
  listCategories,
  listInvoices,
  listOwners,
  listTransactions,
  type Owner,
  registerInstallmentPayment,
  revertInstallmentPayment,
  revertInstallmentPaymentWithUndo,
  type TransactionListItem,
} from "../../../database";
import { queryKeys } from "../../../shared/query/queryKeys";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { TransactionsScreen } from "./TransactionsScreen";

jest.mock("../../../database", () => {
  const actual =
    jest.requireActual<typeof import("../../../database")>("../../../database");
  return {
    ...actual,
    listTransactions: jest.fn(),
    listCategories: jest.fn(),
    listOwners: jest.fn(),
    listInvoices: jest.fn(),
    createTransaction: jest.fn(),
    deleteTransaction: jest.fn(),
    registerInstallmentPayment: jest.fn(),
    revertInstallmentPayment: jest.fn(),
    revertInstallmentPaymentWithUndo: jest.fn(),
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

const mockListTransactions = jest.mocked(listTransactions);
const mockListCategories = jest.mocked(listCategories);
const mockListOwners = jest.mocked(listOwners);
const mockListInvoices = jest.mocked(listInvoices);
const mockCreateTransaction = jest.mocked(createTransaction);
const mockDeleteTransaction = jest.mocked(deleteTransaction);
const mockRegisterPayment = jest.mocked(registerInstallmentPayment);
const mockRevertPayment = jest.mocked(revertInstallmentPayment);
const mockRevertPaymentWithUndo = jest.mocked(revertInstallmentPaymentWithUndo);
const mockUseDatabase = jest.mocked(useDatabase);
const mockUseMoney = jest.mocked(useMoney);
const mockUsePrivacy = jest.mocked(usePrivacy);

const categories: Category[] = [
  {
    id: "cat-1",
    name: "Moradia",
    icon: "home",
    color: "#3B82F6",
    budget: null,
    transactionsCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

const owners: Owner[] = [
  {
    id: "owner-1",
    name: "Eu",
    isSelf: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

const invoices: Invoice[] = [
  {
    id: "inv-1",
    name: "Nubank",
    limitAmount: 5000,
    usedLimit: 0,
    availableLimit: 5000,
    monthTotal: 0,
    monthPaid: 0,
    monthPending: 0,
    color: null,
    closingDay: 10,
    dueDay: 17,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

function createItem(
  overrides: Partial<TransactionListItem> = {}
): TransactionListItem {
  return {
    installmentId: "inst-1",
    transactionId: "tx-1",
    name: "Aluguel",
    type: "EXPENSE",
    amount: 1200,
    paidAmount: 0,
    remainingAmount: 1200,
    number: 1,
    installmentsCount: 1,
    dueDate: "2026-11-10",
    paidAt: null,
    status: "PENDING",
    isOverdue: false,
    isProjected: false,
    categoryId: "cat-1",
    categoryName: "Moradia",
    ownerId: "owner-1",
    ownerName: "Eu",
    invoiceId: "inv-1",
    invoiceName: "Nubank",
    groupId: null,
    recurrence: false,
    active: true,
    notes: null,
    purchaseDate: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

async function renderScreen(): Promise<QueryClient> {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  await render(
    <QueryClientProvider client={queryClient}>
      <TransactionsScreen />
    </QueryClientProvider>
  );

  return queryClient;
}

describe("TransactionsScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListTransactions.mockReset();
    mockUseDatabase.mockReturnValue({} as SQLite.SQLiteDatabase);
    mockUseMoney.mockReturnValue((value: number) => `R$ ${value.toFixed(2)}`);
    mockUsePrivacy.mockReturnValue({ isHidden: false, toggle: jest.fn() });
    mockListCategories.mockResolvedValue(categories);
    mockListOwners.mockResolvedValue(owners);
    mockListInvoices.mockResolvedValue(invoices);
  });

  it("renders loading, error with retry, and empty state without filters", async () => {
    let rejectRequest!: (error: Error) => void;
    mockListTransactions
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectRequest = reject;
          })
      )
      .mockResolvedValueOnce([]);

    await renderScreen();

    expect(screen.getByTestId("transactions-loading")).toBeTruthy();

    await act(() => rejectRequest(new Error("Falha")));

    await waitFor(() => {
      expect(screen.getByTestId("transactions-error")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("transactions-retry-button"));

    await waitFor(() => {
      expect(screen.getByTestId("transactions-empty")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("transactions-empty-add-button"));
    expect(screen.getByTestId("transaction-form-modal")).toBeTruthy();
  });

  it("renders all status badges, privacy formatting, search, month and filter chips", async () => {
    mockUseMoney.mockReturnValue(() => "R$ ••••");
    mockListTransactions.mockResolvedValue([
      createItem({
        installmentId: "i-1",
        name: "Salário",
        type: "INCOME",
        status: "PAID",
        paidAmount: 5000,
        remainingAmount: 0,
      }),
      createItem({
        installmentId: "i-2",
        name: "Luz",
        isOverdue: true,
        categoryName: null,
        invoiceName: null,
      }),
      createItem({
        installmentId: "i-3",
        name: "Parcelado",
        paidAmount: 100,
        number: 2,
        installmentsCount: 6,
      }),
      createItem({
        installmentId: "i-4",
        name: "Assinatura",
        isProjected: true,
        recurrence: true,
      }),
      createItem({ installmentId: "i-5", name: "Mercado" }),
      createItem({
        installmentId: "i-6",
        name: "Receita prevista",
        isProjected: true,
        type: "INCOME",
      }),
    ]);

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByTestId("transactions-list")).toBeTruthy();
    });

    expect(screen.getAllByText(/R\$ ••••/).length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText("Pago")).toBeTruthy();
    expect(screen.getByText("Vencida")).toBeTruthy();
    expect(screen.getByText("Parcial")).toBeTruthy();
    expect(screen.getAllByText("Projetada")).toHaveLength(2);
    expect(
      screen.getByLabelText("Quitar Mercado").props.accessibilityRole
    ).toBe("button");
    expect(screen.getByText(/2\/6/)).toBeTruthy();
    expect(screen.getByText(/Recorrente/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId("prev-month-button"));
    await fireEvent.press(screen.getByTestId("next-month-button"));

    await fireEvent.changeText(
      screen.getByTestId("transactions-search-input"),
      "Luz"
    );
    await fireEvent.press(screen.getByTestId("transactions-search-clear"));

    expect(mockListTransactions).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ search: "Luz" })
    );
    expect(screen.queryByLabelText("Quitar Assinatura")).toBeNull();
    await fireEvent.press(screen.getByTestId("transactions-filters-button"));
    await fireEvent.press(screen.getByTestId("filter-type"));
    await fireEvent.press(screen.getByTestId("filter-type-INCOME"));
    await fireEvent.press(screen.getByTestId("filter-status"));
    await fireEvent.press(screen.getByTestId("filter-status-PAID"));
    await fireEvent.press(screen.getByTestId("filters-apply-button"));
    expect(mockListTransactions).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "INCOME", status: "PAID" })
    );
    await fireEvent.press(screen.getByLabelText("Remover filtro Receitas"));
    expect(mockListTransactions).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ type: undefined, status: "PAID" })
    );
    await fireEvent.press(screen.getByLabelText("Remover filtro Pagas"));
  });

  it("applies and clears filters and handles empty state with active criteria", async () => {
    mockListTransactions.mockResolvedValue([]);

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByTestId("transactions-empty")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("transactions-filters-button"));
    await fireEvent.press(screen.getByTestId("filter-category"));
    await fireEvent.press(screen.getByTestId("filter-category-cat-1"));
    await fireEvent.press(screen.getByTestId("filters-apply-button"));

    await waitFor(() => {
      expect(
        screen.getByTestId("transactions-empty-clear-button")
      ).toBeTruthy();
    });

    await fireEvent.press(
      screen.getByTestId("transactions-empty-clear-button")
    );

    await waitFor(() => {
      expect(screen.getByTestId("transactions-empty-add-button")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("transactions-filters-button"));
    await fireEvent.press(screen.getByTestId("filters-clear-button"));
  });

  it("updates active labels after catalog changes and removes criteria independently", async () => {
    mockListTransactions.mockResolvedValue([]);
    const client = await renderScreen();
    const open = () =>
      fireEvent.press(screen.getByTestId("transactions-filters-button"));
    const pick = async (field: string, id: string) => {
      await fireEvent.press(screen.getByTestId("filter-" + field));
      await fireEvent.press(screen.getByTestId("filter-" + field + "-" + id));
    };
    await open();
    await pick("type", "EXPENSE");
    await pick("status", "PENDING");
    await pick("category", "cat-1");
    await pick("owner", "owner-1");
    await pick("sort", "due_date");
    await fireEvent(
      screen.getByTestId("filter-include-overdue-switch"),
      "valueChange",
      true
    );
    await fireEvent.press(screen.getByTestId("filters-apply-button"));
    for (const label of [
      "Despesas",
      "Pendentes",
      "Moradia",
      "Você",
      "Vencimento",
      "Atrasadas anteriores",
    ]) {
      expect(screen.getByLabelText("Remover filtro " + label)).toBeTruthy();
    }
    await act(() => {
      client.setQueryData(queryKeys.owners.all(), [
        { ...owners[0], isSelf: false, name: "Ana" },
      ]);
      client.setQueryData(queryKeys.categories.all(), []);
    });
    expect(await screen.findByLabelText("Remover filtro Ana")).toBeTruthy();
    await open();
    await pick("sort", "name");
    await pick("type", "all");
    await pick("status", "all");
    await fireEvent.press(screen.getByTestId("filters-apply-button"));
    await act(() => {
      client.setQueryData(queryKeys.owners.all(), []);
    });
    await screen.findByLabelText("Remover filtro Responsável");
    for (const label of [
      "Nome",
      "Categoria",
      "Responsável",
      "Atrasadas anteriores",
    ]) {
      await fireEvent.press(screen.getByLabelText("Remover filtro " + label));
    }
    expect(screen.getByTestId("transactions-empty-add-button")).toBeTruthy();
  });

  it("orchestrates create, actions, payment, revert, edit and invalidates queries", async () => {
    const itemPending = createItem({
      installmentId: "inst-pending",
      transactionId: "tx-pending",
      name: "Internet",
      paidAmount: 20,
      remainingAmount: 80,
    });

    mockListTransactions.mockResolvedValue([itemPending]);
    mockCreateTransaction.mockResolvedValue({} as never);
    mockRegisterPayment.mockResolvedValue({} as never);
    mockRevertPayment.mockResolvedValue({} as never);
    mockRevertPaymentWithUndo.mockResolvedValue({
      installment: {} as never,
      receipt: {} as never,
    });
    mockDeleteTransaction.mockResolvedValue(undefined);

    const queryClient = await renderScreen();
    queryClient.setQueryData(queryKeys.invoices.byMonth("2026-11"), invoices);
    queryClient.setQueryData(queryKeys.invoices.byMonth("2026-12"), invoices);
    queryClient.setQueryData(
      queryKeys.invoiceSummary.detail("inv-1", "2026-11"),
      {}
    );
    queryClient.setQueryData(
      queryKeys.invoiceSummary.detail("inv-1", "2026-12"),
      {}
    );
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    await waitFor(() => {
      expect(screen.getByTestId("transaction-item-inst-pending")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("add-transaction-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Água"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "9000"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["transactions"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["monthly-summary"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["invoices"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["invoice-summary"],
      });
    });

    invalidateSpy.mockClear();
    await fireEvent.press(screen.getByTestId("transaction-item-inst-pending"));
    await fireEvent.press(screen.getByTestId("action-pay-button"));
    await fireEvent.press(screen.getByTestId("payment-submit-button"));

    await waitFor(() => {
      expect(mockRegisterPayment).toHaveBeenCalledTimes(1);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["invoices"] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["invoice-summary"],
    });
    for (const key of [
      queryKeys.invoices.byMonth("2026-11"),
      queryKeys.invoices.byMonth("2026-12"),
      queryKeys.invoiceSummary.detail("inv-1", "2026-11"),
      queryKeys.invoiceSummary.detail("inv-1", "2026-12"),
    ]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }

    queryClient.setQueryData(queryKeys.invoices.byMonth("2026-11"), invoices);
    queryClient.setQueryData(queryKeys.invoices.byMonth("2026-12"), invoices);
    queryClient.setQueryData(
      queryKeys.invoiceSummary.detail("inv-1", "2026-11"),
      {}
    );
    queryClient.setQueryData(
      queryKeys.invoiceSummary.detail("inv-1", "2026-12"),
      {}
    );
    invalidateSpy.mockClear();

    await fireEvent.press(screen.getByTestId("transaction-item-inst-pending"));
    await fireEvent.press(screen.getByTestId("action-revert-button"));
    await fireEvent.press(screen.getByTestId("payment-confirm-revert-button"));

    await waitFor(() => {
      expect(mockRevertPaymentWithUndo).toHaveBeenCalledTimes(1);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["invoices"] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["invoice-summary"],
    });
    for (const key of [
      queryKeys.invoices.byMonth("2026-11"),
      queryKeys.invoices.byMonth("2026-12"),
      queryKeys.invoiceSummary.detail("inv-1", "2026-11"),
      queryKeys.invoiceSummary.detail("inv-1", "2026-12"),
    ]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }

    await fireEvent.press(screen.getByTestId("transaction-item-inst-pending"));
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));

    await fireEvent.press(screen.getByTestId("transaction-item-inst-pending"));
    await fireEvent.press(screen.getByTestId("action-edit-button"));
    expect(screen.getByTestId("transaction-form-modal")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
  });

  it("renders back button and hides header create button when requested", async () => {
    mockListTransactions.mockResolvedValue([]);
    const onBack = jest.fn();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    await render(
      <QueryClientProvider client={queryClient}>
        <TransactionsScreen onBack={onBack} showCreateButton={false} />
      </QueryClientProvider>
    );

    expect(await screen.findByTestId("transactions-empty")).toBeTruthy();
    expect(screen.getByRole("header", { name: "Transações" })).toBeTruthy();
    expect(screen.queryByTestId("add-transaction-button")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
