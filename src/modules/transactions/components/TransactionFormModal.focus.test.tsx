import { fireEvent, render, screen } from "@testing-library/react-native";
import * as SQLite from "expo-sqlite";
import { createTransaction, type Owner } from "../../../database";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { TransactionFormModal } from "./TransactionFormModal";

jest.mock("../../../database", () => ({
  ...jest.requireActual<typeof import("../../../database")>(
    "../../../database"
  ),
  createTransaction: jest.fn(),
}));
jest.mock("../../../state/database", () => ({ useDatabase: jest.fn() }));
jest.mock("../../../state/snackbar", () => ({
  useSnackbar: () => ({ showSuccess: jest.fn(), clear: jest.fn() }),
}));
jest.mock("../../../state/privacy", () => ({
  useMoney: jest.fn(),
  usePrivacy: () => ({ isHidden: false }),
}));
// Simulates a select that has not attached its ref (not mounted yet), the
// state the focus effect guards against with `if (!input) return`.
jest.mock("./TransactionSelect", () => ({
  TransactionSelect: ({
    testID,
    onChange,
  }: {
    testID: string;
    onChange: (id: string) => void;
  }) => {
    const { TouchableOpacity: Touchable } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return (
      <Touchable testID={`${testID}-clear`} onPress={() => onChange("")} />
    );
  },
}));

const owners: Owner[] = [
  {
    id: "owner-1",
    name: "Eu",
    isSelf: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("TransactionFormModal focus guard", () => {
  it("does not schedule a focus frame when the invalid field has no mounted input", async () => {
    jest.mocked(useDatabase).mockReturnValue({} as SQLite.SQLiteDatabase);
    jest
      .mocked(useMoney)
      .mockReturnValue((value: number) => `R$ ${value.toFixed(2)}`);
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={null}
        categories={[]}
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
    await fireEvent.press(screen.getByTestId("tx-form-owner-clear"));

    const frameSpy = jest.spyOn(globalThis, "requestAnimationFrame");
    await fireEvent.press(screen.getByTestId("tx-form-save-button"));

    expect(frameSpy).not.toHaveBeenCalled();
    expect(createTransaction).not.toHaveBeenCalled();
    frameSpy.mockRestore();
  });

  it("cancels a pending focus frame when the form unmounts", async () => {
    jest.mocked(useDatabase).mockReturnValue({} as SQLite.SQLiteDatabase);
    jest
      .mocked(useMoney)
      .mockReturnValue((value: number) => `R$ ${value.toFixed(2)}`);
    const requestFrame = jest
      .spyOn(globalThis, "requestAnimationFrame")
      .mockReturnValue(91);
    const cancelFrame = jest
      .spyOn(globalThis, "cancelAnimationFrame")
      .mockImplementation(() => undefined);
    await render(
      <TransactionFormModal
        visible
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        editingItem={null}
        categories={[]}
        owners={owners}
        invoices={[]}
      />
    );

    await fireEvent.press(screen.getByTestId("tx-form-next-button"));
    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(cancelFrame).not.toHaveBeenCalledWith(91);

    await screen.unmount();

    expect(cancelFrame).toHaveBeenCalledWith(91);
    requestFrame.mockRestore();
    cancelFrame.mockRestore();
  });
});
