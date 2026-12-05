import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { type SQLiteDatabase } from "expo-sqlite";
import { AccessibilityInfo, Alert, StyleSheet, TextInput } from "react-native";
import {
  createContribution,
  createInvestment,
  getInvestmentById,
  type Investment,
  listInvestments,
} from "../../../database";
import { DatabaseError } from "../../../database/errors";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createInvestmentsQueryClient,
  INVESTMENTS_NOW,
  renderInvestments,
} from "../../../../tests/helpers/renderInvestments";
import { useDatabase } from "../../../state/database";
import { queryKeys } from "../../../shared/query/queryKeys";
import { InvestmentFormModal } from "./InvestmentFormModal";

const mockShowSuccess = jest.fn();
jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));

describe("InvestmentFormModal", () => {
  let db: SQLiteDatabase;
  let client: QueryClient;
  let invalidate: jest.SpyInstance;
  const onClose = jest.fn();
  const onDeleted = jest.fn();

  beforeEach(async () => {
    jest.setSystemTime(INVESTMENTS_NOW);
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    client = createInvestmentsQueryClient();
    invalidate = jest.spyOn(client, "invalidateQueries");
    onClose.mockClear();
    onDeleted.mockClear();
    mockShowSuccess.mockClear();
    jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    client.clear();
    await db.closeAsync();
  });

  async function open(
    investment: Investment | null = null,
    options: { hidden?: boolean } = {}
  ) {
    return renderInvestments(
      <InvestmentFormModal
        visible
        investment={investment}
        onClose={onClose}
        onDeleted={onDeleted}
      />,
      { client, hidden: options.hidden }
    );
  }

  async function seed(contributions = 0): Promise<Investment> {
    const created = await createInvestment(db, {
      name: "Tesouro Selic",
      type: "Renda fixa",
      institution: "Banco",
      currentBalance: 1500.5,
      notes: "Reserva",
    });
    for (let index = 0; index < contributions; index++) {
      await createContribution(db, {
        investmentId: created.id,
        amount: 100,
        contributedAt: "2026-11-04",
      });
    }
    return (await getInvestmentById(db, created.id))!;
  }

  it("lets the form scroll area shrink instead of using a fixed height", async () => {
    await open();
    const scroll = screen.getByTestId("investment-form-scroll");
    expect(StyleSheet.flatten(scroll.props.style)).toEqual({ flexShrink: 1 });
  });

  it("creates an investment, normalizes optional fields and confirms without personal data", async () => {
    await open();
    expect(screen.getByText("Novo investimento")).toBeTruthy();
    expect(screen.getByText("Cadastrar investimento")).toBeTruthy();
    expect(screen.queryByTestId("investment-delete-button")).toBeNull();
    expect(screen.getByTestId("investment-name-input").props.maxLength).toBe(
      120
    );
    expect(screen.getByTestId("investment-type-input").props.maxLength).toBe(
      60
    );
    expect(
      screen.getByTestId("investment-institution-input").props.maxLength
    ).toBe(80);
    expect(screen.getByTestId("investment-notes-input").props.maxLength).toBe(
      500
    );
    expect(
      screen.getByText(
        "Valor atual do investimento. Os aportes não alteram este valor; atualize quando quiser."
      )
    ).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "  Tesouro Selic 2029 "
    );
    await fireEvent.changeText(
      screen.getByTestId("investment-type-input"),
      " Renda fixa "
    );
    await fireEvent.changeText(
      screen.getByTestId("investment-institution-input"),
      "   "
    );
    await fireEvent.changeText(
      screen.getByTestId("investment-balance-input"),
      "250050"
    );
    await fireEvent.changeText(
      screen.getByTestId("investment-notes-input"),
      "Reserva"
    );
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const [saved] = await listInvestments(db);
    expect(saved).toMatchObject({
      name: "Tesouro Selic 2029",
      type: "Renda fixa",
      institution: null,
      currentBalance: 2500.5,
      notes: "Reserva",
    });
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Investimento criado",
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.investments.all(),
    });
  });

  it("stores a zero balance when the field is left empty", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "Ações"
    );
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await listInvestments(db))[0].currentBalance).toBe(0);
  });

  it("shows the name error next to the field, focuses it and clears it on typing", async () => {
    await open();
    const input = screen.getByTestId("investment-name-input");
    const focus = (TextInput.prototype as unknown as { focus: jest.Mock })
      .focus;
    focus.mockClear();
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    expect(screen.getByTestId("investment-name-error")).toHaveTextContent(
      "Informe o nome do investimento."
    );
    expect(focus).toHaveBeenCalledTimes(1);
    expect(input.props.accessibilityHint).toBeUndefined();
    expect(await listInvestments(db)).toEqual([]);
    await fireEvent.changeText(input, "A");
    expect(screen.queryByTestId("investment-name-error")).toBeNull();
  });

  it("keeps the typed values and shows the database message when saving fails", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "Fundo"
    );
    jest
      .spyOn(db, "runAsync")
      .mockRejectedValueOnce(
        new DatabaseError("VALIDATION_ERROR", "Nome já usado.")
      );
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Nome já usado.");
    expect(screen.getByTestId("investment-name-input").props.value).toBe(
      "Fundo"
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(mockShowSuccess).not.toHaveBeenCalled();
    expect(screen.getByText("Cadastrar investimento")).toBeTruthy();
  });

  it("uses the generic message for unexpected save failures", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "Fundo"
    );
    jest.spyOn(db, "runAsync").mockRejectedValueOnce(new Error("disk"));
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    expect(
      await screen.findByTestId("investment-form-error")
    ).toHaveTextContent(
      "Não foi possível salvar o investimento. Tente novamente."
    );
  });

  it("disables the action with a busy state while saving and ignores repeated presses", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "Fundo"
    );
    let release: () => void = () => undefined;
    const original = db.runAsync.bind(db);
    const runSpy = jest
      .spyOn(db, "runAsync")
      .mockImplementation(async (...args: Parameters<typeof original>) => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return original(...args);
      });
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    const button = await screen.findByTestId("investment-submit-button");
    expect(button.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
    expect(screen.getByText("Cadastrando investimento…")).toBeTruthy();
    await fireEvent.press(button);
    expect(runSpy).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it("ignores a second save fired before the screen re-renders and a close request while busy", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "Fundo"
    );
    let release: () => void = () => undefined;
    const original = db.runAsync.bind(db);
    const runSpy = jest
      .spyOn(db, "runAsync")
      .mockImplementation(async (...args: Parameters<typeof original>) => {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return original(...args);
      });
    const button = screen.getByTestId("investment-submit-button");
    await act(async () => {
      await Promise.all([fireEvent.press(button), fireEvent.press(button)]);
    });
    expect(runSpy).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("prefills the edit form and saves changes, clearing optional fields", async () => {
    const investment = await seed();
    await open(investment);
    expect(screen.getByText("Editar investimento")).toBeTruthy();
    expect(screen.getByText("Salvar investimento")).toBeTruthy();
    expect(screen.getByTestId("investment-name-input").props.value).toBe(
      "Tesouro Selic"
    );
    expect(screen.getByTestId("investment-balance-input").props.value).toBe(
      "1.500,50"
    );
    await fireEvent.changeText(screen.getByTestId("investment-type-input"), "");
    await fireEvent.changeText(
      screen.getByTestId("investment-balance-input"),
      "200000"
    );
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await getInvestmentById(db, investment.id)).toMatchObject({
      type: null,
      institution: "Banco",
      currentBalance: 2000,
      notes: "Reserva",
    });
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Investimento atualizado",
    });
  });

  it("shows the saving label while updating", async () => {
    const investment = await seed();
    await open(investment);
    jest
      .spyOn(db, "getFirstAsync")
      .mockImplementationOnce(() => new Promise(() => undefined));
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    expect(await screen.findByText("Salvando investimento…")).toBeTruthy();
  });

  it("keeps the stored balance when editing with hidden values and an empty field", async () => {
    const investment = await seed();
    await open(investment, { hidden: true });
    const balance = screen.getByTestId("investment-balance-input");
    expect(balance.props.value).toBe("");
    expect(balance.props.placeholder).toBe("Deixe vazio para manter");
    await fireEvent.changeText(
      screen.getByTestId("investment-name-input"),
      "Tesouro IPCA"
    );
    await fireEvent.press(screen.getByTestId("investment-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await getInvestmentById(db, investment.id)).toMatchObject({
      name: "Tesouro IPCA",
      currentBalance: 1500.5,
    });
  });

  it("renders nothing while hidden", async () => {
    await renderInvestments(
      <InvestmentFormModal
        visible={false}
        investment={null}
        onClose={onClose}
      />,
      { client }
    );
    expect(screen.queryByTestId("investment-name-input")).toBeNull();
  });

  it("closes immediately when nothing changed", async () => {
    await open();
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe("discarding changes", () => {
    async function dirty() {
      await open();
      await fireEvent.changeText(
        screen.getByTestId("investment-name-input"),
        "Algo"
      );
    }

    it("asks before discarding from the X, the backdrop and the system request", async () => {
      await dirty();
      for (const trigger of [
        () => fireEvent.press(screen.getByTestId("modal-sheet-close")),
        () => fireEvent.press(screen.getByTestId("modal-sheet-backdrop")),
        () =>
          fireEvent(
            screen.getByTestId("investment-form-modal"),
            "requestClose"
          ),
      ]) {
        jest.mocked(Alert.alert).mockClear();
        await trigger();
        expect(Alert.alert).toHaveBeenCalledWith(
          "Descartar alterações no investimento?",
          "As alterações não salvas serão perdidas.",
          [
            expect.objectContaining({ text: "Continuar editando" }),
            expect.objectContaining({ text: "Descartar alterações" }),
          ],
          expect.objectContaining({ cancelable: true })
        );
        const [, , buttons, options] = jest.mocked(Alert.alert).mock.calls[0];
        buttons![0].onPress!();
        expect(options).toBeDefined();
      }
      expect(onClose).not.toHaveBeenCalled();
    });

    it("does not stack dialogs and discards on confirmation", async () => {
      await dirty();
      await fireEvent.press(screen.getByTestId("modal-sheet-close"));
      await fireEvent.press(screen.getByTestId("modal-sheet-close"));
      expect(Alert.alert).toHaveBeenCalledTimes(1);
      jest.mocked(Alert.alert).mock.calls[0][2]![1].onPress!();
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("allows asking again after the dialog is dismissed", async () => {
      await dirty();
      await fireEvent.press(screen.getByTestId("modal-sheet-close"));
      jest.mocked(Alert.alert).mock.calls[0][3]!.onDismiss!();
      await fireEvent.press(screen.getByTestId("modal-sheet-close"));
      expect(Alert.alert).toHaveBeenCalledTimes(2);
    });
  });

  describe("deleting", () => {
    it.each([
      [0, "Excluir o investimento Tesouro Selic?"],
      [
        1,
        "Excluir o investimento Tesouro Selic? O aporte registrado também será excluído.",
      ],
      [
        3,
        "Excluir o investimento Tesouro Selic? 3 aportes registrados também serão excluídos.",
      ],
    ])("asks for confirmation with %i contributions", async (count, text) => {
      const investment = await seed(count);
      await open(investment);
      await fireEvent.press(screen.getByTestId("investment-delete-button"));
      expect(screen.getByTestId("investment-delete-confirm-box")).toBeTruthy();
      expect(screen.getByText(text)).toBeTruthy();
      expect(screen.queryByTestId("investment-submit-button")).toBeNull();
      await fireEvent.press(
        screen.getByTestId("investment-delete-confirm-box-back")
      );
      expect(screen.getByTestId("investment-submit-button")).toBeTruthy();
      expect(await getInvestmentById(db, investment.id)).not.toBeNull();
    });

    it("deletes with cascade, closes, notifies and shows the neutral snackbar", async () => {
      const investment = await seed(2);
      await open(investment);
      await fireEvent.press(screen.getByTestId("investment-delete-button"));
      await fireEvent.press(
        screen.getByTestId("investment-delete-confirm-box-confirm")
      );
      await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(await getInvestmentById(db, investment.id)).toBeNull();
      expect(mockShowSuccess).toHaveBeenCalledWith({
        message: "Investimento excluído",
      });
    });

    it("moves the screen reader focus to the confirmation question", async () => {
      const investment = await seed();
      const focus = jest
        .spyOn(AccessibilityInfo, "sendAccessibilityEvent")
        .mockImplementation(() => undefined);
      await open(investment);
      expect(focus).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByTestId("investment-delete-button"));
      expect(focus).toHaveBeenCalledTimes(1);
      const [target, event] = focus.mock.calls[0];
      expect(event).toBe("focus");
      expect(target).toBeTruthy();
    });

    it("refreshes the list but not the deleted investment's own queries", async () => {
      const investment = await seed();
      const otherId = "other";
      client.setQueryData(queryKeys.investments.all(), []);
      client.setQueryData(queryKeys.investments.detail(investment.id), null);
      client.setQueryData(
        queryKeys.investments.contributions(investment.id),
        []
      );
      client.setQueryData(queryKeys.investments.detail(otherId), null);
      await open(investment);
      await fireEvent.press(screen.getByTestId("investment-delete-button"));
      await fireEvent.press(
        screen.getByTestId("investment-delete-confirm-box-confirm")
      );
      await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
      const invalidated = (key: readonly unknown[]) =>
        client.getQueryState(key)?.isInvalidated;
      expect(invalidated(queryKeys.investments.all())).toBe(true);
      expect(invalidated(queryKeys.investments.detail(otherId))).toBe(true);
      expect(invalidated(queryKeys.investments.detail(investment.id))).toBe(
        false
      );
      expect(
        invalidated(queryKeys.investments.contributions(investment.id))
      ).toBe(false);
    });

    it("closes without a deleted callback when none is provided", async () => {
      const investment = await seed();
      await renderInvestments(
        <InvestmentFormModal
          visible
          investment={investment}
          onClose={onClose}
        />,
        { client }
      );
      await fireEvent.press(screen.getByTestId("investment-delete-button"));
      await fireEvent.press(
        screen.getByTestId("investment-delete-confirm-box-confirm")
      );
      await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it("shows the busy label, then an alert when deleting fails, keeping the confirmation", async () => {
      const investment = await seed();
      await open(investment);
      await fireEvent.press(screen.getByTestId("investment-delete-button"));
      jest
        .spyOn(db, "withExclusiveTransactionAsync")
        .mockRejectedValueOnce(new Error("locked"));
      await fireEvent.press(
        screen.getByTestId("investment-delete-confirm-box-confirm")
      );
      expect(
        await screen.findByTestId("investment-form-error")
      ).toHaveTextContent(
        "Não foi possível excluir o investimento. Tente novamente."
      );
      expect(screen.getByTestId("investment-delete-confirm-box")).toBeTruthy();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("shows the excluding label while the deletion runs", async () => {
      const investment = await seed();
      await open(investment);
      await fireEvent.press(screen.getByTestId("investment-delete-button"));
      jest
        .spyOn(db, "withExclusiveTransactionAsync")
        .mockImplementationOnce(() => new Promise(() => undefined));
      await fireEvent.press(
        screen.getByTestId("investment-delete-confirm-box-confirm")
      );
      expect(await screen.findByText("Excluindo investimento…")).toBeTruthy();
      expect(
        screen.getByTestId("investment-delete-confirm-box-confirm").props
          .accessibilityState
      ).toMatchObject({ busy: true, disabled: true });
    });
  });
});
