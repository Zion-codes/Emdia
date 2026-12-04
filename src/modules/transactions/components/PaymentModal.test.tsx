import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import * as sheets from "../../../shared/components/ModalSheet";
import {
  registerInstallmentPayment,
  revertInstallmentPaymentWithUndo,
  settleInstallment,
  type TransactionListItem,
} from "../../../database";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { PaymentModal } from "./PaymentModal";

const mockShowSuccess = jest.fn();
jest.mock("../../../database", () => {
  const actual =
    jest.requireActual<typeof import("../../../database")>("../../../database");
  return {
    ...actual,
    registerInstallmentPayment: jest.fn(),
    settleInstallment: jest.fn(),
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
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));

const mockRegisterPayment = jest.mocked(registerInstallmentPayment);
const mockSettleInstallment = jest.mocked(settleInstallment);
const mockRevertPayment = jest.mocked(revertInstallmentPaymentWithUndo);
const mockUseDatabase = jest.mocked(useDatabase);
const mockUseMoney = jest.mocked(useMoney);
const mockUsePrivacy = jest.mocked(usePrivacy);

function createItem(
  overrides: Partial<TransactionListItem> = {}
): TransactionListItem {
  return {
    installmentId: "inst-1",
    transactionId: "tx-1",
    name: "Aluguel",
    type: "EXPENSE",
    amount: 1000,
    paidAmount: 0,
    remainingAmount: 1000,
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
    recurrence: false,
    active: true,
    notes: null,
    purchaseDate: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("PaymentModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseDatabase.mockReturnValue({} as SQLite.SQLiteDatabase);
    mockUseMoney.mockReturnValue((value: number) => `R$ ${value.toFixed(2)}`);
    mockUsePrivacy.mockReturnValue({ isHidden: false, toggle: jest.fn() });
  });

  it("hides initial amount input when privacy mode is active", async () => {
    mockUsePrivacy.mockReturnValue({ isHidden: true, toggle: jest.fn() });

    await render(
      <PaymentModal
        visible
        item={createItem()}
        mode="pay"
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );

    expect(screen.getByTestId("payment-amount-input").props.value).toBe("");
  });

  it("keeps the typed amount visible and submits it with privacy mode on", async () => {
    mockUsePrivacy.mockReturnValue({ isHidden: true, toggle: jest.fn() });
    mockRegisterPayment.mockResolvedValue({} as never);
    const onSuccess = jest.fn();

    await render(
      <PaymentModal
        visible
        item={createItem()}
        mode="pay"
        onClose={jest.fn()}
        onSuccess={onSuccess}
      />
    );

    const input = screen.getByTestId("payment-amount-input");
    await fireEvent.changeText(input, "40000");
    expect(input.props.secureTextEntry).toBeUndefined();
    expect(input).toHaveDisplayValue("400,00");
    await fireEvent.press(screen.getByTestId("payment-submit-button"));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(mockRegisterPayment).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ amount: 400 })
    );
  });

  it("renders empty when item is null", async () => {
    await render(
      <PaymentModal
        visible
        item={null}
        mode="pay"
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );

    expect(screen.queryByTestId("payment-amount-input")).toBeNull();
  });

  it("validates payment amount and submits partial payment", async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();

    mockRegisterPayment
      .mockRejectedValueOnce(new Error("Erro no pagamento"))
      .mockResolvedValueOnce({} as never);

    await render(
      <PaymentModal
        visible
        item={createItem({ type: "INCOME" })}
        mode="pay"
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    await fireEvent.changeText(screen.getByTestId("payment-amount-input"), "");
    await fireEvent.press(screen.getByTestId("payment-submit-button"));
    expect(screen.getByText(/Use até duas casas decimais/)).toBeTruthy();

    await fireEvent.changeText(screen.getByTestId("payment-amount-input"), "0");
    await fireEvent.press(screen.getByTestId("payment-submit-button"));
    expect(
      screen.getByText("Informe um valor válido maior que zero.")
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("payment-amount-input"),
      "abc"
    );
    await fireEvent.press(screen.getByTestId("payment-submit-button"));
    expect(screen.getByText(/Use até duas casas decimais/)).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("payment-amount-input"),
      "150000"
    );
    await fireEvent.press(screen.getByTestId("payment-submit-button"));
    expect(
      screen.getByText("O valor informado excede o saldo restante.")
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("payment-amount-input"),
      "40000"
    );
    await fireEvent.press(screen.getByTestId("payment-submit-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível registrar o pagamento.")
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("payment-submit-button"));

    await waitFor(() => {
      expect(mockRegisterPayment).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          installmentId: "inst-1",
          amount: 400,
        })
      );
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("handles confirmed settlement and error state", async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();

    mockSettleInstallment
      .mockRejectedValueOnce(new Error("Falha ao quitar"))
      .mockResolvedValueOnce({} as never);

    await render(
      <PaymentModal
        visible
        item={createItem()}
        mode="pay"
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    await fireEvent.press(screen.getByTestId("payment-settle-button"));
    expect(screen.getByTestId("payment-settle-confirm-box")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("payment-cancel-settle-button"));
    expect(screen.queryByTestId("payment-settle-confirm-box")).toBeNull();

    await fireEvent.press(screen.getByTestId("payment-settle-button"));
    await fireEvent.press(screen.getByTestId("payment-confirm-settle-button"));

    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível quitar a parcela.")
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("payment-confirm-settle-button"));

    await waitFor(() => {
      expect(mockSettleInstallment).toHaveBeenLastCalledWith(
        expect.anything(),
        "inst-1",
        expect.objectContaining({ confirmed: true })
      );
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("handles confirmed revert and error state", async () => {
    const sheet = jest.spyOn(sheets, "ModalSheet");
    const onClose = jest.fn();
    const onSuccess = jest.fn();

    mockRevertPayment
      .mockRejectedValueOnce(new Error("Falha ao estornar"))
      .mockResolvedValueOnce({} as never);

    await render(
      <PaymentModal
        visible
        item={createItem({
          status: "PAID",
          paidAmount: 1000,
          remainingAmount: 0,
        })}
        mode="revert"
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    await fireEvent.press(screen.getByTestId("payment-confirm-revert-button"));
    await waitFor(() => {
      expect(
        screen.getByText("Não foi possível estornar o pagamento.")
      ).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("payment-confirm-revert-button"));

    await waitFor(() => {
      expect(mockRevertPayment).toHaveBeenLastCalledWith(
        expect.anything(),
        "inst-1",
        { confirmed: true }
      );
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    sheet.mock.calls
      .findLast(([props]) => props.testID === "payment-modal")?.[0]
      .onDismiss?.();
    expect(mockShowSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Pagamento estornado" })
    );
    await mockShowSuccess.mock.calls[0][0].undo.run().catch(() => undefined);
    sheet.mockRestore();
  });
  it("announces income messages and ignores dismissal without a success", async () => {
    const sheet = jest.spyOn(sheets, "ModalSheet");
    const dismiss = (): void =>
      sheet.mock.calls
        .findLast(([props]) => props.testID === "payment-modal")?.[0]
        .onDismiss?.();
    mockSettleInstallment.mockResolvedValue({} as never);
    mockRevertPayment.mockResolvedValue({} as never);
    const income = { type: "INCOME" as const };

    await render(
      <PaymentModal
        visible
        item={createItem(income)}
        mode="pay"
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );
    dismiss();
    expect(mockShowSuccess).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("payment-settle-button"));
    await fireEvent.press(screen.getByTestId("payment-confirm-settle-button"));
    await waitFor(() => expect(mockSettleInstallment).toHaveBeenCalled());
    dismiss();
    expect(mockShowSuccess).toHaveBeenLastCalledWith({
      message: "Recebimento registrado",
    });

    await render(
      <PaymentModal
        visible
        item={createItem({
          ...income,
          status: "PAID",
          paidAmount: 1000,
          remainingAmount: 0,
        })}
        mode="revert"
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );
    await fireEvent.press(screen.getByTestId("payment-confirm-revert-button"));
    await waitFor(() => expect(mockRevertPayment).toHaveBeenCalled());
    dismiss();
    expect(mockShowSuccess).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "Recebimento estornado" })
    );
    sheet.mockRestore();
  });

  it("starts partial payments empty and opens direct settlement at confirmation", async () => {
    mockUsePrivacy.mockReturnValue({ isHidden: false, toggle: jest.fn() });
    mockUseMoney.mockReturnValue((value) => String(value));
    mockUseDatabase.mockReturnValue({} as SQLite.SQLiteDatabase);
    const onClose = jest.fn();
    const props = {
      visible: true,
      item: createItem(),
      onClose,
      onSuccess: jest.fn(),
    };
    const view = await render(<PaymentModal {...props} mode="partial" />);
    expect(view.getByTestId("payment-modal")).toBeTruthy();
    expect(screen.getByTestId("payment-amount-input").props.value).toBe("");
    expect(screen.queryByTestId("payment-settle-button")).toBeNull();
    await view.rerender(<PaymentModal {...props} mode="settle" />);
    expect(screen.queryByTestId("payment-amount-input")).toBeNull();
    expect(screen.getByTestId("payment-confirm-settle-button")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("payment-cancel-settle-button"));
    expect(onClose).toHaveBeenCalled();
  });
});
