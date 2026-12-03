import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { getSelfOwner } from "./owners";
import { listPaymentsByTransaction } from "./installments";
import { settlePurchaseBalance } from "./purchasePayments";
import { createTransaction, getTransactionById } from "./transactions";

describe("purchasePayments repository", () => {
  let db: SQLite.SQLiteDatabase;
  const utcMinus3Ms = 3 * 60 * 60 * 1000;
  let spies: jest.SpyInstance[] = [];

  beforeEach(async () => {
    spies = [
      jest.spyOn(Date.prototype, "getFullYear").mockImplementation(function (
        this: Date
      ) {
        return new Date(this.getTime() - utcMinus3Ms).getUTCFullYear();
      }),
      jest.spyOn(Date.prototype, "getMonth").mockImplementation(function (
        this: Date
      ) {
        return new Date(this.getTime() - utcMinus3Ms).getUTCMonth();
      }),
      jest.spyOn(Date.prototype, "getDate").mockImplementation(function (
        this: Date
      ) {
        return new Date(this.getTime() - utcMinus3Ms).getUTCDate();
      }),
    ];
    db = await createTestDatabase();
  });

  afterEach(async () => {
    for (const spy of spies) {
      spy.mockRestore();
    }
    spies = [];
    await db.closeAsync();
  });

  it("records local date key paid_at and UTC updated_at when settling a purchase at 22:00 UTC-3", async () => {
    jest.setSystemTime(new Date("2026-12-01T01:00:00.000Z"));

    const selfOwner = (await getSelfOwner(db))!;
    const purchase = await createTransaction(db, {
      name: "Notebook",
      type: "EXPENSE",
      amount: 300,
      dueDate: "2026-12-10",
      ownerId: selfOwner.id,
      installmentsCount: 3,
    });

    await settlePurchaseBalance(db, purchase.id, 300);

    const updated = await getTransactionById(db, purchase.id);
    expect(updated).not.toBeNull();
    expect(updated!.installments.map((item) => item.status)).toEqual([
      "PAID",
      "PAID",
      "PAID",
    ]);
    expect(updated!.installments.map((item) => item.paidAt)).toEqual([
      "2026-11-30",
      "2026-11-30",
      "2026-11-30",
    ]);
    expect(
      updated!.installments.every(
        (item) => item.updatedAt === "2026-12-01T01:00:00.000Z"
      )
    ).toBe(true);

    const payments = await listPaymentsByTransaction(db, purchase.id);
    expect(payments).toHaveLength(3);
    expect(
      payments.map((p) => ({ amount: p.amount, paidAt: p.paidAt }))
    ).toEqual([
      { amount: 100, paidAt: "2026-11-30" },
      { amount: 100, paidAt: "2026-11-30" },
      { amount: 100, paidAt: "2026-11-30" },
    ]);

    await expect(settlePurchaseBalance(db, "missing-tx", 100)).rejects.toThrow(
      "O saldo mudou. Confira o valor atualizado antes de confirmar."
    );
  });
});
