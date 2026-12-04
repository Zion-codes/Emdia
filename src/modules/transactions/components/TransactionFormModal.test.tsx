import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import { Alert, ScrollView } from "react-native";
import {
  type Category,
  createTransaction,
  DatabaseError,
  getTransactionById,
  getTransactionDeletionSummary,
  type Invoice,
  type Owner,
  type TransactionListItem,
  updateTransaction,
} from "../../../database";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import * as sheets from "../../../shared/components/ModalSheet";
import { TransactionFormModal } from "./TransactionFormModal";

jest.mock("../../../database", () => {
  const actual =
    jest.requireActual<typeof import("../../../database")>("../../../database");
  return {
    ...actual,
    createTransaction: jest.fn(),
    getTransactionById: jest.fn(),
    getTransactionDeletionSummary: jest.fn(),
    updateTransaction: jest.fn(),
  };
});
let mockIsHidden = false;

jest.mock("../../../state/database", () => ({
  useDatabase: jest.fn(),
}));
const mockShowSuccess = jest.fn();
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));
jest.mock("../../../state/privacy", () => ({
  useMoney: jest.fn(),
  usePrivacy: () => ({ isHidden: mockIsHidden }),
}));

const mockCreateTransaction = jest.mocked(createTransaction);
const mockGetTransactionById = jest.mocked(getTransactionById);
const mockGetTransactionDeletionSummary = jest.mocked(
  getTransactionDeletionSummary
);
const mockUpdateTransaction = jest.mocked(updateTransaction);
const mockUseDatabase = jest.mocked(useDatabase);
const mockUseMoney = jest.mocked(useMoney);

async function layoutField(
  testID: string,
  y: number,
  parentDepth = 1
): Promise<void> {
  let fieldGroup = screen.getByTestId(testID);
  for (let depth = 0; depth < parentDepth; depth += 1) {
    if (!fieldGroup.parent)
      throw new Error(`Missing field group for ${testID}`);
    fieldGroup = fieldGroup.parent;
  }
  if (!fieldGroup) throw new Error(`Missing field group for ${testID}`);
  await fireEvent.layout(fieldGroup, { x: 0, y, width: 320, height: 80 });
}

