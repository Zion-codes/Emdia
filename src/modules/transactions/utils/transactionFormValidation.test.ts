import {
  firstTransactionFormError,
  validateTransactionForm,
} from "./transactionFormValidation";

describe("validateTransactionForm", () => {
  it("reports all required errors in visual order", () => {
    const errors = validateTransactionForm({
      name: " ",
      amount: "abc",
      installments: "0",
      owner: "",
    });

    expect(errors).toEqual({
      name: "Informe o nome do lançamento.",
      installments: "Informe entre 1 e 360 parcelas.",
      amount:
        "Use até duas casas decimais, como 12,50 ou 12.50. Para milhares, digite 1234 ou 1.234,00.",
      owner: "Selecione um responsável.",
    });
    expect(firstTransactionFormError(errors)).toBe("name");
    expect(
      firstTransactionFormError({ installments: "erro", amount: "erro" })
    ).toBe("installments");
    expect(firstTransactionFormError({})).toBeNull();
  });

  it.each(["0", "0,00", "0.00", "-1"])(
    "rejects non-positive amount %s",
    (amount) => {
      expect(
        validateTransactionForm({
          name: "Conta",
          amount,
          installments: "1",
          owner: "owner-1",
        }).amount
      ).toBe("Informe um valor válido maior que zero.");
    }
  );

  it.each(["1", "360"])("accepts installment boundary %s", (installments) => {
    expect(
      validateTransactionForm({
        name: "Conta",
        amount: "10,00",
        installments,
        owner: "owner-1",
      })
    ).toEqual({});
  });

  it("does not validate locked fields", () => {
    expect(
      validateTransactionForm({
        name: "Conta",
        amount: "abc",
        installments: "999",
        owner: "owner-1",
        amountLocked: true,
        installmentsLocked: true,
      })
    ).toEqual({});
  });
});
