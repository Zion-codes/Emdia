import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Platform } from "react-native";
import * as sheets from "../../../shared/components/ModalSheet";
import * as SQLite from "expo-sqlite";
import {
  advanceRecurringInstallment,
  deleteTransactionWithUndo,
  getTransactionDeletionSummary,
  type InstallmentPayment,
  listInstallmentPayments,
  reactivateRecurrence,
  stopRecurrence,
  type TransactionListItem,
} from "../../../database";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { TransactionActionsModal } from "./TransactionActionsModal";

const mockShowSuccess = jest.fn();
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));

jest.mock("../../../database", () => {
  const actual =
    jest.requireActual<typeof import("../../../database")>("../../../database");
  return {
    ...actual,
    advanceRecurringInstallment: jest.fn(),
    listInstallmentPayments: jest.fn(),
    reactivateRecurrence: jest.fn(),
    stopRecurrence: jest.fn(),
    deleteTransactionWithUndo: jest.fn(),
    getTransactionDeletionSummary: jest.fn(),
  };
});
jest.mock("../../../state/database", () => ({
  useDatabase: jest.fn(),
}));
jest.mock("../../../state/privacy", () => ({
  useMoney: jest.fn(),
}));

const mockAdvance = jest.mocked(advanceRecurringInstallment);
const mockListPayments = jest.mocked(listInstallmentPayments);
const mockReactivateRecurrence = jest.mocked(reactivateRecurrence);
const mockStopRecurrence = jest.mocked(stopRecurrence);
const mockDeleteTransaction = jest.mocked(deleteTransactionWithUndo);
const mockGetDeletionSummary = jest.mocked(getTransactionDeletionSummary);
const mockUseDatabase = jest.mocked(useDatabase);
const mockUseMoney = jest.mocked(useMoney);