const categories: Category[] = [
  {
    id: "cat-1",
    name: "Moradia",
    icon: "home",
    color: "#3B82F6",
    budget: null,
    transactionsCount: 0,
    budgetsEndingCount: 0,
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
  {
    id: "owner-2",
    name: "Maria",
    isSelf: false,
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

function createEditingItem(
  overrides: Partial<TransactionListItem> = {}
): TransactionListItem {
  return {
    installmentId: "inst-1",
    transactionId: "tx-1",
    name: "Internet",
    type: "EXPENSE",
    amount: 120,
    paidAmount: 0,
    remainingAmount: 120,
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
    recurrence: true,
    active: true,
    notes: "Fibra",
    purchaseDate: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("TransactionFormModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseDatabase.mockReturnValue({} as SQLite.SQLiteDatabase);
    mockUseMoney.mockReturnValue((value: number) => `R$ ${value.toFixed(2)}`);
    mockGetTransactionDeletionSummary.mockResolvedValue({
      paidInstallments: 2,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 2,
      totalInstallments: 4,
    });
    mockGetTransactionById.mockResolvedValue({
      amount: 120,
      installmentsCount: 1,
      installments: [
        { status: "PAID", amount: 30, paidAmount: 30, dueDate: "2026-01-10" },
        { status: "PAID", amount: 30, paidAmount: 30, dueDate: "2026-02-10" },
        { status: "PENDING", amount: 30, paidAmount: 0, dueDate: "2026-03-10" },
      ],
    } as never);
  });

  it("asks before closing a changed edit and preserves it when editing continues", async () => {
    const close = jest.fn();
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={close}
        onSuccess={jest.fn()}
        editingItem={createEditingItem()}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    expect(screen.getByTestId("tx-form-name-input")).toHaveStyle({
      borderColor: "#7A8499",
    });
    expect(screen.getByTestId("tx-form-notes-input")).toHaveStyle({
      borderColor: "#7A8499",
    });
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Internet nova"
    );
    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    expect(alertSpy).toHaveBeenCalledWith(
      "Descartar alterações?",
      "As alterações não salvas serão perdidas.",
      expect.arrayContaining([
        expect.objectContaining({
          text: "Continuar editando",
          style: "cancel",
        }),
        expect.objectContaining({ text: "Descartar", style: "destructive" }),
      ]),
      expect.objectContaining({ cancelable: true })
    );
    const buttons = alertSpy.mock.calls[0][2];
    buttons?.[0]?.onPress?.();
    expect(close).not.toHaveBeenCalled();
    alertSpy.mock.calls[0][3]?.onDismiss?.();
    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    expect(alertSpy).toHaveBeenCalledTimes(2);
    alertSpy.mock.calls[1][2]?.[0]?.onPress?.();
    expect(screen.getByDisplayValue("Internet nova")).toBeTruthy();
    alertSpy.mockRestore();
  });

  it("closes a clean edit directly and skips the discard alert", async () => {
    const close = jest.fn();
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={close}
        onSuccess={jest.fn()}
        editingItem={createEditingItem()}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(close).toHaveBeenCalledTimes(1);
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it("skips confirmation when restored to the initial name", async () => {
    const close = jest.fn();
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={close}
        onSuccess={jest.fn()}
        editingItem={createEditingItem()}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    const nameInput = screen.getByTestId("tx-form-name-input");
    await fireEvent.changeText(nameInput, "Internet temporária");
    await fireEvent.changeText(nameInput, "Internet");
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(close).toHaveBeenCalledTimes(1);
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it("counts recurrence scope changes as unsaved edits", async () => {
    const close = jest.fn();
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={close}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    await fireEvent.press(screen.getByTestId("tx-form-scope-all"));
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    const discard = alertSpy.mock.calls[0][2]?.find(
      (button) => button.text === "Descartar"
    );
    discard?.onPress?.();
    expect(close).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  it("keeps a value typed before async hydration finishes", async () => {
    let resolveTransaction!: (value: never) => void;
    mockGetTransactionById.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveTransaction = resolve as never;
      })
    );
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: false })}
        categories={categories}
        owners={owners}
        invoices={[]}
      />
    );

    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "99900"
    );
    await fireEvent.press(screen.getByTestId("tx-form-due-date"));
    const datePicker = screen.getByTestId("native-date-time-picker");
    await fireEvent(
      datePicker,
      "onChange",
      { type: "set", nativeEvent: {} },
      new Date(2026, 4, 25)
    );
    const typedDateText = screen.getByTestId("tx-form-due-date").props
      .accessibilityValue.text as string;
    await act(async () => {
      resolveTransaction({
        amount: 300,
        installmentsCount: 1,
        installments: [
          {
            status: "PENDING",
            amount: 300,
            paidAmount: 0,
            dueDate: "2026-03-10",
          },
        ],
      } as never);
    });
    expect(screen.getByTestId("tx-form-amount-input")).toHaveDisplayValue(
      "999,00"
    );
    expect(
      screen.getByTestId("tx-form-due-date").props.accessibilityValue.text
    ).toBe(typedDateText);
    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    expect(alertSpy).toHaveBeenCalledTimes(1);
    alertSpy.mockRestore();
  });

  it("updates the untouched async baseline without creating a false dirty state", async () => {
    let resolveTransaction!: (value: never) => void;
    mockGetTransactionById.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveTransaction = resolve as never;
      })
    );
    const close = jest.fn();
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={close}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: false })}
        categories={categories}
        owners={owners}
        invoices={[]}
      />
    );

    await act(async () => {
      resolveTransaction({
        amount: 300,
        installmentsCount: 1,
        installments: [
          {
            status: "PENDING",
            amount: 300,
            paidAmount: 0,
            dueDate: "2026-03-10",
          },
        ],
      } as never);
    });
    expect(screen.getByTestId("tx-form-amount-input")).toHaveDisplayValue(
      "300,00"
    );
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(close).toHaveBeenCalledTimes(1);
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it("blocks discard while saving and closes directly after success", async () => {
    let resolveCreate!: (value: never) => void;
    mockCreateTransaction.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreate = resolve as never;
      })
    );
    const close = jest.fn();
    const success = jest.fn();
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={close}
        onSuccess={success}
        editingItem={null}
        categories={categories}
        owners={owners}
        invoices={[]}
      />
    );

    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Conta"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "10000"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await fireEvent.press(screen.getByTestId("tx-form-close"));
    expect(close).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();

    await act(async () => {
      resolveCreate({} as never);
    });
    await waitFor(() => {
      expect(success).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    });
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it("records field positions and follows the visual order across wizard steps", async () => {
    const frames: FrameRequestCallback[] = [];
    const frameSpy = jest
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((callback) => {
        frames.push(callback);
        return frames.length;
      });
    const scrollSpy = jest
      .spyOn(ScrollView.prototype, "scrollTo")
      .mockImplementation(() => undefined);
    const flushFrame = async (): Promise<void> => {
      const frame = frames.shift();
      if (frame) {
        await act(async () => {
          frame(0);
        });
      }
    };
    const ownersWithEmptyOption = [
      ...owners,
      { ...owners[0], id: "", name: "Sem responsável", isSelf: false },
    ];
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={null}
        categories={categories}
        owners={ownersWithEmptyOption}
        invoices={[]}
      />
    );

    await layoutField("tx-form-name-input", 40);
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await flushFrame();
    await layoutField("tx-form-name-input", 40);
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Conta"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));

    await layoutField("tx-form-installments-input", 180);
    await layoutField("tx-form-amount-input", 240, 3);
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "0"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await flushFrame();
    expect(screen.getByTestId("tx-form-installments-error")).toBeTruthy();
    expect(screen.getByTestId("tx-form-amount-error")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "1"
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "10000"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await layoutField("tx-form-owner", 320, 2);
    await fireEvent.press(screen.getByTestId("tx-form-owner"));
    await fireEvent.press(screen.getByTestId("tx-form-owner-all"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await flushFrame();

    expect(screen.getByTestId("tx-form-owner-error")).toBeTruthy();
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(scrollSpy).toHaveBeenCalledWith({ y: 24, animated: true });
    expect(scrollSpy).toHaveBeenCalledWith({ y: 164, animated: true });
    expect(scrollSpy).toHaveBeenCalledWith({ y: 304, animated: true });
    scrollSpy.mockRestore();
    frameSpy.mockRestore();
  });

  it("cancels a focus frame when the request closes the form", async () => {
    let queuedFrame: FrameRequestCallback | null = null;
    const requestFrame = jest
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((callback) => {
        queuedFrame = callback;
        return 47;
      });
    const cancelFrame = jest
      .spyOn(globalThis, "cancelAnimationFrame")
      .mockImplementation(() => undefined);
    const close = jest.fn();
    await render(
      <TransactionFormModal
        visible
        onClose={close}
        onSuccess={jest.fn()}
        editingItem={null}
        categories={categories}
        owners={owners}
        invoices={[]}
      />
    );

    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(queuedFrame).not.toBeNull();
    await fireEvent.press(screen.getByTestId("tx-form-close"));
    expect(close).toHaveBeenCalledTimes(1);
    expect(cancelFrame).toHaveBeenCalledWith(47);
    const runQueuedFrame = queuedFrame as FrameRequestCallback | null;
    runQueuedFrame?.(0);
    requestFrame.mockRestore();
    cancelFrame.mockRestore();
  });

  it("validates required fields and invalid numbers", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={null}
        categories={categories}
        owners={[]}
        invoices={[]}
      />
    );

    expect(screen.queryByTestId("tx-form-invoice-section")).toBeNull();

    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(screen.getByText("Informe o nome do lançamento.")).toBeTruthy();
    expect(screen.getByTestId("tx-form-name-error").props.nativeID).toBe(
      "tx-form-name-error"
    );
    expect(
      screen.getByTestId("tx-form-name-input").props.accessibilityHint
    ).toBe("Informe o nome do lançamento.");

    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Aluguel"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "1200"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    expect(screen.getByText("Selecione um responsável.")).toBeTruthy();
    expect(screen.getByTestId("tx-form-owner-error").props.nativeID).toBe(
      "tx-form-owner-error"
    );
    expect(mockCreateTransaction).not.toHaveBeenCalled();
  });

  it("validates amount and installments and enforces mutual exclusion with recurrence", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={null}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Notebook"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(screen.getByTestId("tx-form-amount-input"), "");
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(screen.getByText(/Use até duas casas decimais/)).toBeTruthy();
    expect(screen.getByTestId("tx-form-amount-error").props.nativeID).toBe(
      "tx-form-amount-error"
    );

    await fireEvent.changeText(screen.getByTestId("tx-form-amount-input"), "0");
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(
      screen.getByText("Informe um valor válido maior que zero.")
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "abc"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(screen.getByText(/Use até duas casas decimais/)).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "100000"
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      ""
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "0"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(screen.getByText("Informe entre 1 e 360 parcelas.")).toBeTruthy();

    await fireEvent(
      screen.getByTestId("tx-form-recurrence-switch"),
      "valueChange",
      true
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "3"
    );
    expect(screen.getByTestId("tx-form-installment-options")).toBeTruthy();
    expect(
      screen.getByText("Indisponível para lançamentos parcelados.")
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId("tx-form-remainder-first"));
    await fireEvent.press(screen.getByTestId("tx-form-remainder-last"));
    await fireEvent.press(screen.getByTestId("tx-form-amount-mode-per"));
    await fireEvent.press(screen.getByTestId("tx-form-amount-mode-total"));

    mockCreateTransaction.mockResolvedValueOnce({} as never);
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => {
      expect(mockCreateTransaction).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          installmentsCount: 3,
          recurrence: false,
        })
      );
    });
  });

  it("creates transaction and handles duplicate conflict confirmation", async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();

    const sheet = jest.spyOn(sheets, "ModalSheet");
    const dismiss = (): void =>
      sheet.mock.calls
        .findLast(([props]) => props.testID === "transaction-form-modal")?.[0]
        .onDismiss?.();
    mockCreateTransaction
      .mockRejectedValueOnce(
        new DatabaseError("CONFLICT", "Lançamento duplicado detectado.")
      )
      .mockResolvedValueOnce({} as never);

    await render(
      <TransactionFormModal
        visible
        onClose={onClose}
        onSuccess={onSuccess}
        editingItem={null}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    dismiss();
    expect(mockShowSuccess).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("tx-form-type-income"));
    await fireEvent.press(screen.getByTestId("tx-form-type-expense"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Mercado"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "250.50"
    );
    await fireEvent.press(screen.getByTestId("tx-form-invoice"));
    await fireEvent.press(screen.getByTestId("tx-form-invoice-inv-1"));
    await fireEvent.press(screen.getByTestId("tx-form-invoice"));
    await fireEvent.press(screen.getByTestId("tx-form-invoice-all"));
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-owner"));
    await fireEvent.press(screen.getByTestId("tx-form-owner-owner-2"));
    await fireEvent.press(screen.getByTestId("tx-form-category"));
    await fireEvent.press(screen.getByTestId("tx-form-category-cat-1"));
    await fireEvent.press(screen.getByTestId("tx-form-category"));
    await fireEvent.press(screen.getByTestId("tx-form-category-all"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-notes-input"),
      "Compra mensal"
    );

    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() => {
      expect(
        screen.getByTestId("tx-form-confirm-duplicate-button")
      ).toBeTruthy();
    });

    await fireEvent.press(
      screen.getByTestId("tx-form-confirm-duplicate-button")
    );

    await waitFor(() => {
      expect(mockCreateTransaction).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          name: "Mercado",
          type: "EXPENSE",
          amount: 250.5,
          ownerId: "owner-2",
          categoryId: null,
          invoiceId: null,
          notes: "Compra mensal",
          allowDuplicate: true,
        })
      );
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    dismiss();
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Lançamento criado",
    });
    sheet.mockRestore();
  });

  it("repassa o tipo Entrada selecionado na criação e na confirmação de duplicata", async () => {
    mockCreateTransaction
      .mockRejectedValueOnce(
        new DatabaseError("CONFLICT", "Lançamento duplicado detectado.")
      )
      .mockResolvedValueOnce({} as never);

    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={null}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    await fireEvent.press(screen.getByTestId("tx-form-type-income"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Reembolso"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "80"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-owner"));
    await fireEvent.press(screen.getByTestId("tx-form-owner-owner-2"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await fireEvent.press(
      await screen.findByTestId("tx-form-confirm-duplicate-button")
    );

    await waitFor(() => expect(mockCreateTransaction).toHaveBeenCalledTimes(2));
    expect(mockCreateTransaction.mock.calls.map(([, input]) => input)).toEqual([
      expect.objectContaining({ type: "INCOME", allowDuplicate: false }),
      expect.objectContaining({ type: "INCOME", allowDuplicate: true }),
    ]);
  });

  it("edits transaction metadata and displays generic error on failure", async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();

    mockUpdateTransaction
      .mockRejectedValueOnce(new Error("Falha ao atualizar"))
      .mockResolvedValueOnce({} as never);

    const { rerender } = await render(
      <TransactionFormModal
        visible={false}
        onClose={onClose}
        onSuccess={onSuccess}
        editingItem={null}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    await rerender(
      <TransactionFormModal
        visible
        onClose={onClose}
        onSuccess={onSuccess}
        editingItem={createEditingItem({ notes: null })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );

    await fireEvent.changeText(screen.getByTestId("tx-form-name-input"), "   ");
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    expect(screen.getByText("Informe o nome do lançamento.")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Internet Fibra"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível salvar o lançamento.")
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() => {
      expect(mockUpdateTransaction).toHaveBeenCalledWith(
        expect.anything(),
        "tx-1",
        {
          name: "Internet Fibra",
          type: undefined,
          categoryId: undefined,
          ownerId: undefined,
          invoiceId: undefined,
          recurrence: undefined,
          notes: undefined,
          amount: undefined,
          dueDate: undefined,
          installmentsCount: undefined,
          recurrenceScope: "this",
          occurrenceNumber: 1,
        }
      );
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    await rerender(
      <TransactionFormModal
        visible={false}
        onClose={onClose}
        onSuccess={onSuccess}
        editingItem={null}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await rerender(
      <TransactionFormModal
        visible
        onClose={onClose}
        onSuccess={onSuccess}
        editingItem={createEditingItem({
          installmentsCount: 3,
          recurrence: false,
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => {
      expect(mockUpdateTransaction).toHaveBeenLastCalledWith(
        expect.anything(),
        "tx-1",
        expect.objectContaining({
          recurrence: false,
        })
      );
    });

    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("shows recurring scope choices and a before-save summary", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    expect(screen.getByText("Só esta")).toBeTruthy();
    expect(screen.getByText("Esta e as próximas")).toBeTruthy();
    expect(screen.getByText("Todas")).toBeTruthy();
    expect(screen.getByTestId("tx-form-edit-summary")).toBeTruthy();
    expect(
      screen.getByText(
        "Ocorrências pagas ou parcialmente pagas serão mantidas."
      )
    ).toBeTruthy();
    await fireEvent.press(screen.getByText("Esta e as próximas"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "150,00"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() =>
      expect(mockUpdateTransaction).toHaveBeenCalledWith(
        expect.anything(),
        "tx-1",
        expect.objectContaining({
          recurrenceScope: "this_and_future",
          occurrenceNumber: 1,
        })
      )
    );
  });

  it("keeps the typed amount visible and saves it with privacy mode on", async () => {
    mockIsHidden = true;
    try {
      await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={createEditingItem({ recurrence: false })}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );
      const input = screen.getByTestId("tx-form-amount-input");
      await fireEvent.changeText(input, "123456");
      expect(input.props.secureTextEntry).toBeUndefined();
      expect(input).toHaveDisplayValue("1.234,56");
      expect(screen.getByText(/Valor: R\$\s1\.234,56/)).toBeTruthy();
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await waitFor(() =>
        expect(mockUpdateTransaction).toHaveBeenCalledWith(
          expect.anything(),
          "tx-1",
          expect.objectContaining({ amount: 1234.56 })
        )
      );
    } finally {
      mockIsHidden = false;
    }
  });

  it("disables protected edit fields and explains why for paid and split entries", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: false, status: "PAID" })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    expect(screen.getByTestId("tx-form-amount-input").props.editable).toBe(
      false
    );
    expect(
      screen.getByTestId("tx-form-due-date").props.accessibilityState?.disabled
    ).toBe(true);
    expect(
      screen.getByText("Estorne o pagamento para alterar valor ou data.")
    ).toBeTruthy();

    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({
          groupId: "group-1",
          recurrence: false,
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    expect(screen.getByTestId("tx-form-amount-input").props.editable).toBe(
      false
    );
    expect(
      screen.getByText(
        "Valor, data e parcelas não podem ser alterados em lançamentos divididos entre responsáveis."
      )
    ).toBeTruthy();
  });

  it("falls back to the selected payment when summary loading fails", async () => {
    mockGetTransactionDeletionSummary.mockRejectedValueOnce(
      new Error("offline")
    );
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({
          recurrence: false,
          installmentsCount: 2,
          status: "PAID",
          paidAmount: 60,
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(screen.getByText(/1 parcela paga mantida/)).toBeTruthy()
    );
  });

  it("shows the singular recurring summary", async () => {
    mockGetTransactionDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 1,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 1,
      totalInstallments: 2,
    });
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(screen.getByText(/1 ocorrência paga mantida/)).toBeTruthy()
    );
  });

  it("explains the minimum installments and the recurring reason", async () => {
    mockGetTransactionById.mockResolvedValue({
      amount: 120,
      installmentsCount: 4,
      installments: [],
    } as never);
    const view = await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({
          recurrence: false,
          installmentsCount: 4,
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(screen.getByText("2 parcelas já pagas: mínimo 3.")).toBeTruthy()
    );
    await view.unmount();

    mockGetTransactionDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 1,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 1,
      totalInstallments: 2,
    });
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({
          recurrence: false,
          installmentsCount: 4,
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(screen.getByText("1 parcela já paga: mínimo 2.")).toBeTruthy()
    );
  });

  it("shows why recurring entries have no installments", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    expect(
      screen.getByText(/Lançamentos recorrentes não têm parcelas/)
    ).toBeTruthy();
  });

  it("keeps defaults when the transaction is missing or has no open installment", async () => {
    mockGetTransactionById.mockResolvedValueOnce(null);
    const view = await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: false })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(mockGetTransactionById).toHaveBeenCalledTimes(1)
    );
    await view.unmount();

    mockGetTransactionById.mockResolvedValueOnce({
      amount: 60,
      installmentsCount: 1,
      installments: [
        { status: "PAID", amount: 60, paidAmount: 60, dueDate: "2026-01-10" },
      ],
    } as never);
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: false })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(mockGetTransactionById).toHaveBeenCalledTimes(2)
    );
  });

  it("ignores late loads after unmount and non-paid load failures", async () => {
    let resolveSummary: (value: never) => void = () => undefined;
    mockGetTransactionDeletionSummary.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSummary = resolve as never;
      })
    );
    const view = await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: false })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await view.unmount();
    resolveSummary({
      paidInstallments: 1,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 1,
      totalInstallments: 2,
    } as never);

    mockGetTransactionDeletionSummary.mockRejectedValueOnce(new Error("x"));
    const partialErrorRender = await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({
          recurrence: true,
          status: "PENDING",
          paidAmount: 40,
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(
        screen.getByText(
          "Ocorrências pagas ou parcialmente pagas serão mantidas."
        )
      ).toBeTruthy()
    );
    await partialErrorRender.unmount();

    mockGetTransactionDeletionSummary.mockRejectedValueOnce(new Error("x"));
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({
          recurrence: false,
          status: "PENDING",
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(mockGetTransactionDeletionSummary).toHaveBeenCalledTimes(3)
    );
  });

  it("sends only changed values and scope when only metadata changes on recurring", async () => {
    mockGetTransactionDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 0,
      partiallyPaidInstallments: 1,
      unpaidInstallments: 1,
      totalInstallments: 2,
    });
    const view = await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true, number: 2 })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await waitFor(() =>
      expect(
        screen.getByText(
          "Ocorrências pagas ou parcialmente pagas serão mantidas."
        )
      ).toBeTruthy()
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-name-input"),
      "Internet nova"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
    const input = mockUpdateTransaction.mock.calls[0][2];
    expect(input).toEqual({
      name: "Internet nova",
      type: undefined,
      categoryId: undefined,
      ownerId: undefined,
      invoiceId: undefined,
      recurrence: undefined,
      notes: undefined,
      amount: undefined,
      dueDate: undefined,
      installmentsCount: undefined,
      recurrenceScope: "this",
      occurrenceNumber: 2,
    });
    await view.unmount();

    // Alterar só categoria (para Sem categoria) ou só responsável também envia o escopo selecionado
    mockUpdateTransaction.mockClear();
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true, number: 3 })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await fireEvent.press(screen.getByTestId("tx-form-scope-all"));
    expect(
      screen.getByTestId("tx-form-scope-all").props.accessibilityState?.selected
    ).toBe(true);
    await fireEvent.press(screen.getByTestId("tx-form-category"));
    await fireEvent.press(screen.getByText("Sem categoria"));
    await fireEvent.press(screen.getByTestId("tx-form-owner"));
    await fireEvent.press(screen.getByText("Maria"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
    expect(mockUpdateTransaction.mock.calls[0][2]).toEqual({
      name: undefined,
      type: undefined,
      categoryId: null,
      ownerId: "owner-2",
      invoiceId: undefined,
      recurrence: undefined,
      notes: undefined,
      amount: undefined,
      dueDate: undefined,
      installmentsCount: undefined,
      recurrenceScope: "all",
      occurrenceNumber: 3,
    });

    // Alterar apenas observações em recorrente não exige nem envia escopo
    mockUpdateTransaction.mockClear();
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-notes-input"),
      "Nova obs"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
    expect(
      mockUpdateTransaction.mock.calls[0][2].recurrenceScope
    ).toBeUndefined();
    expect(mockUpdateTransaction.mock.calls[0][2].notes).toBe("Nova obs");
  });

  it("locks values of projected occurrences with a reason and blocks saving", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: true, isProjected: true })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    expect(screen.getByTestId("tx-form-amount-input").props.editable).toBe(
      false
    );
    expect(
      screen.getByText(
        "Ocorrência futura ainda não gerada: edite uma ocorrência já gerada"
      )
    ).toBeTruthy();
    expect(screen.queryByText("Só esta")).toBeNull();

    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    expect(screen.getByTestId("tx-form-error")).toHaveTextContent(
      "Ocorrência futura ainda não gerada: edite uma ocorrência já gerada"
    );
    expect(mockUpdateTransaction).not.toHaveBeenCalled();
  });

  it("sends changed amount and count for a non-recurring purchase without scope", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({
          recurrence: false,
          installmentsCount: 4,
        })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "6"
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
    const input = mockUpdateTransaction.mock.calls[0][2];
    expect(input.installmentsCount).toBe(6);
    expect(input.recurrenceScope).toBeUndefined();
    expect(input.occurrenceNumber).toBeUndefined();
  });

  it("sends the new due date when it changes", async () => {
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={createEditingItem({ recurrence: false })}
        categories={categories}
        owners={owners}
        invoices={invoices}
      />
    );
    await fireEvent.press(screen.getByTestId("tx-form-due-date"));
    await fireEvent(
      screen.getByTestId("native-date-time-picker"),
      "onChange",
      { type: "set", nativeEvent: {} },
      new Date(2026, 11, 25)
    );
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
    expect(mockUpdateTransaction.mock.calls[0][2].dueDate).toBe("2026-12-25");
  });

  describe("data da compra em cartão com fechamento", () => {
    const cardInvoices: Invoice[] = [
      {
        ...invoices[0],
        id: "card-cycle",
        name: "Fecha 25",
        closingDay: 25,
        dueDay: 5,
      },
      {
        ...invoices[0],
        id: "card-plain",
        name: "Sem fechamento",
        closingDay: null,
        dueDay: 12,
      },
      {
        ...invoices[0],
        id: "card-cycle-2",
        name: "Fecha 10",
        closingDay: 10,
        dueDay: 17,
      },
    ];

    async function renderCreate(): Promise<void> {
      await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={null}
          categories={categories}
          owners={owners}
          invoices={cardInvoices}
        />
      );
      await fireEvent.changeText(
        screen.getByTestId("tx-form-name-input"),
        "Mercado"
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    }

    async function pickDate(date: Date): Promise<void> {
      await fireEvent.press(screen.getByTestId("tx-form-due-date"));
      await fireEvent(
        screen.getByTestId("native-date-time-picker"),
        "onChange",
        { type: "set", nativeEvent: {} },
        date
      );
    }

    it("mantém o rótulo e não mostra texto auxiliar sem cartão", async () => {
      await renderCreate();

      expect(screen.getByText("Primeiro vencimento")).toBeTruthy();
      expect(screen.queryByTestId("tx-form-due-date-helper")).toBeNull();
    });

    it("troca o rótulo e calcula ao vivo a fatura da 1ª parcela", async () => {
      await renderCreate();
      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-cycle"));

      expect(screen.getByText("Data da compra")).toBeTruthy();
      expect(screen.queryByText("Primeiro vencimento")).toBeNull();

      await pickDate(new Date(2026, 10, 28));
      expect(
        screen.getByText("1ª parcela na fatura que vence em 05/01/2027")
      ).toBeTruthy();

      await pickDate(new Date(2026, 10, 20));
      expect(
        screen.getByText("1ª parcela na fatura que vence em 05/12")
      ).toBeTruthy();
    });

    it("não quebra quando a fatura da data escolhida não é calculável", async () => {
      await renderCreate();
      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-cycle"));
      await pickDate(new Date(9999, 11, 30));

      expect(
        screen.getByText("Não foi possível calcular a fatura para esta data.")
      ).toBeTruthy();
    });

    it("explica que, sem dia de fechamento, a data é o vencimento", async () => {
      await renderCreate();
      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-plain"));

      expect(screen.getByText("Primeiro vencimento")).toBeTruthy();
      expect(
        screen.getByText(
          "Este cartão não tem dia de fechamento: a data informada é o vencimento da 1ª parcela."
        )
      ).toBeTruthy();
    });

    it("volta ao vencimento em lançamentos recorrentes no cartão", async () => {
      await renderCreate();
      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-cycle"));
      await fireEvent(
        screen.getByTestId("tx-form-recurrence-switch"),
        "valueChange",
        true
      );

      expect(screen.getByText("Primeiro vencimento")).toBeTruthy();
      expect(
        screen.getByText(
          "Em lançamentos recorrentes, a data informada é o vencimento."
        )
      ).toBeTruthy();
    });

    it("envia a data da compra ao criar", async () => {
      mockCreateTransaction.mockResolvedValue({} as never);
      await renderCreate();
      await fireEvent.changeText(
        screen.getByTestId("tx-form-amount-input"),
        "10000"
      );
      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-cycle"));
      await pickDate(new Date(2026, 10, 28));
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));

      await waitFor(() =>
        expect(mockCreateTransaction).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({
            invoiceId: "card-cycle",
            dueDate: "2026-11-28",
          })
        )
      );
    });

    it("edição mostra a data da compra guardada e só envia a data se mudar", async () => {
      await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={createEditingItem({
            recurrence: false,
            invoiceId: "card-cycle",
            invoiceName: "Fecha 25",
            dueDate: "2027-01-05",
            purchaseDate: "2026-11-28",
          })}
          categories={categories}
          owners={owners}
          invoices={cardInvoices}
        />
      );
      await waitFor(() => expect(mockGetTransactionById).toHaveBeenCalled());

      expect(screen.getByText("Data da compra")).toBeTruthy();
      expect(
        screen.getByText("1ª parcela na fatura que vence em 05/01/2027")
      ).toBeTruthy();

      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
      expect(mockUpdateTransaction.mock.calls[0][2].dueDate).toBeUndefined();

      mockUpdateTransaction.mockClear();
      await pickDate(new Date(2026, 10, 20));
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
      expect(mockUpdateTransaction.mock.calls[0][2].dueDate).toBe("2026-11-20");
    });

    it("ao trocar entre compra e vencimento na edição, mostra a data do novo modo", async () => {
      await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={createEditingItem({
            recurrence: false,
            invoiceId: "card-cycle",
            invoiceName: "Fecha 25",
            dueDate: "2027-01-05",
            purchaseDate: "2026-11-28",
          })}
          categories={categories}
          owners={owners}
          invoices={cardInvoices}
        />
      );
      await waitFor(() => expect(mockGetTransactionById).toHaveBeenCalled());

      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-plain"));
      expect(screen.getByText("Primeiro vencimento")).toBeTruthy();

      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
      expect(mockUpdateTransaction.mock.calls[0][2]).toMatchObject({
        invoiceId: "card-plain",
        dueDate: undefined,
      });

      mockUpdateTransaction.mockClear();
      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-cycle"));
      expect(screen.getByText("Data da compra")).toBeTruthy();
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
      expect(mockUpdateTransaction.mock.calls[0][2].dueDate).toBeUndefined();
    });

    it("lançamento antigo no cartão mantém a data como vencimento até trocar de cartão", async () => {
      await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={createEditingItem({
            recurrence: false,
            invoiceId: "card-cycle",
            invoiceName: "Fecha 25",
            dueDate: "2027-01-05",
            purchaseDate: null,
          })}
          categories={categories}
          owners={owners}
          invoices={cardInvoices}
        />
      );
      await waitFor(() => expect(mockGetTransactionById).toHaveBeenCalled());

      expect(screen.getByText("Primeiro vencimento")).toBeTruthy();
      expect(
        screen.getByText(
          "Lançamento criado antes do uso do fechamento: a data informada é o vencimento da 1ª parcela em aberto."
        )
      ).toBeTruthy();

      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-cycle-2"));
      expect(screen.getByText("Data da compra")).toBeTruthy();

      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card-cycle"));
      expect(screen.getByText("Primeiro vencimento")).toBeTruthy();
    });
  });

  describe("guarda de troca de tipo na edição (ZIO-43)", () => {
    it("não exibe o texto auxiliar de tipo na criação", async () => {
      await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={null}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );
      expect(screen.queryByTestId("tx-form-type-edit-hint")).toBeNull();
    });

    it("exibe o texto auxiliar apenas na edição e mantém o seletor habilitado", async () => {
      await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={createEditingItem({
            recurrence: false,
            invoiceId: null,
            invoiceName: null,
          })}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );
      await waitFor(() => expect(mockGetTransactionById).toHaveBeenCalled());

      const hint = screen.getByTestId("tx-form-type-edit-hint");
      expect(hint.props.children).toBe(
        "Para alterar o tipo, estorne todos os pagamentos e salve a desvinculação da fatura antes."
      );
      expect(hint.props.accessibilityRole).toBe("text");
      expect(hint.props.accessible).toBe(true);
      expect(
        screen.getByTestId("tx-form-type-expense").props.accessibilityState
      ).toEqual({ selected: true });
      expect(
        screen.getByTestId("tx-form-type-income").props.accessibilityState
      ).toEqual({ selected: false });
      expect(screen.getByText("Saída")).toBeTruthy();
      expect(screen.getByText("Entrada")).toBeTruthy();
    });

    it("exibe alertas acessíveis para os dois conflitos sem fechar o modal nem perder os campos", async () => {
      const paymentMessage =
        "Estorne todos os pagamentos deste lançamento antes de alterar o tipo.";
      const invoiceMessage =
        "Não é possível alterar o tipo de um lançamento vinculado a uma fatura. Salve a desvinculação antes de alterar o tipo.";

      mockUpdateTransaction
        .mockRejectedValueOnce(new DatabaseError("CONFLICT", paymentMessage))
        .mockRejectedValueOnce(new DatabaseError("CONFLICT", invoiceMessage));

      const onClose = jest.fn();
      const onSuccess = jest.fn();

      await render(
        <TransactionFormModal
          visible
          onClose={onClose}
          onSuccess={onSuccess}
          editingItem={createEditingItem({
            recurrence: false,
            name: "Conta Original",
            amount: 120,
            notes: "Nota inicial",
          })}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );
      await waitFor(() => expect(mockGetTransactionById).toHaveBeenCalled());

      await fireEvent.changeText(
        screen.getByTestId("tx-form-name-input"),
        "Conta Editada"
      );
      await fireEvent.press(screen.getByTestId("tx-form-type-income"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-notes-input"),
        "Nota mantida"
      );
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));

      await waitFor(() =>
        expect(screen.getByTestId("tx-form-error")).toBeTruthy()
      );
      const alertText1 = screen.getByText(paymentMessage);
      expect(alertText1.props.accessibilityRole).toBe("alert");
      expect(alertText1.props.accessibilityLiveRegion).toBe("polite");
      expect(
        screen.queryByTestId("tx-form-confirm-duplicate-button")
      ).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(screen.getByTestId("tx-form-name-input").props.value).toBe(
        "Conta Editada"
      );
      expect(screen.getByTestId("tx-form-notes-input").props.value).toBe(
        "Nota mantida"
      );
      expect(
        screen.getByTestId("tx-form-type-income").props.accessibilityState
      ).toEqual({ selected: true });

      await fireEvent.press(screen.getByTestId("tx-form-save-button"));

      await waitFor(() =>
        expect(screen.getByText(invoiceMessage)).toBeTruthy()
      );
      const alertText2 = screen.getByText(invoiceMessage);
      expect(alertText2.props.accessibilityRole).toBe("alert");
      expect(alertText2.props.accessibilityLiveRegion).toBe("polite");
      expect(onClose).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("permite concluir a troca livre de tipo na edição", async () => {
      mockUpdateTransaction.mockResolvedValueOnce({} as never);
      const onClose = jest.fn();
      const onSuccess = jest.fn();

      await render(
        <TransactionFormModal
          visible
          onClose={onClose}
          onSuccess={onSuccess}
          editingItem={createEditingItem({
            recurrence: false,
            invoiceId: null,
            invoiceName: null,
            type: "EXPENSE",
          })}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );
      await waitFor(() => expect(mockGetTransactionById).toHaveBeenCalled());

      await fireEvent.press(screen.getByTestId("tx-form-type-income"));
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));

      await waitFor(() =>
        expect(mockUpdateTransaction).toHaveBeenCalledWith(
          expect.anything(),
          "tx-1",
          expect.objectContaining({ type: "INCOME" })
        )
      );
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("ignores failed detail fetch after modal unmounts", async () => {
      let rejectLoad!: (reason?: unknown) => void;
      mockGetTransactionById.mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectLoad = reject;
          })
      );
      const rendered = await render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={createEditingItem({ status: "PAID", paidAmount: 120 })}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );
      await rendered.unmount();
      await act(async () => {
        rejectLoad(new Error("unmounted"));
        await Promise.resolve();
      });
    });
  });

  describe("contagem real de parcelas após excluir as abertas (ZIO-74)", () => {
    const paidInstallments = [
      { status: "PAID", amount: 60, paidAmount: 60, dueDate: "2026-01-10" },
      { status: "PAID", amount: 60, paidAmount: 60, dueDate: "2026-02-10" },
    ];
    const staleItem = (overrides: Partial<TransactionListItem> = {}) =>
      createEditingItem({
        recurrence: false,
        installmentsCount: 4,
        amount: 240,
        remainingAmount: 0,
        status: "PAID",
        paidAmount: 60,
        ...overrides,
      });
    const renderEditing = async (item: TransactionListItem) =>
      render(
        <TransactionFormModal
          visible
          onClose={jest.fn()}
          onSuccess={jest.fn()}
          editingItem={item}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );

    it("sugere a contagem de parcelas ativas e não reenvia as parcelas ao salvar", async () => {
      mockGetTransactionById.mockResolvedValue({
        amount: 240,
        installmentsCount: 2,
        installments: paidInstallments,
      } as never);
      const close = jest.fn();
      const alertSpy = jest
        .spyOn(Alert, "alert")
        .mockImplementation(() => undefined);
      await render(
        <TransactionFormModal
          visible
          onClose={close}
          onSuccess={jest.fn()}
          editingItem={staleItem({ status: "PENDING", paidAmount: 0 })}
          categories={categories}
          owners={owners}
          invoices={invoices}
        />
      );
      await waitFor(() =>
        expect(
          screen.getByTestId("tx-form-installments-input")
        ).toHaveDisplayValue("2")
      );

      expect(
        await screen.findByText(
          "Todas as parcelas restantes já foram pagas: para alterar o valor, use no mínimo 3 parcelas."
        )
      ).toBeTruthy();

      await fireEvent.press(screen.getByTestId("modal-sheet-close"));
      expect(close).toHaveBeenCalledTimes(1);
      expect(alertSpy).not.toHaveBeenCalled();
      close.mockClear();

      await fireEvent.press(screen.getByTestId("tx-form-due-date"));
      await fireEvent(
        screen.getByTestId("native-date-time-picker"),
        "onChange",
        { type: "set", nativeEvent: {} },
        new Date(2026, 11, 25)
      );
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
      const input = mockUpdateTransaction.mock.calls[0][2];
      expect(input.dueDate).toBe("2026-12-25");
      expect(input.installmentsCount).toBeUndefined();
      alertSpy.mockRestore();
    });

    it("mantém a contagem digitada antes da carga e a envia como alterada", async () => {
      let resolveTransaction!: (value: never) => void;
      mockGetTransactionById.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveTransaction = resolve as never;
        })
      );
      await renderEditing(staleItem({ status: "PENDING", paidAmount: 0 }));

      await fireEvent.changeText(
        screen.getByTestId("tx-form-installments-input"),
        "3"
      );
      await act(async () => {
        resolveTransaction({
          amount: 240,
          installmentsCount: 2,
          installments: paidInstallments,
        } as never);
      });
      expect(
        screen.getByTestId("tx-form-installments-input")
      ).toHaveDisplayValue("3");

      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await waitFor(() => expect(mockUpdateTransaction).toHaveBeenCalled());
      expect(mockUpdateTransaction.mock.calls[0][2].installmentsCount).toBe(3);
    });

    it("trata como parcela única paga quando só resta uma parcela paga", async () => {
      mockGetTransactionById.mockResolvedValue({
        amount: 120,
        installmentsCount: 1,
        installments: paidInstallments.slice(0, 1),
      } as never);
      await renderEditing(staleItem({ installmentsCount: 2 }));

      await waitFor(() =>
        expect(screen.getByTestId("tx-form-amount-input").props.editable).toBe(
          false
        )
      );
      expect(
        screen.getByTestId("tx-form-installments-input")
      ).toHaveDisplayValue("1");
    });
  });
});
