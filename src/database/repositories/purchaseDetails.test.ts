import type { SQLiteDatabase } from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { registerInstallmentPayment, settleInstallment } from "./installments";
import { createOwner, getSelfOwner } from "./owners";
import { getInstallmentPurchaseDetail } from "./purchaseDetails";
import {
  createSplitTransaction,
  createTransaction,
  deleteTransaction,
} from "./transactions";

describe("installment purchase details", () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("keeps each owner's amounts, installments and monthly share distinct", async () => {
    const self = (await getSelfOwner(db))!;
    const guest = await createOwner(db, { name: "Ana" });
    const [mine, other] = await createSplitTransaction(db, {
      name: "Viagem",
      type: "EXPENSE",
      dueDate: "2026-11-30",
      totalAmount: 180.06,
      parts: [
        { ownerId: self.id, amount: 100.05, installmentsCount: 3 },
        { ownerId: guest.id, amount: 80.01 },
      ],
    });
    await registerInstallmentPayment(db, {
      installmentId: mine.installments[0].id,
      amount: 10.01,
      paidAt: "2026-11-12",
    });
    const detail = await getInstallmentPurchaseDetail(db, mine.id);
    expect(detail).toMatchObject({
      ownerName: self.name,
      settledCount: 0,
      groupTotal: 180.06,
      paidAmount: 10.01,
      remainingAmount: 90.04,
      groupSettlement: { month: "2026-11", remainingAmount: 103.35 },
      shares: [
        { transactionId: mine.id, ownerName: self.name, amount: 100.05 },
        { transactionId: other.id, ownerName: "Ana", amount: 80.01 },
      ],
    });
    expect(detail!.paymentsByInstallment[mine.installments[0].id]).toEqual([
      expect.objectContaining({
        installmentId: mine.installments[0].id,
        amount: 10.01,
        paidAt: "2026-11-12",
      }),
    ]);
    expect(detail!.transaction.installments.map((item) => item.number)).toEqual(
      [1, 2, 3]
    );
    await settleInstallment(db, mine.installments[0].id, { confirmed: true });
    expect(await getInstallmentPurchaseDetail(db, mine.id)).toMatchObject({
      settledCount: 1,
      remainingAmount: 66.7,
      groupSettlement: { month: "2026-12", remainingAmount: 33.35 },
    });
    await settleInstallment(db, other.installments[0].id, { confirmed: true });
    expect(await getInstallmentPurchaseDetail(db, other.id)).toMatchObject({
      ownerName: "Ana",
      paidAmount: 80.01,
      remainingAmount: 0,
      settledCount: 1,
      groupSettlement: null,
    });
    await expect(deleteTransaction(db, other.id)).rejects.toThrow(
      "Todas as parcelas já foram pagas. Estorne os pagamentos para excluir o lançamento."
    );
    expect(
      (await getInstallmentPurchaseDetail(db, mine.id))!.shares
    ).toHaveLength(2);
    expect(await getInstallmentPurchaseDetail(db, other.id)).not.toBeNull();
  });

  it("shows the full amount for independent purchases and handles missing owners", async () => {
    const self = (await getSelfOwner(db))!;
    const purchase = await createTransaction(db, {
      name: "Bicicleta",
      type: "EXPENSE",
      amount: 200.01,
      ownerId: self.id,
      installmentsCount: 2,
      dueDate: "2026-12-01",
    });
    expect(await getInstallmentPurchaseDetail(db, purchase.id)).toMatchObject({
      shares: [],
      groupTotal: 200.01,
      groupSettlement: null,
      remainingAmount: 200.01,
    });
    await db.runAsync(
      "UPDATE owners SET deleted_at = ? WHERE id = ?",
      "2026-12-19",
      self.id
    );
    expect(await getInstallmentPurchaseDetail(db, purchase.id)).toBeNull();
  });
});