function createItem(
  overrides: Partial<TransactionListItem> = {}
): TransactionListItem {
  return {
    installmentId: "inst-1",
    transactionId: "tx-1",
    name: "Academia",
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
    categoryId: null,
    categoryName: null,
    ownerId: "owner-1",
    ownerName: "Eu",
    invoiceId: null,
    invoiceName: null,
    groupId: null,
    recurrence: true,
    active: true,
    notes: null,
    purchaseDate: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("TransactionActionsModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseDatabase.mockReturnValue({} as SQLite.SQLiteDatabase);
    mockUseMoney.mockReturnValue((value: number) => `R$ ${value.toFixed(2)}`);
    mockListPayments.mockResolvedValue([]);
    mockGetDeletionSummary.mockResolvedValue({
      paidInstallments: 0,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 1,
      totalInstallments: 1,
    });
  });

  it("waits for the actions sheet to dismiss before opening the editor on iOS", async () => {
    const os = jest.replaceProperty(Platform, "OS", "ios");
    const sheet = jest.spyOn(sheets, "ModalSheet");
    const item = createItem();
    const onEdit = jest.fn();
    const onClose = jest.fn();
    try {
      await render(
        <TransactionActionsModal
          visible
          item={item}
          onClose={onClose}
          onEdit={onEdit}
          onPay={jest.fn()}
          onRevert={jest.fn()}
          onMutated={jest.fn()}
        />
      );
      await fireEvent.press(screen.getByTestId("action-edit-button"));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onEdit).not.toHaveBeenCalled();
      sheet.mock.lastCall?.[0].onDismiss?.();
      sheet.mock.lastCall?.[0].onDismiss?.();
      expect(onEdit).toHaveBeenCalledTimes(1);
      expect(onEdit).toHaveBeenCalledWith(item);
    } finally {
      sheet.mockRestore();
      os.restore();
    }
  });

  it("renders empty when item is null", async () => {
    await render(
      <TransactionActionsModal
        visible
        item={null}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    expect(screen.queryByTestId("action-edit-button")).toBeNull();
  });

  it("blocks direct payment for projected items and allows advancing recurrence", async () => {
    const onClose = jest.fn();
    const onMutated = jest.fn();

    mockAdvance
      .mockRejectedValueOnce(new Error("Erro ao adiantar"))
      .mockResolvedValueOnce({} as never);

    await render(
      <TransactionActionsModal
        visible
        item={createItem({ isProjected: true })}
        onClose={onClose}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={onMutated}
      />
    );

    expect(screen.getByTestId("actions-projected-notice")).toBeTruthy();
    expect(screen.queryByTestId("action-pay-button")).toBeNull();

    await fireEvent.press(
      screen.getByTestId("action-advance-recurrence-button")
    );
    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível adiantar a próxima parcela.")
      ).toBeTruthy();
    });

    await fireEvent.press(
      screen.getByTestId("action-advance-recurrence-button")
    );
    await waitFor(() => {
      expect(mockAdvance).toHaveBeenCalledWith(expect.anything(), "tx-1");
      expect(onMutated).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("hides revert action when paidAmount is zero", async () => {
    await render(
      <TransactionActionsModal
        visible
        item={createItem({ paidAmount: 0, recurrence: false })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    expect(screen.queryByTestId("action-revert-button")).toBeNull();
  });

  it("dispatches pay, revert and edit callbacks", async () => {
    const onPay = jest.fn();
    const onRevert = jest.fn();
    const onEdit = jest.fn();

    const item = createItem({
      type: "INCOME",
      paidAmount: 50,
      remainingAmount: 70,
      recurrence: false,
    });

    await render(
      <TransactionActionsModal
        visible
        item={item}
        onClose={jest.fn()}
        onPay={onPay}
        onRevert={onRevert}
        onEdit={onEdit}
        onMutated={jest.fn()}
      />
    );

    expect(screen.getByText("Registrar recebimento")).toBeTruthy();
    expect(screen.queryByTestId("action-stop-recurrence-button")).toBeNull();

    await fireEvent.press(screen.getByTestId("action-pay-button"));
    await fireEvent.press(screen.getByTestId("action-revert-button"));
    await fireEvent.press(screen.getByTestId("action-edit-button"));

    expect(onPay).toHaveBeenCalledWith(item);
    expect(onRevert).toHaveBeenCalledWith(item);
    expect(onEdit).toHaveBeenCalledWith(item);
  });

  it("confirms stop recurrence with error handling", async () => {
    const onClose = jest.fn();
    const onMutated = jest.fn();

    mockStopRecurrence
      .mockRejectedValueOnce(new Error("Erro ao encerrar"))
      .mockResolvedValueOnce({} as never);

    await render(
      <TransactionActionsModal
        visible
        item={createItem({ status: "PAID", paidAmount: 120 })}
        onClose={onClose}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={onMutated}
      />
    );

    expect(screen.queryByTestId("action-pay-button")).toBeNull();

    await fireEvent.press(screen.getByTestId("action-stop-recurrence-button"));
    await fireEvent.press(screen.getByTestId("actions-confirm-cancel-button"));
    await fireEvent.press(screen.getByTestId("action-stop-recurrence-button"));
    await fireEvent.press(screen.getByTestId("actions-confirm-execute-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível encerrar a recorrência.")
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("actions-confirm-execute-button"));
    await waitFor(() => {
      expect(mockStopRecurrence).toHaveBeenLastCalledWith(
        expect.anything(),
        "tx-1"
      );
      expect(onMutated).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("reactivates an inactive recurrence, handles failure without closing, and invalidates on success", async () => {
    const onClose = jest.fn();
    const onMutated = jest.fn();

    mockReactivateRecurrence
      .mockRejectedValueOnce(new Error("Erro ao reativar"))
      .mockResolvedValueOnce({} as never);

    await render(
      <TransactionActionsModal
        visible
        item={createItem({ recurrence: true, active: false })}
        onClose={onClose}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={onMutated}
      />
    );

    expect(screen.queryByTestId("action-advance-recurrence-button")).toBeNull();
    expect(screen.queryByTestId("action-stop-recurrence-button")).toBeNull();
    const reactivateButton = screen.getByTestId(
      "action-reactivate-recurrence-button"
    );
    expect(reactivateButton.props.accessibilityRole).toBe("button");
    expect(screen.getByText("Reativar recorrência")).toBeTruthy();

    await fireEvent.press(reactivateButton);
    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível reativar a recorrência.")
      ).toBeTruthy();
    });
    expect(onMutated).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.press(
      screen.getByTestId("action-reactivate-recurrence-button")
    );
    await waitFor(() => {
      expect(mockReactivateRecurrence).toHaveBeenLastCalledWith(
        expect.anything(),
        "tx-1"
      );
      expect(onMutated).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("confirms delete transaction with error handling", async () => {
    const sheet = jest.spyOn(sheets, "ModalSheet");
    const onClose = jest.fn();
    const onMutated = jest.fn();

    mockDeleteTransaction
      .mockRejectedValueOnce(new Error("Erro ao excluir"))
      .mockResolvedValueOnce({} as never);

    await render(
      <TransactionActionsModal
        visible
        item={createItem({ status: "PAID", paidAmount: 120 })}
        onClose={onClose}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={onMutated}
      />
    );

    await fireEvent.press(screen.getByTestId("action-delete-button"));
    await waitFor(() => {
      expect(screen.getByText(/Excluir "Academia"\?/)).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId("actions-confirm-execute-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível excluir o lançamento.")
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("actions-confirm-execute-button"));
    await waitFor(() => {
      expect(mockDeleteTransaction).toHaveBeenLastCalledWith(
        expect.anything(),
        "tx-1"
      );
      expect(onMutated).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    sheet.mock.lastCall?.[0].onDismiss?.();
    expect(mockShowSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Lançamento excluído" })
    );
    await mockShowSuccess.mock.calls[0][0].undo.run().catch(() => undefined);
    sheet.mockRestore();
  });

  it("shows the consequence when deleting a transaction with no paid installments", async () => {
    mockGetDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 0,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 10,
      totalInstallments: 10,
    });
    await render(
      <TransactionActionsModal
        visible
        item={createItem({ installmentsCount: 10 })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("action-delete-button"));
    expect(
      await screen.findByText(
        'Excluir "Academia"? O lançamento e suas 10 parcelas serão removidos.'
      )
    ).toBeTruthy();
    expect(screen.getByTestId("actions-confirm-execute-button")).toBeTruthy();
  });

  it("offers undo after deleting open installments with partial history", async () => {
    const sheet = jest.spyOn(sheets, "ModalSheet");
    mockGetDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 0,
      partiallyPaidInstallments: 1,
      unpaidInstallments: 2,
      totalInstallments: 3,
    });
    mockDeleteTransaction.mockResolvedValueOnce({} as never);
    await render(
      <TransactionActionsModal
        visible
        item={createItem({ installmentsCount: 3 })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );
    await fireEvent.press(screen.getByTestId("action-delete-button"));
    await fireEvent.press(screen.getByTestId("actions-confirm-execute-button"));
    await waitFor(() => expect(mockDeleteTransaction).toHaveBeenCalledTimes(1));
    sheet.mock.lastCall?.[0].onDismiss?.();
    expect(mockShowSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Parcelas em aberto excluídas" })
    );
    sheet.mockRestore();
  });

  it("explains that fully paid transactions must be reverted before deletion", async () => {
    mockGetDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 10,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 0,
      totalInstallments: 10,
    });
    await render(
      <TransactionActionsModal
        visible
        item={createItem({ installmentsCount: 10 })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("action-delete-button"));
    expect(
      await screen.findByText(
        "Todas as parcelas já foram pagas. Estorne os pagamentos para excluir o lançamento."
      )
    ).toBeTruthy();
    expect(screen.queryByTestId("actions-confirm-execute-button")).toBeNull();
  });

  it("explains which paid and open installments will be retained or excluded", async () => {
    mockGetDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 6,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 4,
      totalInstallments: 10,
    });
    await render(
      <TransactionActionsModal
        visible
        item={createItem({ installmentsCount: 10 })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("action-delete-button"));
    expect(
      await screen.findByText(
        "6 parcelas pagas serão mantidas no histórico. 4 parcelas em aberto serão excluídas."
      )
    ).toBeTruthy();
    expect(screen.getByTestId("actions-confirm-execute-button")).toBeTruthy();
  });

  it("explains that a partially paid installment stays in the history", async () => {
    mockGetDeletionSummary.mockResolvedValueOnce({
      paidInstallments: 0,
      partiallyPaidInstallments: 1,
      unpaidInstallments: 0,
      totalInstallments: 1,
    });
    await render(
      <TransactionActionsModal
        visible
        item={createItem()}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("action-delete-button"));
    expect(
      await screen.findByText(
        "0 parcelas pagas e 1 com pagamento parcial serão mantidas no histórico. 0 parcelas em aberto serão excluídas."
      )
    ).toBeTruthy();
    expect(screen.getByTestId("actions-confirm-execute-button")).toBeTruthy();
  });

  it("shows an error if installment counts cannot be loaded", async () => {
    mockGetDeletionSummary.mockRejectedValueOnce(
      new Error("Banco indisponível")
    );
    await render(
      <TransactionActionsModal
        visible
        item={createItem()}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("action-delete-button"));
    expect(
      await screen.findByText("Não foi possível verificar as parcelas.")
    ).toBeTruthy();
    expect(screen.queryByTestId("actions-confirm-box")).toBeNull();
  });

  it("displays registered partial payments and ignores failed or stale fetches", async () => {
    const payments: InstallmentPayment[] = [
      {
        id: "pay-1",
        installmentId: "inst-1",
        amount: 40,
        paidAt: "2026-02-10",
        createdAt: "2026-02-10T12:00:00.000Z",
        updatedAt: "2026-02-10T12:00:00.000Z",
      },
      {
        id: "pay-2",
        installmentId: "inst-1",
        amount: 20,
        paidAt: "2026-03-01",
        createdAt: "2026-03-01T12:00:00.000Z",
        updatedAt: "2026-03-01T12:00:00.000Z",
      },
    ];
    mockListPayments.mockResolvedValueOnce(payments);

    await render(
      <TransactionActionsModal
        visible
        item={createItem({
          paidAmount: 60,
          remainingAmount: 60,
          recurrence: false,
        })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );

    const box = await screen.findByTestId("actions-partial-payments");
    expect(box).toHaveTextContent(/Pagamentos parciais/);
    expect(box).toHaveTextContent(/10\/02\/2026/);
    expect(box).toHaveTextContent(/R\$ 40\.00/);
    expect(box).toHaveTextContent(/01\/03\/2026/);
    expect(box).toHaveTextContent(/R\$ 20\.00/);

    mockListPayments.mockResolvedValueOnce([payments[0]]);
    const incomeRender = await render(
      <TransactionActionsModal
        visible
        item={createItem({
          type: "INCOME",
          paidAmount: 40,
          remainingAmount: 80,
          recurrence: false,
        })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );
    const incomeBox = await screen.findByTestId("actions-partial-payments");
    expect(incomeBox).toHaveTextContent(/Recebimentos parciais/);
    await incomeRender.unmount();

    mockListPayments.mockRejectedValueOnce(new Error("db"));
    const errorRender = await render(
      <TransactionActionsModal
        visible
        item={createItem({
          paidAmount: 60,
          remainingAmount: 60,
          recurrence: false,
        })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );
    await waitFor(() => expect(mockListPayments).toHaveBeenCalledTimes(3));
    expect(screen.queryByTestId("actions-partial-payments")).toBeNull();
    await errorRender.unmount();

    let resolveLate!: (rows: InstallmentPayment[]) => void;
    mockListPayments.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLate = resolve;
        })
    );
    const unmountRender = await render(
      <TransactionActionsModal
        visible
        item={createItem({
          paidAmount: 60,
          remainingAmount: 60,
          recurrence: false,
        })}
        onClose={jest.fn()}
        onPay={jest.fn()}
        onRevert={jest.fn()}
        onEdit={jest.fn()}
        onMutated={jest.fn()}
      />
    );
    await unmountRender.unmount();
    resolveLate(payments);
    await Promise.resolve();
  });
});
