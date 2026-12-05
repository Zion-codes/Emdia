import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import {
  AccessibilityInfo,
  Alert,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import {
  type Category,
  createSplitTransaction,
  createTransaction,
  DatabaseError,
  type Invoice,
  type Owner,
} from "../../../database";
import * as sheets from "../../../shared/components/ModalSheet";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { TransactionFormModal } from "./TransactionFormModal";

jest.mock("../../../database", () => ({
  ...jest.requireActual<typeof import("../../../database")>(
    "../../../database"
  ),
  createTransaction: jest.fn(),
  createSplitTransaction: jest.fn(),
}));
let mockIsHidden = false;
jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
const mockShowSuccess = jest.fn();
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));
jest.mock("../../../state/privacy", () => ({
  useMoney: jest.fn(),
  usePrivacy: () => ({ isHidden: mockIsHidden }),
}));

const mockCreateSplit = jest.mocked(createSplitTransaction);
const mockCreateTransaction = jest.mocked(createTransaction);

function owner(id: string, name: string, isSelf = false): Owner {
  return {
    id,
    name,
    isSelf,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const twoOwners = [owner("maria", "Maria"), owner("me", "Eu", true)];
const threeOwners = [...twoOwners, owner("joao", "João")];

const cardInvoice: Invoice = {
  id: "card",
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
};

async function renderForm(
  owners: Owner[],
  props: { onClose?: () => void; onSuccess?: () => void } = {},
  invoices: Invoice[] = [],
  categories: Category[] = []
): Promise<void> {
  await render(
    <TransactionFormModal
      visible
      onClose={props.onClose ?? jest.fn()}
      onSuccess={props.onSuccess ?? jest.fn()}
      editingItem={null}
      categories={categories}
      owners={owners}
      invoices={invoices}
    />
  );
}

async function fillFirstSteps(
  amount: string,
  installments = "1"
): Promise<void> {
  await fireEvent.changeText(
    screen.getByTestId("tx-form-name-input"),
    "Mercado"
  );
  await fireEvent.press(screen.getByTestId("tx-form-next-button"));
  await fireEvent.changeText(
    screen.getByTestId("tx-form-installments-input"),
    installments
  );
  await fireEvent.changeText(
    screen.getByTestId("tx-form-amount-input"),
    amount
  );
  await fireEvent.press(screen.getByTestId("tx-form-next-button"));
}

async function enableSplit(): Promise<void> {
  await fireEvent(
    screen.getByTestId("tx-form-split-switch"),
    "valueChange",
    true
  );
}

async function openSplitStep(amount: string, installments = "1") {
  await fillFirstSteps(amount, installments);
  await enableSplit();
  await fireEvent.press(screen.getByTestId("tx-form-next-button"));
}

async function fillAmountStep(
  amount: string,
  installments: string,
  options: { perInstallment?: boolean; remainderFirst?: boolean } = {}
): Promise<void> {
  await fireEvent.changeText(
    screen.getByTestId("tx-form-name-input"),
    "Mercado"
  );
  await fireEvent.press(screen.getByTestId("tx-form-next-button"));
  await fireEvent.changeText(
    screen.getByTestId("tx-form-installments-input"),
    installments
  );
  if (options.remainderFirst) {
    await fireEvent.press(screen.getByTestId("tx-form-remainder-first"));
  }
  if (options.perInstallment) {
    await fireEvent.press(screen.getByTestId("tx-form-amount-mode-per"));
  }
  await fireEvent.changeText(
    screen.getByTestId("tx-form-amount-input"),
    amount
  );
  await fireEvent.press(screen.getByTestId("tx-form-next-button"));
  await enableSplit();
  await fireEvent.press(screen.getByTestId("tx-form-next-button"));
}

async function pressTwice(testID: string): Promise<void> {
  const button = screen.getByTestId(testID);
  await act(async () => {
    button.props.onClick({ nativeEvent: {} });
    button.props.onClick({ nativeEvent: {} });
  });
}

const pill = (name: string) => screen.getByRole("checkbox", { name });
const partInput = (id: string) =>
  screen.getByTestId(`tx-form-split-part-${id}`);

function captureFrames() {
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
  return {
    scrollSpy,
    flush: async () => {
      const frame = frames.shift();
      if (frame) {
        await act(async () => {
          frame(0);
        });
      }
    },
    restore: () => {
      frameSpy.mockRestore();
      scrollSpy.mockRestore();
    },
  };
}

describe("TransactionFormModal split purchase", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsHidden = false;
    jest.mocked(useDatabase).mockReturnValue({} as SQLite.SQLiteDatabase);
    jest
      .mocked(useMoney)
      .mockReturnValue((value: number) =>
        mockIsHidden ? "R$ ••••" : `R$ ${value.toFixed(2)}`
      );
    mockCreateSplit.mockResolvedValue([]);
  });

  it("disables the split switch when there is a single responsible", async () => {
    await renderForm([owner("me", "Eu", true)]);
    await fillFirstSteps("100");

    expect(screen.getByTestId("tx-form-split-switch")).toBeDisabled();
    expect(screen.getByTestId("tx-form-split-helper")).toHaveTextContent(
      "Cadastre outro responsável em Pessoas para dividir."
    );
  });

  it("disables and turns the split off when recurrence is on", async () => {
    await renderForm(twoOwners);
    await fillFirstSteps("100");
    expect(screen.getByTestId("tx-form-split-helper")).toHaveTextContent(
      "Cada pessoa fica com uma parte do valor."
    );
    await enableSplit();
    expect(screen.getByText("Passo 3 de 4")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    expect(screen.queryByTestId("tx-form-split-off-notice")).toBeNull();
    await fireEvent(
      screen.getByTestId("tx-form-recurrence-switch"),
      "valueChange",
      true
    );
    const notice = screen.getByTestId("tx-form-split-off-notice");
    expect(notice).toHaveTextContent(
      "A divisão foi desligada porque lançamentos recorrentes não podem ser divididos."
    );
    expect(notice.props.accessibilityLiveRegion).toBe("polite");
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));

    expect(screen.getByText("Passo 3 de 3")).toBeTruthy();
    expect(screen.getByTestId("tx-form-split-switch")).toBeDisabled();
    expect(screen.getByTestId("tx-form-split-helper")).toHaveTextContent(
      "Indisponível para lançamentos recorrentes."
    );

    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    expect(screen.getByTestId("tx-form-split-off-notice")).toBeTruthy();
    await fireEvent(
      screen.getByTestId("tx-form-recurrence-switch"),
      "valueChange",
      false
    );
    expect(screen.queryByTestId("tx-form-split-off-notice")).toBeNull();
    await fireEvent(
      screen.getByTestId("tx-form-recurrence-switch"),
      "valueChange",
      true
    );
    expect(screen.queryByTestId("tx-form-split-off-notice")).toBeNull();
    await fireEvent(
      screen.getByTestId("tx-form-recurrence-switch"),
      "valueChange",
      false
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(screen.getByTestId("tx-form-split-switch")).toBeEnabled();
  });

  it("hides the split off notice as soon as something else changes", async () => {
    await renderForm(twoOwners);
    await fillFirstSteps("100");
    await enableSplit();
    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    await fireEvent(
      screen.getByTestId("tx-form-recurrence-switch"),
      "valueChange",
      true
    );
    expect(screen.getByTestId("tx-form-split-off-notice")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "200"
    );
    expect(screen.queryByTestId("tx-form-split-off-notice")).toBeNull();
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "100"
    );
    expect(screen.queryByTestId("tx-form-split-off-notice")).toBeNull();
  });

  it("turns the wizard into four steps and keeps everything when going back", async () => {
    await renderForm(twoOwners);
    await fillFirstSteps("100");
    expect(screen.getByText("Passo 3 de 3")).toBeTruthy();
    expect(screen.getByTestId("tx-form-save-button")).toHaveTextContent(
      "Salvar"
    );

    await enableSplit();
    expect(screen.getByText("Passo 3 de 4")).toBeTruthy();
    expect(screen.queryByTestId("tx-form-owner")).toBeNull();
    expect(screen.getByTestId("tx-form-next-button")).toHaveTextContent(
      "Continuar"
    );

    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(screen.getByText("Passo 4 de 4")).toBeTruthy();
    expect(screen.getByText("Divisão")).toBeTruthy();
    expect(screen.getByTestId("tx-form-save-button")).toHaveTextContent(
      "Salvar lançamento"
    );
    await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
    await fireEvent.changeText(partInput("maria"), "3000");

    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    expect(screen.getByText("Passo 3 de 4")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(partInput("maria")).toHaveDisplayValue("30,00");

    await fireEvent.press(screen.getByTestId("tx-form-cancel-button"));
    await fireEvent(
      screen.getByTestId("tx-form-split-switch"),
      "valueChange",
      false
    );
    expect(screen.getByText("Passo 3 de 3")).toBeTruthy();
    expect(screen.getByTestId("tx-form-owner")).toBeTruthy();
    expect(screen.getByTestId("tx-form-save-button")).toHaveTextContent(
      "Salvar"
    );
  });

  it("selects both responsibles by default when there are exactly two, with Você first", async () => {
    await renderForm(twoOwners);
    await openSplitStep("10000");

    const labels = screen
      .getAllByRole("checkbox")
      .map((item) => item.props.accessibilityLabel);
    expect(labels).toEqual(["Você", "Maria"]);
    expect(pill("Maria").props.accessibilityHint).toBe(
      "Marque para incluir na divisão"
    );
    expect(pill("Você")).toBeChecked();
    expect(pill("Maria")).toBeChecked();
    expect(screen.getByTestId("tx-form-split-summary")).toHaveTextContent(
      "Total: R$ 100.00 · 1x de R$ 100.00"
    );
  });

  it("starts with the chosen responsible and gives leftover cents to the first in the list", async () => {
    await renderForm(threeOwners);
    await fillFirstSteps("10001", "2");
    await fireEvent.press(screen.getByTestId("tx-form-owner"));
    await fireEvent.press(screen.getByTestId("tx-form-owner-joao"));
    await enableSplit();
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));

    expect(pill("João")).toBeChecked();
    expect(pill("Você")).not.toBeChecked();
    expect(pill("Maria")).not.toBeChecked();
    expect(screen.getByTestId("tx-form-split-summary")).toHaveTextContent(
      "Total: R$ 100.01 · 2x de R$ 50.00"
    );

    await fireEvent.press(pill("Você"));
    await fireEvent.press(pill("Maria"));
    const rows = ["me", "maria", "joao"].map((id) =>
      screen.getByTestId(`tx-form-split-row-${id}`)
    );
    expect(within(rows[0]).getByText("R$ 33.34")).toBeTruthy();
    expect(within(rows[0]).getByText("2x de R$ 16.67")).toBeTruthy();
    expect(within(rows[1]).getByText("R$ 33.34")).toBeTruthy();
    expect(within(rows[2]).getByText("R$ 33.33")).toBeTruthy();
    expect(
      within(rows[2]).getByText("2x de R$ 16.66, última de R$ 16.67")
    ).toBeTruthy();
    expect(screen.getByTestId("tx-form-split-remainder")).toHaveTextContent(
      "1 centavo a mais para você e Maria."
    );
    expect(screen.queryByTestId("tx-form-split-sum")).toBeNull();

    await fireEvent.press(pill("João"));
    expect(screen.getByTestId("tx-form-split-remainder")).toHaveTextContent(
      "1 centavo a mais para você."
    );
  });

  it("omits the leftover helper when the total splits evenly", async () => {
    await renderForm(twoOwners);
    await openSplitStep("10000");

    expect(screen.queryByTestId("tx-form-split-remainder")).toBeNull();
  });

  it("limits the split to ten responsibles", async () => {
    const many = [
      owner("me", "Eu", true),
      ...Array.from({ length: 10 }, (_, index) =>
        owner(`p${index}`, `Pessoa ${index}`)
      ),
    ];
    await renderForm(many);
    await openSplitStep("100");
    for (let index = 0; index < 9; index += 1) {
      await fireEvent.press(pill(`Pessoa ${index}`));
    }

    expect(pill("Pessoa 9")).toBeDisabled();
    expect(screen.getByTestId("tx-form-split-owner-helper")).toHaveTextContent(
      "Limite de 10 responsáveis por divisão."
    );
    await fireEvent.press(pill("Pessoa 0"));
    expect(pill("Pessoa 9")).toBeEnabled();
    expect(screen.queryByTestId("tx-form-split-owner-helper")).toBeNull();
  });

  it("tracks the custom sum and preserves typed values when switching modes", async () => {
    await renderForm(twoOwners);
    await openSplitStep("10000");
    await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));

    expect(partInput("me")).toHaveDisplayValue("50,00");
    expect(partInput("maria")).toHaveDisplayValue("50,00");
    expect(
      partInput("maria").props.accessibilityLabel.startsWith("Parte de Maria")
    ).toBe(true);
    expect(
      partInput("me").props.accessibilityLabel.startsWith("Sua parte")
    ).toBe(true);
    const status = screen.getByTestId("tx-form-split-sum-status");
    expect(status).toHaveTextContent("A soma confere com o total.");
    expect(status.props.accessibilityLiveRegion).toBe("polite");
    expect(screen.getByTestId("tx-form-split-sum-value")).toHaveTextContent(
      "Distribuído R$ 100.00 de R$ 100.00"
    );
    expect(
      screen.getByTestId("tx-form-split-sum-value").props
        .accessibilityLiveRegion
    ).toBeUndefined();

    await fireEvent.changeText(partInput("maria"), "4000");
    expect(screen.getByTestId("tx-form-split-sum-status")).toHaveTextContent(
      "Ainda falta valor para completar o total."
    );
    expect(screen.getByTestId("tx-form-split-sum-value")).toHaveTextContent(
      "Distribuído R$ 90.00 de R$ 100.00 · Faltam R$ 10.00"
    );

    await fireEvent.changeText(partInput("maria"), "7000");
    expect(screen.getByTestId("tx-form-split-sum-status")).toHaveTextContent(
      "A soma passou do total."
    );
    expect(screen.getByTestId("tx-form-split-sum-value")).toHaveTextContent(
      "Distribuído R$ 120.00 de R$ 100.00 · Passou R$ 20.00"
    );

    await fireEvent.press(screen.getByTestId("tx-form-split-mode-equal"));
    expect(screen.getByTestId("tx-form-split-mode-equal")).toBeSelected();
    expect(screen.queryByTestId("tx-form-split-sum")).toBeNull();
    await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
    expect(partInput("maria")).toHaveDisplayValue("70,00");
    expect(partInput("me")).toHaveDisplayValue("50,00");
  });

  it("asks for at least two responsibles and focuses the first one", async () => {
    const frames = captureFrames();
    const focus = jest.fn();
    const viewFocus = jest
      .spyOn(View.prototype as unknown as { focus: () => void }, "focus")
      .mockImplementation(focus);
    try {
      await renderForm(threeOwners);
      await openSplitStep("100");
      await fireEvent.layout(
        screen.getByTestId("tx-form-split-owner-me").parent!.parent!.parent!,
        { x: 0, y: 120, width: 320, height: 80 }
      );
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await frames.flush();

      expect(screen.getByTestId("tx-form-split-owner-error")).toHaveTextContent(
        "Selecione pelo menos 2 responsáveis para dividir."
      );
      expect(frames.scrollSpy).toHaveBeenCalledWith({ y: 104, animated: true });
      expect(focus).toHaveBeenCalled();
      expect(mockCreateSplit).not.toHaveBeenCalled();

      await fireEvent.press(pill("Maria"));
      expect(screen.queryByTestId("tx-form-split-owner-error")).toBeNull();
    } finally {
      viewFocus.mockRestore();
      frames.restore();
    }
  });

  it("validates every part, focuses the first invalid one and marks the sum", async () => {
    const frames = captureFrames();
    const focus = (TextInput.prototype as unknown as { focus: jest.Mock })
      .focus;
    const announce = jest
      .spyOn(AccessibilityInfo, "sendAccessibilityEvent")
      .mockImplementation(() => undefined);
    try {
      await renderForm(twoOwners);
      await openSplitStep("10000", "3");
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
      await fireEvent.changeText(partInput("me"), "");
      await fireEvent.changeText(partInput("maria"), "2");
      await fireEvent.layout(screen.getByTestId("tx-form-split-row-me"), {
        x: 0,
        y: 300,
        width: 320,
        height: 80,
      });
      focus.mockClear();
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await frames.flush();

      expect(
        screen.getByTestId("tx-form-split-part-me-error")
      ).toHaveTextContent("Informe a sua parte.");
      expect(
        screen.getByTestId("tx-form-split-part-maria-error")
      ).toHaveTextContent(
        "A parte de Maria precisa ter pelo menos 1 centavo por parcela. Reduza as parcelas ou aumente o total."
      );
      expect(screen.getByTestId("tx-form-split-sum-error")).toHaveTextContent(
        "A soma das partes precisa ser igual ao total."
      );
      expect(frames.scrollSpy).toHaveBeenCalledWith({ y: 284, animated: true });
      expect(focus).toHaveBeenCalledTimes(1);

      await fireEvent.changeText(partInput("me"), "5000");
      expect(screen.queryByTestId("tx-form-split-part-me-error")).toBeNull();
      expect(screen.getByTestId("tx-form-split-part-maria-error")).toBeTruthy();
      expect(screen.queryByTestId("tx-form-split-sum-error")).toBeNull();

      await fireEvent.changeText(partInput("maria"), "4000");
      await fireEvent.layout(screen.getByTestId("tx-form-split-sum"), {
        x: 0,
        y: 520,
        width: 320,
        height: 120,
      });
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await frames.flush();
      const sumError = screen.getByTestId("tx-form-split-sum-error");
      expect(sumError).toHaveTextContent(
        "A soma das partes precisa ser igual ao total."
      );
      expect(sumError.props.accessibilityRole).toBe("alert");
      expect(sumError.props.accessible).toBe(true);
      expect(frames.scrollSpy).toHaveBeenLastCalledWith({
        y: 504,
        animated: true,
      });
      expect(announce).toHaveBeenCalledWith(expect.anything(), "focus");
      expect(focus).toHaveBeenCalledTimes(1);

      await fireEvent.press(screen.getByTestId("tx-form-split-mode-equal"));
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
      expect(screen.queryByTestId("tx-form-split-sum-error")).toBeNull();
      expect(mockCreateSplit).not.toHaveBeenCalled();
    } finally {
      announce.mockRestore();
      frames.restore();
    }
  });

  it("scrolls to an equal share smaller than one cent per installment and announces it", async () => {
    const frames = captureFrames();
    const focus = (TextInput.prototype as unknown as { focus: jest.Mock })
      .focus;
    const announce = jest
      .spyOn(AccessibilityInfo, "sendAccessibilityEvent")
      .mockImplementation(() => undefined);
    try {
      await renderForm(twoOwners);
      await openSplitStep("3", "2");
      await fireEvent.layout(screen.getByTestId("tx-form-split-row-maria"), {
        x: 0,
        y: 400,
        width: 320,
        height: 80,
      });
      focus.mockClear();
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await frames.flush();

      const error = screen.getByTestId("tx-form-split-part-maria-error");
      expect(error).toHaveTextContent(
        "A parte de Maria precisa ter pelo menos 1 centavo por parcela. Reduza as parcelas ou aumente o total."
      );
      expect(error.props.accessibilityRole).toBe("alert");
      expect(error.props.accessible).toBe(true);
      expect(frames.scrollSpy).toHaveBeenCalledWith({ y: 384, animated: true });
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith(expect.anything(), "focus");
      expect(mockCreateSplit).not.toHaveBeenCalled();

      frames.scrollSpy.mockClear();
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
      await frames.flush();
      expect(frames.scrollSpy).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
      expect(announce).toHaveBeenCalledTimes(1);
    } finally {
      announce.mockRestore();
      frames.restore();
    }
  });

  it("drops a pending focus whose target disappears so switching modes again does not open the keyboard", async () => {
    const frames = captureFrames();
    const focus = (TextInput.prototype as unknown as { focus: jest.Mock })
      .focus;
    try {
      await renderForm(twoOwners);
      await openSplitStep("10000");
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
      await fireEvent.changeText(partInput("me"), "");
      focus.mockClear();
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-equal"));
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
      await frames.flush();
      await frames.flush();
      await frames.flush();

      expect(focus).not.toHaveBeenCalled();
      expect(frames.scrollSpy).not.toHaveBeenCalled();
    } finally {
      frames.restore();
    }
  });

  it("sends one total part per responsible and confirms a duplicate", async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();
    const sheet = jest.spyOn(sheets, "ModalSheet");
    mockCreateSplit
      .mockRejectedValueOnce(
        new DatabaseError("CONFLICT", "Lançamento duplicado detectado.")
      )
      .mockResolvedValueOnce([]);
    try {
      await renderForm(twoOwners, { onClose, onSuccess }, [cardInvoice]);
      await fireEvent.changeText(
        screen.getByTestId("tx-form-name-input"),
        "Mercado"
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-installments-input"),
        "3"
      );
      await fireEvent.press(screen.getByTestId("tx-form-amount-mode-per"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-amount-input"),
        "1000"
      );
      await fireEvent.press(screen.getByTestId("tx-form-invoice"));
      await fireEvent.press(screen.getByTestId("tx-form-invoice-card"));
      await fireEvent.press(screen.getByTestId("tx-form-due-date"));
      await fireEvent(
        screen.getByTestId("native-date-time-picker"),
        "onChange",
        { type: "set", nativeEvent: {} },
        new Date(2026, 10, 12)
      );
      expect(screen.getByTestId("tx-form-due-date-helper")).toHaveTextContent(
        "1ª parcela na fatura que vence em 17/12"
      );
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      await fireEvent.changeText(
        screen.getByTestId("tx-form-notes-input"),
        "Rachado"
      );
      await enableSplit();
      await fireEvent.press(screen.getByTestId("tx-form-next-button"));
      expect(screen.getByTestId("tx-form-split-summary")).toHaveTextContent(
        "Total: R$ 30.00 · 3x de R$ 10.00"
      );
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
      await fireEvent.changeText(partInput("me"), "2000");
      await fireEvent.changeText(partInput("maria"), "1000");
      await fireEvent.press(screen.getByTestId("tx-form-save-button"));

      await fireEvent.press(
        await screen.findByTestId("tx-form-confirm-duplicate-button")
      );

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      const expected = {
        name: "Mercado",
        type: "EXPENSE",
        totalAmount: 30,
        dueDate: "2026-11-12",
        categoryId: null,
        invoiceId: "card",
        notes: "Rachado",
        parts: [
          {
            ownerId: "me",
            amount: 20,
            installmentsCount: 3,
            amountMode: "total",
            remainderDistribution: "last",
          },
          {
            ownerId: "maria",
            amount: 10,
            installmentsCount: 3,
            amountMode: "total",
            remainderDistribution: "last",
          },
        ],
      };
      expect(mockCreateSplit.mock.calls.map(([, input]) => input)).toEqual([
        { ...expected, allowDuplicate: false },
        { ...expected, allowDuplicate: true },
      ]);
      expect(mockCreateTransaction).not.toHaveBeenCalled();
      expect(onSuccess).toHaveBeenCalledTimes(1);
      sheet.mock.calls
        .findLast(([props]) => props.testID === "transaction-form-modal")?.[0]
        .onDismiss?.();
      expect(mockShowSuccess).toHaveBeenCalledWith({
        message: "Lançamento criado e dividido",
      });
    } finally {
      sheet.mockRestore();
    }
  });

  it("sends equal parts with the remainder distribution chosen for installments", async () => {
    await renderForm(twoOwners);
    await fireEvent.changeText(screen.getByTestId("tx-form-name-input"), "TV");
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-installments-input"),
      "2"
    );
    await fireEvent.press(screen.getByTestId("tx-form-remainder-first"));
    await fireEvent.changeText(
      screen.getByTestId("tx-form-amount-input"),
      "1001"
    );
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await enableSplit();
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(
      within(screen.getByTestId("tx-form-split-row-me")).getByText(
        "2x de R$ 2.50, primeira de R$ 2.51"
      )
    ).toBeTruthy();
    expect(
      within(screen.getByTestId("tx-form-split-row-maria")).getByText(
        "2x de R$ 2.50"
      )
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() => expect(mockCreateSplit).toHaveBeenCalledTimes(1));
    expect(mockCreateSplit.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        totalAmount: 10.01,
        invoiceId: null,
        notes: null,
        allowDuplicate: false,
        parts: [
          expect.objectContaining({
            ownerId: "me",
            amount: 5.01,
            installmentsCount: 2,
            remainderDistribution: "first",
          }),
          expect.objectContaining({ ownerId: "maria", amount: 5 }),
        ],
      })
    );
  });

  it("shows a generic error from the split and keeps the step", async () => {
    mockCreateSplit.mockRejectedValueOnce(
      new DatabaseError(
        "VALIDATION_ERROR",
        "A soma das partes deve ser exatamente igual ao valor total."
      )
    );
    await renderForm(twoOwners);
    await openSplitStep("100");
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    expect(await screen.findByTestId("tx-form-error")).toHaveTextContent(
      "A soma das partes deve ser exatamente igual ao valor total."
    );
    expect(screen.queryByTestId("tx-form-confirm-duplicate-button")).toBeNull();
    expect(screen.getByText("Passo 4 de 4")).toBeTruthy();
  });

  it("hides calculated values but keeps prefilled and typed parts visible", async () => {
    mockIsHidden = true;
    await renderForm(twoOwners);
    await openSplitStep("10001");

    expect(screen.getByTestId("tx-form-split-summary")).toHaveTextContent(
      "Total: R$ •••• · 1x de R$ ••••"
    );
    expect(
      within(screen.getByTestId("tx-form-split-row-me")).getByText("R$ ••••")
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
    expect(partInput("me")).toHaveDisplayValue("50,01");
    await fireEvent.changeText(partInput("maria"), "4000");
    expect(partInput("maria")).toHaveDisplayValue("40,00");
    expect(screen.getByTestId("tx-form-split-sum-status")).toHaveTextContent(
      "Ainda falta valor para completar o total."
    );
    expect(screen.queryByTestId("tx-form-split-sum-value")).toBeNull();
  });

  it("asks before discarding a split draft and keeps it when editing continues", async () => {
    const onClose = jest.fn();
    const alertSpy = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    try {
      await renderForm(threeOwners, { onClose });
      await openSplitStep("10000");
      await fireEvent.press(pill("Maria"));
      await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
      await fireEvent.changeText(partInput("maria"), "1000");

      await fireEvent.press(screen.getByTestId("tx-form-close"));
      expect(alertSpy).toHaveBeenCalledWith(
        "Descartar alterações?",
        "As alterações não salvas serão perdidas.",
        expect.any(Array),
        expect.any(Object)
      );
      alertSpy.mock.calls[0][2]?.[0]?.onPress?.();
      expect(onClose).not.toHaveBeenCalled();
      expect(pill("Maria")).toBeChecked();
      expect(partInput("maria")).toHaveDisplayValue("10,00");
      expect(screen.getByTestId("tx-form-split-mode-custom")).toBeSelected();

      await fireEvent.press(screen.getByTestId("tx-form-close"));
      alertSpy.mock.calls[1][2]?.[1]?.onPress?.();
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      alertSpy.mockRestore();
    }
  });

  it("keeps the single responsible flow unchanged", async () => {
    mockCreateTransaction.mockResolvedValueOnce({} as never);
    await renderForm(twoOwners);
    await fillFirstSteps("10000");
    await fireEvent.press(screen.getByTestId("tx-form-owner"));
    await fireEvent.press(screen.getByTestId("tx-form-owner-maria"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() =>
      expect(mockCreateTransaction).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ ownerId: "maria", amount: 100 })
      )
    );
    expect(mockCreateSplit).not.toHaveBeenCalled();
  });

  it("creates the split only once when save and save anyway are pressed twice", async () => {
    const onClose = jest.fn();
    mockCreateSplit
      .mockRejectedValueOnce(
        new DatabaseError("CONFLICT", "Lançamento duplicado detectado.")
      )
      .mockResolvedValueOnce([]);
    await renderForm(twoOwners, { onClose });
    await openSplitStep("100");

    await pressTwice("tx-form-save-button");
    expect(mockCreateSplit).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByTestId("tx-form-confirm-duplicate-button")
    ).toBeTruthy();

    await pressTwice("tx-form-confirm-duplicate-button");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mockCreateSplit).toHaveBeenCalledTimes(2);
    expect(mockCreateSplit.mock.calls[1][1].allowDuplicate).toBe(true);
  });

  it("creates a single responsible entry only once when save is pressed twice", async () => {
    const onClose = jest.fn();
    mockCreateTransaction.mockResolvedValueOnce({} as never);
    await renderForm(twoOwners, { onClose });
    await fillFirstSteps("10000");

    await pressTwice("tx-form-save-button");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(mockCreateTransaction).toHaveBeenCalledTimes(1);
  });

  it("allows saving again after a failed validation", async () => {
    await renderForm(threeOwners);
    await openSplitStep("100");
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    expect(screen.getByTestId("tx-form-split-owner-error")).toBeTruthy();

    await fireEvent.press(pill("Maria"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockCreateSplit).toHaveBeenCalledTimes(1));
  });

  it("splits a per installment amount so every month matches the preview", async () => {
    await renderForm(twoOwners);
    await fillAmountStep("1001", "3", { perInstallment: true });

    expect(screen.getByTestId("tx-form-split-summary")).toHaveTextContent(
      "Total: R$ 30.03 · 3x de R$ 10.01"
    );
    const meRow = screen.getByTestId("tx-form-split-row-me");
    const mariaRow = screen.getByTestId("tx-form-split-row-maria");
    expect(within(meRow).getByText("R$ 15.03")).toBeTruthy();
    expect(within(meRow).getByText("3x de R$ 5.01")).toBeTruthy();
    expect(within(mariaRow).getByText("R$ 15.00")).toBeTruthy();
    expect(within(mariaRow).getByText("3x de R$ 5.00")).toBeTruthy();
    expect(screen.getByTestId("tx-form-split-remainder")).toHaveTextContent(
      "1 centavo a mais por parcela para você."
    );

    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockCreateSplit).toHaveBeenCalledTimes(1));
    expect(mockCreateSplit.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        totalAmount: 30.03,
        parts: [
          {
            ownerId: "me",
            amount: 5.01,
            installmentsCount: 3,
            amountMode: "per_installment",
            remainderDistribution: "last",
          },
          {
            ownerId: "maria",
            amount: 5,
            installmentsCount: 3,
            amountMode: "per_installment",
            remainderDistribution: "last",
          },
        ],
      })
    );
  });

  it("ignores the hidden remainder choice in per installment mode", async () => {
    await renderForm(twoOwners);
    await fillAmountStep("1001", "3", {
      perInstallment: true,
      remainderFirst: true,
    });
    await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
    expect(partInput("me")).toHaveDisplayValue("15,03");
    expect(partInput("maria")).toHaveDisplayValue("15,00");
    await fireEvent.changeText(partInput("me"), "2000");
    await fireEvent.changeText(partInput("maria"), "1003");
    expect(
      within(screen.getByTestId("tx-form-split-row-me")).getByText(
        "3x de R$ 6.66, últimas 2 de R$ 6.67"
      )
    ).toBeTruthy();
    expect(
      within(screen.getByTestId("tx-form-split-row-maria")).getByText(
        "3x de R$ 3.34, última de R$ 3.35"
      )
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    await waitFor(() => expect(mockCreateSplit).toHaveBeenCalledTimes(1));
    expect(
      mockCreateSplit.mock.calls[0][1].parts.map((part) => [
        part.amount,
        part.amountMode,
        part.remainderDistribution,
      ])
    ).toEqual([
      [20, "total", "last"],
      [10.03, "total", "last"],
    ]);
  });

  it("shows when the last installment of a part differs", async () => {
    await renderForm(twoOwners);
    await fillAmountStep("2000", "3");

    expect(
      within(screen.getByTestId("tx-form-split-row-me")).getByText(
        "3x de R$ 3.33, última de R$ 3.34"
      )
    ).toBeTruthy();
  });

  it("clears the duplicate confirmation when the split mode changes", async () => {
    mockCreateSplit.mockRejectedValueOnce(
      new DatabaseError("CONFLICT", "Lançamento duplicado detectado.")
    );
    await renderForm(twoOwners);
    await openSplitStep("100");
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));
    expect(
      await screen.findByTestId("tx-form-confirm-duplicate-button")
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId("tx-form-split-mode-custom"));
    expect(screen.queryByTestId("tx-form-confirm-duplicate-button")).toBeNull();
  });

  it("sends the chosen category with the split", async () => {
    const food: Category = {
      id: "food",
      name: "Alimentação",
      color: null,
      icon: null,
      budget: null,
      transactionsCount: 0,
      budgetsEndingCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    await renderForm(twoOwners, {}, [], [food]);
    await fillFirstSteps("100");
    await fireEvent.press(screen.getByTestId("tx-form-category"));
    await fireEvent.press(screen.getByTestId("tx-form-category-food"));
    await enableSplit();
    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    await waitFor(() => expect(mockCreateSplit).toHaveBeenCalledTimes(1));
    expect(mockCreateSplit.mock.calls[0][1].categoryId).toBe("food");
  });
});
