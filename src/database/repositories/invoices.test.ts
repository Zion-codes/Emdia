import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { DatabaseError } from "../errors";
import { createCategory } from "./categories";
import {
  listInstallmentPayments,
  listInstallmentsByTransaction,
  registerInstallmentPayment,
  revertInstallmentPayment,
  settleInstallment,
} from "./installments";
import {
  createInvoice,
  deleteInvoice,
  getInvoiceById,
  getInvoiceMonthSummary,
  listInvoices,
  payInvoice,
  updateInvoice,
} from "./invoices";
import { getSelfOwner, type Owner } from "./owners";
import {
  createTransaction,
  deleteTransaction,
  getTransactionById,
  updateTransaction,
} from "./transactions";

async function requireSelfOwner(db: SQLite.SQLiteDatabase): Promise<Owner> {
  const owner = await getSelfOwner(db);
  if (!owner) {
    throw new Error("Self owner not found");
  }
  return owner;
}

describe("invoices repository", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("creates, lists, and gets invoices ordered case-insensitively with defaults and validations", async () => {
    await expect(
      createInvoice(db, {
        name: "   ",
        dueDay: 10,
      })
    ).rejects.toThrow(DatabaseError);

    await expect(
      createInvoice(db, {
        name: "Nubank",
        dueDay: 0,
      })
    ).rejects.toThrow(DatabaseError);

    await expect(
      createInvoice(db, {
        name: "Nubank",
        dueDay: 32,
      })
    ).rejects.toThrow(DatabaseError);

    await expect(
      createInvoice(db, {
        name: "Nubank",
        dueDay: 10.5,
      })
    ).rejects.toThrow(DatabaseError);

    await expect(
      createInvoice(db, {
        name: "Nubank",
        dueDay: 10,
        closingDay: 0,
      })
    ).rejects.toThrow(DatabaseError);

    await expect(
      createInvoice(db, {
        name: "Nubank",
        dueDay: 10,
        limitAmount: -1,
      })
    ).rejects.toThrow(DatabaseError);

    const nubank = await createInvoice(db, {
      name: " nubank ",
      limitAmount: 2500.5,
      color: " #820AD1 ",
      dueDay: 10,
      closingDay: 3,
    });

    const inter = await createInvoice(db, {
      name: "Inter",
      color: "   ",
      dueDay: 15,
      closingDay: null,
    });

    const c6 = await createInvoice(db, {
      name: "C6 Bank",
      limitAmount: 1000,
      dueDay: 20,
    });

    expect(nubank).toMatchObject({
      name: "nubank",
      limitAmount: 2500.5,
      usedLimit: 0,
      availableLimit: 2500.5,
      monthTotal: 0,
      monthPaid: 0,
      monthPending: 0,
      color: "#820AD1",
      dueDay: 10,
      closingDay: 3,
    });
    expect(inter).toMatchObject({
      name: "Inter",
      limitAmount: 0,
      color: null,
      dueDay: 15,
      closingDay: null,
    });

    const list = await listInvoices(db, {
      referenceDate: new Date(2026, 4, 15),
    });
    expect(list.map((item) => item.name)).toEqual([
      "C6 Bank",
      "Inter",
      "nubank",
    ]);

    const fetched = await getInvoiceById(db, nubank.id, { month: "2026-05" });
    expect(fetched?.id).toBe(nubank.id);
    expect(await getInvoiceById(db, "missing")).toBeNull();
    expect(c6.closingDay).toBeNull();
  });

  it("computes usedLimit across all pending expense installments, negative availableLimit, and excludes INCOME from monthly totals", async () => {
    const owner = await requireSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Nubank",
      limitAmount: 500,
      dueDay: 10,
      closingDay: null,
    });

    await createTransaction(db, {
      name: "Notebook",
      type: "EXPENSE",
      amount: 600,
      dueDate: "2026-05-10",
      ownerId: owner.id,
      invoiceId: invoice.id,
      installmentsCount: 3,
    });

    await createTransaction(db, {
      name: "Estorno",
      type: "INCOME",
      amount: 50,
      dueDate: "2026-05-12",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    const deletedExpense = await createTransaction(db, {
      name: "Compra Cancelada",
      type: "EXPENSE",
      amount: 300,
      dueDate: "2026-05-15",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });
    await deleteTransaction(db, deletedExpense.id);

    const mayInvoice = await getInvoiceById(db, invoice.id, {
      month: "2026-05",
    });
    expect(mayInvoice).toMatchObject({
      limitAmount: 500,
      usedLimit: 600,
      availableLimit: -100,
      monthTotal: 200,
      monthPaid: 0,
      monthPending: 200,
    });

    const juneInvoice = await getInvoiceById(db, invoice.id, {
      month: "2026-06",
    });
    expect(juneInvoice).toMatchObject({
      usedLimit: 600,
      availableLimit: -100,
      monthTotal: 200,
      monthPaid: 0,
      monthPending: 200,
    });

    const maySummary = await getInvoiceMonthSummary(db, invoice.id, "2026-05");
    expect(maySummary.totalAmount).toBe(200);
    expect(maySummary.pendingAmount).toBe(200);
    expect(maySummary.installments).toHaveLength(1);
    expect(maySummary.installments[0].name).toBe("Notebook");

    await expect(listInvoices(db, { month: "2026-13" })).rejects.toThrow(
      DatabaseError
    );
  });

  it("updates invoice partially and throws NOT_FOUND when missing", async () => {
    const invoice = await createInvoice(db, {
      name: "Nubank",
      limitAmount: 1000,
      color: "#820AD1",
      dueDay: 10,
      closingDay: 3,
    });

    const partialNameOnly = await updateInvoice(db, invoice.id, {
      name: "Nubank Ultravioleta",
    });
    expect(partialNameOnly).toMatchObject({
      name: "Nubank Ultravioleta",
      limitAmount: 1000,
      color: "#820AD1",
      dueDay: 10,
      closingDay: 3,
    });

    const partial = await updateInvoice(db, invoice.id, {
      closingDay: null,
    });
    expect(partial).toMatchObject({
      name: "Nubank Ultravioleta",
      limitAmount: 1000,
      color: "#820AD1",
      dueDay: 10,
      closingDay: null,
    });

    const full = await updateInvoice(db, invoice.id, {
      limitAmount: 3000,
      color: "   ",
      dueDay: 20,
      closingDay: 12,
    });
    expect(full).toMatchObject({
      name: "Nubank Ultravioleta",
      limitAmount: 3000,
      color: null,
      dueDay: 20,
      closingDay: 12,
    });

    await expect(
      updateInvoice(db, "missing", { name: "Outro" })
    ).rejects.toThrow(DatabaseError);
  });

  it("soft deletes invoice and unlinks active transactions", async () => {
    const owner = await requireSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Itaú",
      limitAmount: 1500,
      dueDay: 5,
    });

    const tx = await createTransaction(db, {
      name: "Supermercado",
      type: "EXPENSE",
      amount: 220,
      dueDate: "2026-05-05",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    await deleteInvoice(db, invoice.id);

    expect(await getInvoiceById(db, invoice.id)).toBeNull();
    expect(await listInvoices(db)).toEqual([]);

    const reloadedTx = await getTransactionById(db, tx.id);
    expect(reloadedTx?.invoiceId).toBeNull();

    await expect(deleteInvoice(db, invoice.id)).rejects.toThrow(DatabaseError);
  });

  it("returns invoice month summary with ordered installments and overdue count", async () => {
    const owner = await requireSelfOwner(db);
    const category = await createCategory(db, { name: "Mercado" });
    const invoice = await createInvoice(db, {
      name: "Bradesco",
      limitAmount: 2000,
      dueDay: 10,
    });

    const txA = await createTransaction(db, {
      name: "Compra A",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-05-05",
      ownerId: owner.id,
      categoryId: category.id,
      invoiceId: invoice.id,
    });

    const txB = await createTransaction(db, {
      name: "Compra B",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-05-12",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    const summary = await getInvoiceMonthSummary(
      db,
      invoice.id,
      "2026-05",
      new Date(2026, 4, 10)
    );

    expect(summary.invoice.id).toBe(invoice.id);
    expect(summary.month).toBe("2026-05");
    expect(summary.totalAmount).toBe(300);
    expect(summary.paidAmount).toBe(0);
    expect(summary.pendingAmount).toBe(300);
    expect(summary.overdueCount).toBe(1);
    expect(summary.installments.map((item) => item.transactionId)).toEqual([
      txA.id,
      txB.id,
    ]);
    expect(summary.installments[0]).toMatchObject({
      categoryId: category.id,
      categoryName: "Mercado",
      ownerId: owner.id,
      ownerName: owner.name,
      isOverdue: true,
    });
    expect(summary.installments[1]).toMatchObject({
      categoryId: null,
      categoryName: null,
      isOverdue: false,
    });

    const defaultRefSummary = await getInvoiceMonthSummary(
      db,
      invoice.id,
      "2026-05"
    );
    expect(defaultRefSummary.month).toBe("2026-05");

    await expect(
      getInvoiceMonthSummary(db, "missing", "2026-05")
    ).rejects.toThrow(DatabaseError);
  });

  it("pays invoice partially and fully in strict order within a single transaction", async () => {
    const owner = await requireSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Santander",
      limitAmount: 1000,
      dueDay: 10,
    });

    await expect(
      payInvoice(db, {
        invoiceId: "   ",
        month: "2026-05",
        expectedPendingAmount: 100,
      })
    ).rejects.toThrow(DatabaseError);

    await expect(
      payInvoice(db, {
        invoiceId: "missing",
        month: "2026-05",
        expectedPendingAmount: 100,
      })
    ).rejects.toThrow(DatabaseError);

    await expect(
      payInvoice(db, {
        invoiceId: invoice.id,
        month: "2026-05",
        expectedPendingAmount: 100,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      data: { currentPendingAmount: 0 },
    });

    const txFirst = await createTransaction(db, {
      name: "Primeira",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-05-05",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    const txSecond = await createTransaction(db, {
      name: "Segunda",
      type: "EXPENSE",
      amount: 150,
      dueDate: "2026-05-10",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    await createTransaction(db, {
      name: "Terceira",
      type: "EXPENSE",
      amount: 50,
      dueDate: "2026-05-15",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    await expect(
      payInvoice(db, {
        invoiceId: invoice.id,
        month: "2026-05",
        amount: 350,
      })
    ).rejects.toThrow(DatabaseError);

    const partialResult = await payInvoice(db, {
      invoiceId: invoice.id,
      month: "2026-05",
      amount: 160,
      paidAt: "2026-05-11",
    });

    expect(partialResult).toMatchObject({
      invoiceId: invoice.id,
      month: "2026-05",
      paidAmount: 160,
      remainingMonthAmount: 140,
      settledCount: 1,
      partiallyPaidCount: 1,
    });
    expect(partialResult.updatedInstallments).toHaveLength(2);
    expect(partialResult.updatedInstallments[0]).toMatchObject({
      transactionId: txFirst.id,
      allocatedAmount: 100,
      paidAmount: 100,
      remainingAmount: 0,
      status: "PAID",
    });
    expect(partialResult.updatedInstallments[1]).toMatchObject({
      transactionId: txSecond.id,
      allocatedAmount: 60,
      paidAmount: 60,
      remainingAmount: 90,
      status: "PENDING",
    });

    const summaryAfterPartial = await getInvoiceMonthSummary(
      db,
      invoice.id,
      "2026-05",
      new Date(2026, 4, 20)
    );
    expect(summaryAfterPartial.paidAmount).toBe(160);
    expect(summaryAfterPartial.pendingAmount).toBe(140);
    expect(summaryAfterPartial.overdueCount).toBe(2);

    const fullResult = await payInvoice(db, {
      invoiceId: invoice.id,
      month: "2026-05",
      expectedPendingAmount: 140,
      paidAt: "2026-05-15",
    });

    expect(fullResult).toMatchObject({
      invoiceId: invoice.id,
      month: "2026-05",
      paidAmount: 140,
      remainingMonthAmount: 0,
      settledCount: 2,
      partiallyPaidCount: 0,
    });
    expect(fullResult.updatedInstallments).toHaveLength(2);

    const invoiceAfterFull = await getInvoiceById(db, invoice.id, {
      month: "2026-05",
    });
    expect(invoiceAfterFull).toMatchObject({
      usedLimit: 0,
      availableLimit: 1000,
      monthTotal: 300,
      monthPaid: 300,
      monthPending: 0,
    });
  });

  it("enforces compare-and-set expectedPendingAmount on full invoice payment", async () => {
    const owner = await requireSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Inter",
      limitAmount: 2000,
      dueDay: 15,
    });

    await createTransaction(db, {
      name: "Item 1",
      type: "EXPENSE",
      amount: 10.1,
      dueDate: "2026-06-05",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });
    await createTransaction(db, {
      name: "Item 2",
      type: "EXPENSE",
      amount: 20.2,
      dueDate: "2026-06-10",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    await expect(
      payInvoice(db, {
        invoiceId: invoice.id,
        month: "2026-06",
      })
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    await expect(
      payInvoice(db, {
        invoiceId: invoice.id,
        month: "2026-06",
        expectedPendingAmount: 0,
      })
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    await expect(
      payInvoice(db, {
        invoiceId: invoice.id,
        month: "2026-06",
        expectedPendingAmount: 10.1,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      data: { currentPendingAmount: 30.3 },
    });

    const summaryBeforeRetry = await getInvoiceMonthSummary(
      db,
      invoice.id,
      "2026-06"
    );
    expect(summaryBeforeRetry.paidAmount).toBe(0);
    expect(summaryBeforeRetry.pendingAmount).toBe(30.3);
    expect(
      summaryBeforeRetry.installments.every((item) => item.status === "PENDING")
    ).toBe(true);

    const settled = await payInvoice(db, {
      invoiceId: invoice.id,
      month: "2026-06",
      expectedPendingAmount: 10.1 + 20.2,
    });
    expect(settled).toMatchObject({
      paidAmount: 30.3,
      remainingMonthAmount: 0,
      settledCount: 2,
      partiallyPaidCount: 0,
    });
  });

  it("records local date key paidAt when payInvoice omits paidAt at 22:00 UTC-3", async () => {
    const utcMinus3Ms = 3 * 60 * 60 * 1000;
    const spies = [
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
    jest.setSystemTime(new Date("2026-12-01T01:00:00.000Z"));

    try {
      const owner = await requireSelfOwner(db);
      const invoice = await createInvoice(db, {
        name: "Nubank",
        limitAmount: 1000,
        dueDay: 10,
      });

      await createTransaction(db, {
        name: "Mercado",
        type: "EXPENSE",
        amount: 80,
        dueDate: "2026-12-10",
        ownerId: owner.id,
        invoiceId: invoice.id,
      });

      await payInvoice(db, {
        invoiceId: invoice.id,
        month: "2026-12",
        expectedPendingAmount: 80,
      });

      const summary = await getInvoiceMonthSummary(db, invoice.id, "2026-12");
      expect(summary.installments[0].paidAt).toBe("2026-11-30");
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });

  it("attributes invoice monthPaid to payment month and records installment_payments", async () => {
    const owner = await requireSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Inter",
      limitAmount: 1000,
      dueDay: 10,
    });

    const tx = await createTransaction(db, {
      name: "Fatura Janeiro",
      type: "EXPENSE",
      amount: 180,
      dueDate: "2026-01-10",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    await payInvoice(db, {
      invoiceId: invoice.id,
      month: "2026-01",
      amount: 100,
      paidAt: "2026-03-04",
    });

    const janSummary = await getInvoiceMonthSummary(db, invoice.id, "2026-01");
    expect(janSummary.paidAmount).toBe(0);
    expect(janSummary.pendingAmount).toBe(80);
    expect(janSummary.invoice.monthPaid).toBe(0);

    const marSummary = await getInvoiceMonthSummary(db, invoice.id, "2026-03");
    expect(marSummary.paidAmount).toBe(100);
    expect(marSummary.invoice.monthPaid).toBe(100);

    const payments = await listInstallmentPayments(db, tx.installments[0].id);
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ amount: 100, paidAt: "2026-03-04" });
  });

  it("releases limit on partial or full advance payment and restores usedLimit on revert across all months", async () => {
    const owner = await requireSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Nubank",
      limitAmount: 500,
      dueDay: 10,
      closingDay: null,
    });

    const tx = await createTransaction(db, {
      name: "Notebook",
      type: "EXPENSE",
      amount: 600,
      dueDate: "2026-05-10",
      ownerId: owner.id,
      invoiceId: invoice.id,
      installmentsCount: 3,
    });

    const thirdInstallment = tx.installments[2];
    await registerInstallmentPayment(db, {
      installmentId: thirdInstallment.id,
      amount: 50,
      paidAt: "2026-05-02",
    });

    for (const month of ["2026-04", "2026-05", "2026-07"]) {
      const state = await getInvoiceById(db, invoice.id, { month });
      expect(state).toMatchObject({
        usedLimit: 550,
        availableLimit: -50,
      });
    }

    await revertInstallmentPayment(db, thirdInstallment.id, {
      confirmed: true,
    });

    for (const month of ["2026-04", "2026-05", "2026-07"]) {
      const state = await getInvoiceById(db, invoice.id, { month });
      expect(state).toMatchObject({
        usedLimit: 600,
        availableLimit: -100,
      });
    }

    await settleInstallment(db, thirdInstallment.id, {
      confirmed: true,
      paidAt: "2026-05-03",
    });
    expect(
      await getInvoiceById(db, invoice.id, { month: "2026-05" })
    ).toMatchObject({
      usedLimit: 400,
      availableLimit: 100,
      monthPaid: 200,
    });

    await revertInstallmentPayment(db, thirdInstallment.id, {
      confirmed: true,
    });
    expect(
      await getInvoiceById(db, invoice.id, { month: "2026-05" })
    ).toMatchObject({
      usedLimit: 600,
      availableLimit: -100,
      monthPaid: 0,
    });
  });

  it("releases unpaid installments on delete while preserving paid installments, and updates limit on edit/reallocation", async () => {
    const owner = await requireSelfOwner(db);
    const cardA = await createInvoice(db, {
      name: "Card A",
      limitAmount: 1000,
      dueDay: 10,
      closingDay: null,
    });
    const cardB = await createInvoice(db, {
      name: "Card B",
      limitAmount: 800,
      dueDay: 15,
      closingDay: null,
    });

    const tx = await createTransaction(db, {
      name: "Geladeira",
      type: "EXPENSE",
      amount: 600,
      dueDate: "2026-05-10",
      ownerId: owner.id,
      invoiceId: cardA.id,
      installmentsCount: 3,
    });

    await settleInstallment(db, tx.installments[0].id, {
      confirmed: true,
      paidAt: "2026-05-10",
    });
    expect(
      await getInvoiceById(db, cardA.id, { month: "2026-05" })
    ).toMatchObject({
      usedLimit: 400,
      availableLimit: 600,
    });

    await deleteTransaction(db, tx.id);

    const cardAAfterDelete = await getInvoiceById(db, cardA.id, {
      month: "2026-05",
    });
    expect(cardAAfterDelete).toMatchObject({
      usedLimit: 0,
      availableLimit: 1000,
      monthTotal: 200,
      monthPaid: 200,
      monthPending: 0,
    });
    const preserved = await listInstallmentsByTransaction(db, tx.id);
    expect(preserved).toHaveLength(1);
    expect(preserved[0].status).toBe("PAID");

    const txEditable = await createTransaction(db, {
      name: "TV",
      type: "EXPENSE",
      amount: 300,
      dueDate: "2026-06-10",
      ownerId: owner.id,
      invoiceId: cardA.id,
      installmentsCount: 2,
    });
    expect(
      await getInvoiceById(db, cardA.id, { month: "2026-06" })
    ).toMatchObject({
      usedLimit: 300,
      availableLimit: 700,
    });

    await updateTransaction(db, txEditable.id, {
      amount: 500,
      invoiceId: cardB.id,
    });

    expect(
      await getInvoiceById(db, cardA.id, { month: "2026-06" })
    ).toMatchObject({
      usedLimit: 0,
      availableLimit: 1000,
    });
    expect(
      await getInvoiceById(db, cardB.id, { month: "2026-06" })
    ).toMatchObject({
      usedLimit: 500,
      availableLimit: 300,
    });
  });

  it("ignores paid or pending INCOME linked to invoice in totals, monthPaid and payInvoice, and returns CONFLICT when no expense is pending", async () => {
    const owner = await requireSelfOwner(db);
    const invoice = await createInvoice(db, {
      name: "Inter",
      limitAmount: 1000,
      dueDay: 10,
      closingDay: null,
    });

    const incomeTx = await createTransaction(db, {
      name: "Estorno",
      type: "INCOME",
      amount: 50,
      dueDate: "2026-05-10",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    await expect(
      payInvoice(db, {
        invoiceId: invoice.id,
        month: "2026-05",
        expectedPendingAmount: 50,
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      data: { currentPendingAmount: 0 },
    });

    const incomeAfterConflict = await getTransactionById(db, incomeTx.id);
    expect(incomeAfterConflict?.installments[0]).toMatchObject({
      status: "PENDING",
      paidAmount: 0,
    });

    await settleInstallment(db, incomeTx.installments[0].id, {
      confirmed: true,
      paidAt: "2026-05-10",
    });

    await createTransaction(db, {
      name: "Farmácia",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-05-12",
      ownerId: owner.id,
      invoiceId: invoice.id,
    });

    const beforePay = await getInvoiceById(db, invoice.id, {
      month: "2026-05",
    });
    expect(beforePay).toMatchObject({
      usedLimit: 200,
      availableLimit: 800,
      monthTotal: 200,
      monthPaid: 0,
      monthPending: 200,
    });

    const payResult = await payInvoice(db, {
      invoiceId: invoice.id,
      month: "2026-05",
      expectedPendingAmount: 200,
      paidAt: "2026-05-12",
    });
    expect(payResult).toMatchObject({
      paidAmount: 200,
      remainingMonthAmount: 0,
      settledCount: 1,
    });

    const afterPay = await getInvoiceById(db, invoice.id, { month: "2026-05" });
    expect(afterPay).toMatchObject({
      usedLimit: 0,
      availableLimit: 1000,
      monthTotal: 200,
      monthPaid: 200,
      monthPending: 0,
    });
  });

  it("handles zero limitAmount and reducing limitAmount below current usedLimit", async () => {
    const owner = await requireSelfOwner(db);
    const zeroLimitCard = await createInvoice(db, {
      name: "Sem Limite",
      limitAmount: 0,
      dueDay: 10,
      closingDay: null,
    });

    await createTransaction(db, {
      name: "Padaria",
      type: "EXPENSE",
      amount: 120,
      dueDate: "2026-05-10",
      ownerId: owner.id,
      invoiceId: zeroLimitCard.id,
    });

    expect(
      await getInvoiceById(db, zeroLimitCard.id, { month: "2026-05" })
    ).toMatchObject({
      limitAmount: 0,
      usedLimit: 120,
      availableLimit: -120,
    });

    const card = await createInvoice(db, {
      name: "Reduzido",
      limitAmount: 1000,
      dueDay: 15,
      closingDay: null,
    });

    await createTransaction(db, {
      name: "Compra",
      type: "EXPENSE",
      amount: 600,
      dueDate: "2026-05-15",
      ownerId: owner.id,
      invoiceId: card.id,
    });

    const updated = await updateInvoice(db, card.id, { limitAmount: 400 });
    expect(updated).toMatchObject({
      limitAmount: 400,
      usedLimit: 600,
      availableLimit: -200,
    });
  });
});
