import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { type SQLiteDatabase } from "expo-sqlite";
import { AccessibilityInfo, Alert, StyleSheet, TextInput } from "react-native";
import {
  createContribution,
  createInvestment,
  getContributionById,
  getInvestmentById,
  type InvestmentContribution,
  listContributions,
} from "../../../database";
import { DatabaseError } from "../../../database/errors";
import { createTestDatabase } from "../../../../tests/helpers/inMemorySqlite";
import {
  createInvestmentsQueryClient,
  INVESTMENTS_NOW,
  renderInvestments,
} from "../../../../tests/helpers/renderInvestments";
import { queryKeys } from "../../../shared/query/queryKeys";
import { useDatabase } from "../../../state/database";
import { dateToKey } from "../utils/investmentHelpers";
import { ContributionFormModal } from "./ContributionFormModal";

const mockShowSuccess = jest.fn();
jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, clear: jest.fn() }),
}));

describe("ContributionFormModal", () => {
  let db: SQLiteDatabase;
  let client: QueryClient;
  let invalidate: jest.SpyInstance;
  let investmentId: string;
  const onClose = jest.fn();

  beforeEach(async () => {
    jest.setSystemTime(INVESTMENTS_NOW);
    db = await createTestDatabase();
    jest.mocked(useDatabase).mockReturnValue(db);
    investmentId = (await createInvestment(db, { name: "Tesouro" })).id;
    client = createInvestmentsQueryClient();
    invalidate = jest.spyOn(client, "invalidateQueries");
    onClose.mockClear();
    mockShowSuccess.mockClear();
    jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    client.clear();
    await db.closeAsync();
  });

  async function open(
    contribution: InvestmentContribution | null = null,
    options: { hidden?: boolean } = {}
  ) {
    return renderInvestments(
      <ContributionFormModal
        visible
        investmentId={investmentId}
        contribution={contribution}
        onClose={onClose}
      />,
      { client, hidden: options.hidden }
    );
  }

  async function seed(
    notes: string | null = "Mensal"
  ): Promise<InvestmentContribution> {
    return createContribution(db, {
      investmentId,
      amount: 250.75,
      contributedAt: "2026-10-05",
      notes,
    });
  }

  function pickDate(date: Date) {
    const picker = screen.getByTestId("native-date-time-picker");
    return fireEvent(picker, "change", { type: "set" }, date);
  }

  it("registers a contribution dated today with trimmed notes", async () => {
    await open();
    expect(
      screen.getByRole("header", { name: "Registrar aporte" })
    ).toBeTruthy();
    expect(screen.queryByTestId("contribution-delete-button")).toBeNull();
    expect(screen.getByTestId("contribution-notes-input").props.maxLength).toBe(
      500
    );
    expect(screen.getByText("15/11/2026")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "50000"
    );
    await fireEvent.changeText(
      screen.getByTestId("contribution-notes-input"),
      "  Salário  "
    );
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(await listContributions(db, investmentId)).toEqual([
      expect.objectContaining({
        amount: 500,
        contributedAt: "2026-11-15",
        notes: "Salário",
      }),
    ]);
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Aporte registrado",
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.investments.all(),
    });
  });

  it("blocks future dates and accepts a past date chosen in the picker", async () => {
    await open();
    await fireEvent.press(screen.getByTestId("contribution-date-field"));
    const picker = screen.getByTestId("native-date-time-picker");
    expect(dateToKey(picker.props.maximumDate)).toBe("2026-11-15");
    await pickDate(new Date(2026, 10, 2, 9));
    expect(screen.getByText("02/11/2026")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "1000"
    );
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await listContributions(db, investmentId))[0]).toMatchObject({
      contributedAt: "2026-11-02",
      notes: null,
    });
  });

  it("requires a value above zero, shows the error by the field and focuses it", async () => {
    await open();
    const focus = (TextInput.prototype as unknown as { focus: jest.Mock })
      .focus;
    focus.mockClear();
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(screen.getByTestId("contribution-amount-error")).toHaveTextContent(
      "Informe um valor maior que zero."
    );
    expect(focus).toHaveBeenCalledTimes(1);
    expect(await listContributions(db, investmentId)).toEqual([]);
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "100"
    );
    expect(screen.queryByTestId("contribution-amount-error")).toBeNull();
  });

  it("keeps the typed values and shows the database message when saving fails", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "100"
    );
    jest
      .spyOn(db, "runAsync")
      .mockRejectedValueOnce(new DatabaseError("NOT_FOUND", "Sumiu."));
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sumiu.");
    expect(screen.getByTestId("contribution-amount-input").props.value).toBe(
      "1,00"
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("uses the generic message for unexpected failures and the busy label while registering", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "100"
    );
    jest
      .spyOn(db, "getFirstAsync")
      .mockImplementationOnce(() => new Promise(() => undefined));
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(await screen.findByText("Registrando aporte…")).toBeTruthy();
    expect(
      screen.getByTestId("contribution-submit-button").props.accessibilityState
    ).toMatchObject({ busy: true, disabled: true });
  });

  it("falls back to a generic message when the failure is unexpected", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "100"
    );
    jest.spyOn(db, "runAsync").mockRejectedValueOnce(new Error("disk"));
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(
      await screen.findByTestId("contribution-form-error")
    ).toHaveTextContent("Não foi possível salvar o aporte. Tente novamente.");
  });

  it("ignores a second save fired before re-render and close requests while busy", async () => {
    await open();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "100"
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
    const button = screen.getByTestId("contribution-submit-button");
    await act(async () => {
      await Promise.all([fireEvent.press(button), fireEvent.press(button)]);
    });
    expect(runSpy).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId("modal-sheet-backdrop"));
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("prefills the edit form and saves the changed amount, date and notes", async () => {
    const contribution = await seed();
    await open(contribution);
    expect(screen.getByRole("header", { name: "Editar aporte" })).toBeTruthy();
    expect(screen.getByText("Salvar aporte")).toBeTruthy();
    expect(screen.getByTestId("contribution-amount-input").props.value).toBe(
      "250,75"
    );
    expect(screen.getByText("05/10/2026")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByTestId("contribution-amount-input"),
      "30000"
    );
    await fireEvent.changeText(
      screen.getByTestId("contribution-notes-input"),
      ""
    );
    await fireEvent.press(screen.getByTestId("contribution-date-field"));
    await pickDate(new Date(2026, 9, 6, 9));
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await getContributionById(db, contribution.id)).toMatchObject({
      amount: 300,
      contributedAt: "2026-10-06",
      notes: null,
    });
    expect(mockShowSuccess).toHaveBeenCalledWith({
      message: "Aporte atualizado",
    });
  });

  it("shows the saving label while updating", async () => {
    const contribution = await seed();
    await open(contribution);
    jest
      .spyOn(db, "getFirstAsync")
      .mockImplementationOnce(() => new Promise(() => undefined));
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(await screen.findByText("Salvando aporte…")).toBeTruthy();
  });

  it("keeps the stored amount when editing with hidden values and an empty field", async () => {
    const contribution = await seed();
    await open(contribution, { hidden: true });
    const amount = screen.getByTestId("contribution-amount-input");
    expect(amount.props.value).toBe("");
    expect(amount.props.placeholder).toBe("Deixe vazio para manter");
    await fireEvent.changeText(
      screen.getByTestId("contribution-notes-input"),
      "Novo"
    );
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await getContributionById(db, contribution.id)).toMatchObject({
      amount: 250.75,
      notes: "Novo",
    });
  });

  it("still requires an amount when creating with hidden values", async () => {
    await open(null, { hidden: true });
    expect(
      screen.getByTestId("contribution-amount-input").props.placeholder
    ).toBe("0,00");
    await fireEvent.press(screen.getByTestId("contribution-submit-button"));
    expect(screen.getByTestId("contribution-amount-error")).toBeTruthy();
  });

  it("closes immediately when nothing changed and confirms before discarding edits", async () => {
    await open();
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(Alert.alert).not.toHaveBeenCalled();
    await fireEvent.changeText(
      screen.getByTestId("contribution-notes-input"),
      "x"
    );
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(Alert.alert).toHaveBeenCalledWith(
      "Descartar alterações no aporte?",
      "As alterações não salvas serão perdidas.",
      expect.any(Array),
      expect.objectContaining({ cancelable: true })
    );
    jest.mocked(Alert.alert).mock.calls[0][2]![1].onPress!();
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("marks a changed date as an unsaved change", async () => {
    await open();
    await fireEvent.press(screen.getByTestId("contribution-date-field"));
    await pickDate(new Date(2026, 10, 1, 9));
    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    expect(Alert.alert).toHaveBeenCalledTimes(1);
  });

  it("lets the form scroll area shrink instead of using a fixed height", async () => {
    await open();
    expect(
      StyleSheet.flatten(
        screen.getByTestId("contribution-form-scroll").props.style
      )
    ).toEqual({ flexShrink: 1 });
  });

  describe("deleting", () => {
    it("moves the screen reader focus to the confirmation question", async () => {
      const contribution = await seed();
      const focus = jest
        .spyOn(AccessibilityInfo, "sendAccessibilityEvent")
        .mockImplementation(() => undefined);
      await open(contribution);
      expect(focus).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByTestId("contribution-delete-button"));
      expect(focus).toHaveBeenCalledTimes(1);
      const [target, event] = focus.mock.calls[0];
      expect(event).toBe("focus");
      expect(target).toBeTruthy();
    });

    it("asks with the amount and date, then lets the user go back", async () => {
      const contribution = await seed();
      await open(contribution);
      await fireEvent.press(screen.getByTestId("contribution-delete-button"));
      expect(
        screen.getByText(
          "Excluir o aporte de R$ 250,75 de 05/10/2026? O total investido será recalculado.",
          { exact: false }
        )
      ).toBeTruthy();
      expect(screen.queryByTestId("contribution-submit-button")).toBeNull();
      await fireEvent.press(
        screen.getByTestId("contribution-delete-confirm-box-back")
      );
      expect(screen.getByTestId("contribution-submit-button")).toBeTruthy();
    });

    it("omits the amount while values are hidden", async () => {
      const contribution = await seed();
      await open(contribution, { hidden: true });
      await fireEvent.press(screen.getByTestId("contribution-delete-button"));
      expect(
        screen.getByText(
          "Excluir o aporte de 05/10/2026? O total investido será recalculado."
        )
      ).toBeTruthy();
    });

    it("deletes, closes and shows the neutral snackbar", async () => {
      const contribution = await seed();
      await open(contribution);
      await fireEvent.press(screen.getByTestId("contribution-delete-button"));
      await fireEvent.press(
        screen.getByTestId("contribution-delete-confirm-box-confirm")
      );
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
      expect(await getContributionById(db, contribution.id)).toBeNull();
      expect(
        (await getInvestmentById(db, investmentId))!.totalContributed
      ).toBe(0);
      expect(mockShowSuccess).toHaveBeenCalledWith({
        message: "Aporte excluído",
      });
    });

    it("shows an alert and keeps the confirmation when deleting fails", async () => {
      const contribution = await seed();
      await open(contribution);
      await fireEvent.press(screen.getByTestId("contribution-delete-button"));
      jest.spyOn(db, "runAsync").mockRejectedValueOnce(new Error("locked"));
      await fireEvent.press(
        screen.getByTestId("contribution-delete-confirm-box-confirm")
      );
      expect(
        await screen.findByTestId("contribution-form-error")
      ).toHaveTextContent(
        "Não foi possível excluir o aporte. Tente novamente."
      );
      expect(
        screen.getByTestId("contribution-delete-confirm-box")
      ).toBeTruthy();
    });

    it("shows the busy label while excluding", async () => {
      const contribution = await seed();
      await open(contribution);
      await fireEvent.press(screen.getByTestId("contribution-delete-button"));
      jest
        .spyOn(db, "getFirstAsync")
        .mockImplementationOnce(() => new Promise(() => undefined));
      await fireEvent.press(
        screen.getByTestId("contribution-delete-confirm-box-confirm")
      );
      expect(await screen.findByText("Excluindo aporte…")).toBeTruthy();
    });
  });
});
