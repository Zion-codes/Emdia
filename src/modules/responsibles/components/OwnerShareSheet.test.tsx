import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import { AccessibilityInfo, Dimensions, Share, StyleSheet } from "react-native";
import {
  type Owner,
  type OwnerStatement,
} from "../../../database/repositories/owners";
import { formatCurrency, HIDDEN_MONEY } from "../../../shared/utils/format";
import { OwnerShareSheet } from "./OwnerShareSheet";

let mockHidden = false;

jest.mock("../../../state/privacy", () => ({
  usePrivacy: () => ({ isHidden: mockHidden, toggle: jest.fn() }),
  useMoney: () => (value: number) =>
    mockHidden
      ? jest.requireActual("../../../shared/utils/format").HIDDEN_MONEY
      : jest
          .requireActual("../../../shared/utils/format")
          .formatCurrency(value),
}));

const carlos: Owner = {
  id: "owner-1",
  name: "Carlos",
  isSelf: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function buildStatement(
  overrides: Partial<OwnerStatement> = {},
  itemCount = 1
): OwnerStatement {
  return {
    owner: carlos,
    period: "current_month",
    page: 1,
    pageSize: itemCount,
    totalPages: 1,
    items: Array.from({ length: itemCount }, (_, index) => ({
      installmentId: `inst-${index}`,
      transactionId: `tx-${index}`,
      transactionName: `Mercado ${index}`,
      type: "EXPENSE" as const,
      number: 1,
      installmentsCount: 1,
      amount: 120,
      paidAmount: 0,
      dueDate: "2026-05-10",
      paidAt: null,
      status: "PENDING" as const,
      isOverdue: false,
      categoryName: null,
      invoiceName: null,
    })),
    totals: {
      incomeTotal: 0,
      expenseTotal: 120,
      netTotal: -120,
      incomePendingTotal: 0,
      incomePaidTotal: 0,
      expensePendingTotal: 120,
      expensePaidTotal: 0,
      expenseOverdueTotal: 0,
      totalCount: itemCount,
    },
    ...overrides,
  };
}

function hasScrollAncestor(node: TestInstance | null): boolean {
  if (node === null) return false;
  return node.type === "RCTScrollView" || hasScrollAncestor(node.parent);
}

function previewText(): string {
  return screen.getByTestId("share-preview-text").props.children;
}

describe("OwnerShareSheet", () => {
  beforeEach(() => {
    mockHidden = false;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("titles the sheet with the owner name and offers the two formats", async () => {
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    expect(screen.getByText("Compartilhar extrato de Carlos")).toBeTruthy();
    expect(screen.getByLabelText("Formato")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Resumido" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Detalhado" })).not.toBeChecked();
    expect(previewText()).toContain("Extrato de Carlos (maio de 2026)");
    expect(previewText()).not.toContain("Lançamentos:");

    await fireEvent.press(screen.getByRole("radio", { name: "Detalhado" }));
    expect(screen.getByRole("radio", { name: "Detalhado" })).toBeChecked();
    expect(previewText()).toContain("Lançamentos:");
  });

  it("uses a personal title for the user's own statement", async () => {
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement({ owner: { ...carlos, isSelf: true } })}
        periodLabel="maio de 2026"
      />
    );

    expect(screen.getByText("Compartilhar seu extrato")).toBeTruthy();
    expect(previewText()).toContain("Seu extrato (maio de 2026)");
  });

  it("masks the preview and warns when values are hidden, but shares real values", async () => {
    mockHidden = true;
    const spy = jest
      .spyOn(Share, "share")
      .mockResolvedValueOnce({ action: Share.sharedAction });
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    expect(previewText()).toContain(HIDDEN_MONEY);
    expect(previewText()).not.toContain(formatCurrency(120));
    expect(
      screen.getByText(
        "Os valores estão ocultos na tela, mas serão enviados normalmente na mensagem."
      )
    ).toBeTruthy();

    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const message = spy.mock.calls[0][0].message!;
    expect(message).toContain(formatCurrency(120));
    expect(message).not.toContain(HIDDEN_MONEY);
  });

  it("shows no hidden-values notice when values are visible", async () => {
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    expect(screen.queryByTestId("share-hidden-notice")).toBeNull();
    expect(previewText()).toContain(formatCurrency(120));
  });

  it("omits the net balance when a type filter is applied", async () => {
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement()}
        periodLabel="maio de 2026 · só saídas"
        typeFilter="EXPENSE"
      />
    );

    expect(previewText()).not.toContain("Saldo líquido");
  });

  it("limits the detailed message to 200 lines and says how many were left out", async () => {
    const spy = jest
      .spyOn(Share, "share")
      .mockResolvedValueOnce({ action: Share.sharedAction });
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement({}, 230)}
        periodLabel="tudo"
      />
    );

    await fireEvent.press(screen.getByRole("radio", { name: "Detalhado" }));
    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const message = spy.mock.calls[0][0].message!;
    expect(
      message.split("\n").filter((line) => line.startsWith("•"))
    ).toHaveLength(200);
    expect(message).toContain("… e mais 30 lançamentos.");
  });

  it("closes the sheet once the share is handed over to the system", async () => {
    const onClose = jest.fn();
    let resolveShare!: (value: { action: "sharedAction" }) => void;
    jest.spyOn(Share, "share").mockReturnValueOnce(
      new Promise((resolve) => {
        resolveShare = resolve;
      })
    );
    await render(
      <OwnerShareSheet
        visible
        onClose={onClose}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    const busy = screen.getByRole("button", { name: "Compartilhando…" });
    expect(busy).toBeBusy();
    expect(screen.getByText("Compartilhando…")).toBeTruthy();

    resolveShare({ action: Share.sharedAction });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("closes the sheet when the share is dismissed", async () => {
    const onClose = jest.fn();
    jest
      .spyOn(Share, "share")
      .mockResolvedValueOnce({ action: Share.dismissedAction });
    await render(
      <OwnerShareSheet
        visible
        onClose={onClose}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("ignores a second activation in the same tick and after closing", async () => {
    const onClose = jest.fn();
    const spy = jest
      .spyOn(Share, "share")
      .mockResolvedValue({ action: Share.sharedAction });
    await render(
      <OwnerShareSheet
        visible
        onClose={onClose}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );
    const button = screen.getByRole("button", { name: "Compartilhar extrato" });

    await act(async () => {
      button.props.onClick();
      button.props.onClick();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(spy).toHaveBeenCalledTimes(1);

    await act(async () => {
      button.props.onClick();
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not touch state or close after being unmounted mid-share", async () => {
    const onClose = jest.fn();
    let resolveShare!: (value: { action: "sharedAction" }) => void;
    const spy = jest.spyOn(Share, "share").mockReturnValueOnce(
      new Promise((resolve) => {
        resolveShare = resolve;
      })
    );
    const errors = jest.spyOn(console, "error").mockImplementation(() => {});
    const view = await render(
      <OwnerShareSheet
        visible
        onClose={onClose}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );
    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    await view.unmount();

    await act(async () => resolveShare({ action: Share.sharedAction }));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it("labels the preview, disables the format group while sharing and scrolls the sheet", async () => {
    let resolveShare!: (value: { action: "dismissedAction" }) => void;
    jest.spyOn(Share, "share").mockReturnValueOnce(
      new Promise((resolve) => {
        resolveShare = resolve;
      })
    );
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    expect(screen.getByLabelText("Prévia do extrato")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Detalhado" })).toBeEnabled();
    expect(
      hasScrollAncestor(
        screen.getByRole("button", { name: "Compartilhar extrato" })
      )
    ).toBe(true);

    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    expect(screen.getByRole("radio", { name: "Resumido" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Detalhado" })).toBeDisabled();
    await fireEvent.press(screen.getByRole("radio", { name: "Detalhado" }));
    expect(screen.getByRole("radio", { name: "Resumido" })).toBeChecked();

    await act(async () => resolveShare({ action: Share.dismissedAction }));
  });

  it("caps the preview height to a share of the window so large fonts can scroll", async () => {
    await render(
      <OwnerShareSheet
        visible
        onClose={jest.fn()}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    const { height } = Dimensions.get("window");
    const style = StyleSheet.flatten(
      screen.getByTestId("share-preview-box").props.style
    );
    expect(style.maxHeight).toBe(height * 0.3);
  });

  it("shows an alert on failure, announces it, stays open and clears it on retry", async () => {
    const onClose = jest.fn();
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    jest
      .spyOn(Share, "share")
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ action: Share.sharedAction });
    await render(
      <OwnerShareSheet
        visible
        onClose={onClose}
        statement={buildStatement()}
        periodLabel="maio de 2026"
      />
    );

    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    expect(
      await screen.findByRole("alert", {
        name: "Não foi possível compartilhar o extrato. Tente novamente.",
      })
    ).toBeTruthy();
    expect(announce).toHaveBeenCalledWith(
      "Não foi possível compartilhar o extrato. Tente novamente."
    );
    expect(
      screen.getByTestId("share-error-text").props.accessibilityLiveRegion
    ).toBe("polite");
    expect(onClose).not.toHaveBeenCalled();

    await fireEvent.press(
      screen.getByRole("button", { name: "Compartilhar extrato" })
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("share-error-text")).toBeNull();
  });
});
