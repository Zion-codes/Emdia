import { type Owner } from "../../../database";
import {
  buildSplitParts,
  computeEqualShares,
  defaultSplitOwnerIds,
  firstSplitFocusKey,
  formatNameList,
  orderSplitOwners,
  parseInputCents,
  partInstallmentsText,
  partLabel,
  remainderMessage,
  remainderName,
  validateSplit,
} from "./splitPurchase";

function owner(id: string, name: string, isSelf = false): Owner {
  return {
    id,
    name,
    isSelf,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const ana = { id: "a", name: "Ana", isSelf: false };
const bia = { id: "b", name: "Bia", isSelf: false };
const me = { id: "me", name: "Você", isSelf: true };

describe("splitPurchase", () => {
  it("should list the self owner first as Você", () => {
    expect(
      orderSplitOwners([owner("a", "Ana"), owner("me", "Eu", true)])
    ).toEqual([me, ana]);
  });

  it("should select both owners when there are exactly two", () => {
    expect(defaultSplitOwnerIds([me, ana], "a")).toEqual(["me", "a"]);
    expect(defaultSplitOwnerIds([me, ana, bia], "b")).toEqual(["b"]);
  });

  it("should give leftover cents to the first people", () => {
    expect(computeEqualShares(1000, 3)).toEqual([334, 333, 333]);
    expect(computeEqualShares(1, 3)).toEqual([1, 0, 0]);
    expect(computeEqualShares(500, 0)).toEqual([]);
  });

  it("should join names naturally in portuguese", () => {
    expect(formatNameList(["Ana"])).toBe("Ana");
    expect(formatNameList(["Ana", "Bia"])).toBe("Ana e Bia");
    expect(formatNameList(["Ana", "Bia", "Caio"])).toBe("Ana, Bia e Caio");
    expect(remainderMessage(["Ana", "Bia"], false)).toBe(
      "1 centavo a mais para Ana e Bia."
    );
    expect(remainderMessage(["você", "Ana"], true)).toBe(
      "1 centavo a mais por parcela para você e Ana."
    );
  });

  it("should refer to the self owner in the second person", () => {
    expect(remainderName(me)).toBe("você");
    expect(remainderName(ana)).toBe("Ana");
    expect(partLabel(me)).toBe("Sua parte");
    expect(partLabel(ana)).toBe("Parte de Ana");
  });

  it("should describe the installments of a part like the repository stores them", () => {
    const money = (value: number): string => `R$ ${value.toFixed(2)}`;
    expect(partInstallmentsText(1000, 3, "last", money)).toBe(
      "3x de R$ 3.33, última de R$ 3.34"
    );
    expect(partInstallmentsText(1000, 3, "first", money)).toBe(
      "3x de R$ 3.33, primeira de R$ 3.34"
    );
    expect(partInstallmentsText(2000, 3, "last", money)).toBe(
      "3x de R$ 6.66, últimas 2 de R$ 6.67"
    );
    expect(partInstallmentsText(2000, 3, "first", money)).toBe(
      "3x de R$ 6.66, primeiras 2 de R$ 6.67"
    );
    expect(partInstallmentsText(900, 3, "last", money)).toBe("3x de R$ 3.00");
    expect(partInstallmentsText(500, 1, "first", money)).toBe("1x de R$ 5.00");
    expect(partInstallmentsText(2, 3, "last", money)).toBe("3x de R$ 0.00");
  });

  it("should parse typed amounts into cents", () => {
    expect(parseInputCents("12,34")).toBe(1234);
    expect(parseInputCents("")).toBe(0);
    expect(parseInputCents("abc")).toBe(0);
  });

  it("should report every invalid part and the sum in custom mode", () => {
    expect(
      validateSplit({
        owners: [me, ana, bia, { id: "c", name: "Caio", isSelf: false }],
        cents: [0, 0, 2, 500],
        mode: "custom",
        installmentsCount: 3,
        totalCents: 1000,
      })
    ).toEqual({
      parts: {
        me: "Informe a sua parte.",
        a: "Informe a parte de Ana.",
        b: "A parte de Bia precisa ter pelo menos 1 centavo por parcela. Reduza as parcelas ou aumente o total.",
      },
      sum: "A soma das partes precisa ser igual ao total.",
    });
  });

  it("should require two owners and only check installments in equal mode", () => {
    expect(
      validateSplit({
        owners: [me],
        cents: [0],
        mode: "equal",
        installmentsCount: 1,
        totalCents: 1,
      })
    ).toEqual({
      owners: "Selecione pelo menos 2 responsáveis para dividir.",
      parts: {
        me: "A sua parte precisa ter pelo menos 1 centavo por parcela. Reduza as parcelas ou aumente o total.",
      },
    });
  });

  it("should pick the first invalid target to focus", () => {
    const owners = [ana, bia];
    expect(firstSplitFocusKey({ owners: "x", parts: { b: "y" } }, owners)).toBe(
      "split-owners"
    );
    expect(firstSplitFocusKey({ parts: { b: "y" }, sum: "z" }, owners)).toBe(
      "split-part-b"
    );
    expect(firstSplitFocusKey({ parts: {}, sum: "z" }, owners)).toBe(
      "split-sum"
    );
    expect(firstSplitFocusKey({ parts: {} }, owners)).toBeNull();
  });

  it("should build one total part per owner", () => {
    expect(
      buildSplitParts({
        owners: [ana, bia],
        cents: [667, 333],
        installmentsCount: 2,
        remainderDistribution: "first",
        perInstallmentCents: null,
      })
    ).toEqual([
      {
        ownerId: "a",
        amount: 6.67,
        installmentsCount: 2,
        amountMode: "total",
        remainderDistribution: "first",
      },
      {
        ownerId: "b",
        amount: 3.33,
        installmentsCount: 2,
        amountMode: "total",
        remainderDistribution: "first",
      },
    ]);
  });

  it("should build per installment parts when the shares come per installment", () => {
    expect(
      buildSplitParts({
        owners: [ana, bia],
        cents: [1503, 1500],
        installmentsCount: 3,
        remainderDistribution: "last",
        perInstallmentCents: [501, 500],
      })
    ).toEqual([
      {
        ownerId: "a",
        amount: 5.01,
        installmentsCount: 3,
        amountMode: "per_installment",
        remainderDistribution: "last",
      },
      {
        ownerId: "b",
        amount: 5,
        installmentsCount: 3,
        amountMode: "per_installment",
        remainderDistribution: "last",
      },
    ]);
  });
});
