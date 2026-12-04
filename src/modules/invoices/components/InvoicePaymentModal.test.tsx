import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import * as sheets from "../../../shared/components/ModalSheet";
import { DatabaseError, type Invoice, payInvoice } from "../../../database";
import { useDatabase } from "../../../state/database";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { InvoicePaymentModal } from "./InvoicePaymentModal";

jest.mock("../../../database", () => {
  const actual =
    jest.requireActual<typeof import("../../../database")>("../../../database");
  return {
    ...actual,
    payInvoice: jest.fn(),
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

const mockPayInvoice = jest.mocked(payInvoice);
const mockUseDatabase = jest.mocked(useDatabase);
const mockUseMoney = jest.mocked(useMoney);
const mockUsePrivacy = jest.mocked(usePrivacy);

function createMockInvoice(): Invoice {
  return {
    id: "inv-1",
    name: "Nubank",
    limitAmount: 5000,
    usedLimit: 1000,
    availableLimit: 4000,
    monthTotal: 800,
    monthPaid: 0,
    monthPending: 800,
    color: "#3B82F6",
    dueDay: 10,
    closingDay: 3,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
  };
}

describe("InvoicePaymentModal", () => {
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

  it("ignores native dismissal when no payment was committed", async () => {
    const sheet = jest.spyOn(sheets, "ModalSheet");
    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );
    expect(() =>
      sheet.mock.calls
        .findLast(([props]) => props.testID === "invoice-payment-modal")?.[0]
        .onDismiss?.()
    ).not.toThrow();
    sheet.mockRestore();
  });

  it("renders nothing inside when invoice is null or hidden", async () => {
    await render(
      <InvoicePaymentModal
        visible={false}
        invoice={null}
        month="2026-11"
        pendingAmount={800}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );

    expect(screen.queryByTestId("invoice-payment-submit-button")).toBeNull();
  });

  it("submits full invoice payment", async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();
    mockPayInvoice.mockResolvedValue({
      invoiceId: "inv-1",
      month: "2026-11",
      paidAmount: 800,
      remainingMonthAmount: 0,
      settledCount: 2,
      partiallyPaidCount: 0,
      updatedInstallments: [],
    });

    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(mockPayInvoice).toHaveBeenCalledWith(fakeDb, {
        invoiceId: "inv-1",
        month: "2026-11",
        amount: undefined,
        expectedPendingAmount: 800,
        paidAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
    });
    expect(onSuccess).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("validates partial payment and submits partial amount", async () => {
    mockUsePrivacy.mockReturnValue({
      isHidden: true,
      toggle: jest.fn(),
    });
    const onClose = jest.fn();
    const onSuccess = jest.fn();
    mockPayInvoice.mockResolvedValue({
      invoiceId: "inv-1",
      month: "2026-11",
      paidAmount: 300,
      remainingMonthAmount: 500,
      settledCount: 1,
      partiallyPaidCount: 1,
      updatedInstallments: [],
    });

    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={onClose}
        onSuccess={onSuccess}
      />
    );

    await fireEvent.press(screen.getByTestId("invoice-payment-mode-partial"));
    expect(
      screen.getByTestId("invoice-payment-amount-input").props.secureTextEntry
    ).toBeUndefined();
    expect(screen.getByTestId("invoice-payment-amount-input").props.value).toBe(
      ""
    );

    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    expect(screen.getByTestId("invoice-payment-error").props.children).toMatch(
      /Use até duas casas decimais/
    );

    await fireEvent.changeText(
      screen.getByTestId("invoice-payment-amount-input"),
      "90000"
    );
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    expect(screen.getByTestId("invoice-payment-error").props.children).toBe(
      "O valor informado excede o saldo pendente da fatura."
    );

    await fireEvent.changeText(
      screen.getByTestId("invoice-payment-amount-input"),
      "0"
    );
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    expect(
      screen.getByText("Informe um valor válido maior que zero.")
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("invoice-payment-amount-input"),
      "abc"
    );
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    expect(screen.getByTestId("invoice-payment-error").props.children).toMatch(
      /Use até duas casas decimais/
    );

    await fireEvent.changeText(
      screen.getByTestId("invoice-payment-amount-input"),
      "30000"
    );
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(mockPayInvoice).toHaveBeenCalledWith(fakeDb, {
        invoiceId: "inv-1",
        month: "2026-11",
        amount: 300,
        paidAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
    });
    expect(onSuccess).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("switches back to full mode and displays API error", async () => {
    mockPayInvoice.mockRejectedValue(
      new DatabaseError("CONFLICT", "Fatura já quitada")
    );

    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("invoice-payment-mode-partial"));
    await fireEvent.press(screen.getByTestId("invoice-payment-mode-full"));
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(screen.getByTestId("invoice-payment-error").props.children).toBe(
        "Fatura já quitada"
      );
    });
  });

  it("keeps modal open on CONFLICT, updates displayed balance, and lets user reconfirm", async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();
    const onConflict = jest.fn();

    mockPayInvoice
      .mockRejectedValueOnce(
        new DatabaseError(
          "CONFLICT",
          "O saldo mudou. Confira o valor atualizado antes de confirmar.",
          { currentPendingAmount: 950 }
        )
      )
      .mockResolvedValueOnce({
        invoiceId: "inv-1",
        month: "2026-11",
        paidAmount: 950,
        remainingMonthAmount: 0,
        settledCount: 3,
        partiallyPaidCount: 0,
        updatedInstallments: [],
      });

    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={onClose}
        onSuccess={onSuccess}
        onConflict={onConflict}
      />
    );

    expect(
      screen.getByTestId("invoice-payment-pending-label")
    ).toHaveTextContent("Saldo pendente: R$ 800,00");
    expect(
      screen.getByTestId("invoice-payment-submit-button")
    ).toHaveTextContent("Quitar R$ 800,00");

    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(screen.getByTestId("invoice-payment-error")).toHaveTextContent(
        "O valor da fatura mudou para R$ 950,00. Confira e confirme novamente."
      );
    });

    expect(
      screen.getByTestId("invoice-payment-error").props.accessibilityLiveRegion
    ).toBe("polite");
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(
      screen.getByTestId("invoice-payment-pending-label")
    ).toHaveTextContent("Saldo pendente: R$ 950,00");
    expect(
      screen.getByTestId("invoice-payment-submit-button")
    ).toHaveTextContent("Quitar R$ 950,00");

    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(mockPayInvoice).toHaveBeenNthCalledWith(2, fakeDb, {
        invoiceId: "inv-1",
        month: "2026-11",
        amount: undefined,
        expectedPendingAmount: 950,
        paidAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
    });

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("handles CONFLICT when no pending balance remains and keeps amount input masked in privacy mode", async () => {
    mockUsePrivacy.mockReturnValue({ isHidden: true, toggle: jest.fn() });
    mockUseMoney.mockReturnValue(() => "R$ ••••");
    mockPayInvoice.mockRejectedValueOnce(
      new DatabaseError(
        "CONFLICT",
        "Não há parcelas pendentes nesta fatura para o mês informado.",
        { currentPendingAmount: 0 }
      )
    );

    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(screen.getByTestId("invoice-payment-error")).toHaveTextContent(
        "Não há parcelas pendentes nesta fatura para o mês informado."
      );
    });

    expect(
      screen.getByTestId("invoice-payment-submit-button").props
        .accessibilityState?.disabled
    ).toBe(true);

    await fireEvent.press(screen.getByTestId("invoice-payment-mode-partial"));
    expect(screen.getByTestId("invoice-payment-amount-input").props.value).toBe(
      ""
    );
  });

  it("displays non-conflict errors without calling onConflict", async () => {
    const onConflict = jest.fn();
    mockPayInvoice.mockRejectedValueOnce(new Error("unexpected failure"));

    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        onConflict={onConflict}
      />
    );

    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));

    await waitFor(() => {
      expect(screen.getByTestId("invoice-payment-error")).toHaveTextContent(
        "Não foi possível pagar a fatura."
      );
    });
    expect(onConflict).not.toHaveBeenCalled();
  });

  it("keeps the typed amount visible and submits it with privacy mode on", async () => {
    mockUsePrivacy.mockReturnValue({ isHidden: true, toggle: jest.fn() });
    mockPayInvoice.mockResolvedValue({
      invoiceId: "inv-1",
      month: "2026-11",
      paidAmount: 300,
      remainingMonthAmount: 500,
      settledCount: 0,
      partiallyPaidCount: 1,
      updatedInstallments: [],
    });

    await render(
      <InvoicePaymentModal
        visible
        invoice={createMockInvoice()}
        month="2026-11"
        pendingAmount={800}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
      />
    );

    await fireEvent.press(screen.getByTestId("invoice-payment-mode-partial"));
    const input = screen.getByTestId("invoice-payment-amount-input");
    await fireEvent.changeText(input, "30000");
    expect(input.props.secureTextEntry).toBeUndefined();
    expect(input).toHaveDisplayValue("300,00");
    await fireEvent.press(screen.getByTestId("invoice-payment-submit-button"));
    await waitFor(() =>
      expect(mockPayInvoice).toHaveBeenCalledWith(
        fakeDb,
        expect.objectContaining({ amount: 300 })
      )
    );
  });
});
