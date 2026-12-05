import { type Owner } from "../../../database";
import {
  buildSplitParts,
  computeEqualShares,
  defaultSplitOwnerIds,
  firstSplitFocusKey,
  formatNameList,
  orderSplitOwners,
  parseInputCents,
  remainderMessage,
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

describe("splitPurchase", () => {
  it("should list the self owner first as Você", () => {
    expect(
      orderSplitOwners([owner("a", "Ana"), owner("me", "Eu", true)])
    ).toEqual([
      { id: "me", name: "Você" },
      { id: "a", name: "Ana" },
    ]);
  });

  it("should select both owners when there are exactly two", () => {
    const owners = [
      { id: "me", name: "Você" },
      { id: "a", name: "Ana" },
    ];
    expect(defaultSplitOwnerIds(owners, "a")).toEqual(["me", "a"]);
    expect(
      defaultSplitOwnerIds([...owners, { id: "b", name: "Bia" }], "b")
    ).toEqual(["b"]);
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
    expect(remainderMessage(["Ana", "Bia"])).toBe(
      "1 centavo a mais para Ana e Bia."
    );
  });

  it("should parse typed amounts into cents", () => {
    expect(parseInputCents("12,34")).toBe(1234);
    expect(parseInputCents("")).toBe(0);
    expect(parseInputCents("abc")).toBe(0);
  });

  it("should report every invalid part and the sum in custom mode", () => {
    const owners = [
      { id: "a", name: "Ana" },
      { id: "b", name: "Bia" },
      { id: "c", name: "Caio" },
    ];
    expect(
      validateSplit({
        owners,
        cents: [0, 2, 500],
        mode: "custom",
        installmentsCount: 3,
        totalCents: 1000,
      })
    ).toEqual({
      parts: {
        a: "Informe a parte de Ana.",
        b: "A parte de Bia precisa ter pelo menos 1 centavo por parcela.",
      },
      sum: "A soma das partes precisa ser igual ao total.",
    });
  });

  it("should require two owners and only check installments in equal mode", () => {
    expect(
      validateSplit({
        owners: [{ id: "a", name: "Ana" }],
        cents: [0],
        mode: "equal",
        installmentsCount: 1,
        totalCents: 1,
      })
    ).toEqual({
      owners: "Selecione pelo menos 2 responsáveis para dividir.",
      parts: {
        a: "A parte de Ana precisa ter pelo menos 1 centavo por parcela.",
      },
    });
  });

  it("should pick the first invalid target to focus", () => {
    const owners = [
      { id: "a", name: "Ana" },
      { id: "b", name: "Bia" },
    ];
    expect(firstSplitFocusKey({ owners: "x", parts: { b: "y" } }, owners)).toBe(
      "split-owners"
    );
    expect(firstSplitFocusKey({ parts: { b: "y" }, sum: "z" }, owners)).toBe(
      "split-part-b"
    );
    expect(firstSplitFocusKey({ parts: {}, sum: "z" }, owners)).toBe(
      "split-part-a"
    );
    expect(firstSplitFocusKey({ parts: {} }, owners)).toBeNull();
  });

  it("should build one total part per owner", () => {
    expect(
      buildSplitParts(
        [
          { id: "a", name: "Ana" },
          { id: "b", name: "Bia" },
        ],
        [667, 333],
        2,
        "first"
      )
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
});
