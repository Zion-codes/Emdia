import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { DatabaseError } from "../errors";
import { ensureRecurringInstallments } from "../recurrence";
import {
  createCategory,
  deleteCategory,
  removeCategoryBudget,
  setCategoryBudget,
} from "./categories";
import { removeGoalFromMonth, setGoalForMonth } from "./goals";
import {
  registerInstallmentPayment,
  revertInstallmentPayment,
  settleInstallment,
} from "./installments";
import { createOwner, deleteOwner, getSelfOwner } from "./owners";
import { createInvoice, deleteInvoice } from "./invoices";
import {
  getFirstUseProgress,
  getMonthlySummary,
  listSummaryMonths,
} from "./summary";
import { createTransaction, deleteTransaction } from "./transactions";

describe("summary repository", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("returns empty summary with defaults when no data exists", async () => {
    const referenceDate = new Date(2026, 3, 15, 12, 0, 0);
    const summary = await getMonthlySummary(db, { referenceDate });

    expect(summary).toEqual({
      month: "2026-04",
      ownerId: null,
      totals: {
        incomeTotal: 0,
        expenseTotal: 0,
        cashFlow: 0,
        paidIncomeTotal: 0,
        paidExpenseTotal: 0,
        realizedCashFlow: 0,
      },
      comparison: {
        previousMonth: "2026-03",
        incomeTotal: 0,
        expenseTotal: 0,
        cashFlow: 0,
        incomeDelta: 0,
        expenseDelta: 0,
        cashFlowDelta: 0,
        incomeChangePercent: null,
        expenseChangePercent: null,
        cashFlowChangePercent: null,
      },
      overdueCount: 0,
      overdueAmount: 0,
      previousMonthsOverdueCount: 0,
      previousMonthsOverdueAmount: 0,
      toPayAmount: 0,
      categoryBudgets: [],
      goalAmount: null,
    });
  });

  it("uses current date as default when options are omitted", async () => {
    const summary = await getMonthlySummary(db);
    const now = new Date();
    const expectedMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

    expect(summary.month).toBe(expectedMonth);
    expect(summary.ownerId).toBeNull();
  });

  it("validates month key and ownerId existence", async () => {
    await expect(getMonthlySummary(db, { month: "2026-13" })).rejects.toThrow(
      DatabaseError
    );

    await expect(
      getMonthlySummary(db, { ownerId: "missing-owner" })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Responsável não encontrado.",
    });

    const owner = await createOwner(db, { name: "Maria" });
    await deleteOwner(db, owner.id);

    await expect(
      getMonthlySummary(db, { ownerId: owner.id })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Responsável não encontrado.",
    });
  });

  it("computes cash flow, comparison vs previous month, negative base percent, and zero delta", async () => {
    const selfOwner = (await getSelfOwner(db))!;

    await createTransaction(db, {
      name: "Salário Março",
      type: "INCOME",
      amount: 1000,
      dueDate: "2026-03-05",
      ownerId: selfOwner.id,
    });
    await createTransaction(db, {
      name: "Aluguel Março",
      type: "EXPENSE",
      amount: 1500,
      dueDate: "2026-03-10",
      ownerId: selfOwner.id,
    });

    const aprilIncome = await createTransaction(db, {
      name: "Salário Abril",
      type: "INCOME",
      amount: 2000,
      dueDate: "2026-04-05",
      ownerId: selfOwner.id,
    });
    const aprilExpense = await createTransaction(db, {
      name: "Aluguel Abril",
      type: "EXPENSE",
      amount: 1500,
      dueDate: "2026-04-10",
      ownerId: selfOwner.id,
    });
    const deletedTx = await createTransaction(db, {
      name: "Deletada",
      type: "EXPENSE",
      amount: 500,
      dueDate: "2026-04-12",
      ownerId: selfOwner.id,
    });
    await deleteTransaction(db, deletedTx.id);

    await settleInstallment(db, aprilIncome.installments[0].id, {
      confirmed: true,
      paidAt: "2026-04-05",
    });
    await registerInstallmentPayment(db, {
      installmentId: aprilExpense.installments[0].id,
      amount: 600,
      paidAt: "2026-04-10",
    });

    const summary = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate: new Date(2026, 3, 15, 12, 0, 0),
    });

    expect(summary.totals).toEqual({
      incomeTotal: 2000,
      expenseTotal: 1500,
      cashFlow: 500,
      paidIncomeTotal: 2000,
      paidExpenseTotal: 600,
      realizedCashFlow: 1400,
    });

    expect(summary.comparison).toEqual({
      previousMonth: "2026-03",
      incomeTotal: 1000,
      expenseTotal: 1500,
      cashFlow: -500,
      incomeDelta: 1000,
      expenseDelta: 0,
      cashFlowDelta: 1000,
      incomeChangePercent: 100,
      expenseChangePercent: 0,
      cashFlowChangePercent: 200,
    });
  });

  it("counts projected recurring amounts in forecasts and budgets exactly once when materialized", async () => {
    const owner = (await getSelfOwner(db))!;
    const category = await createCategory(db, {
      name: "Assinaturas",
      budget: 50,
      month: "2026-11",
    });
    const recurring = {
      ownerId: owner.id,
      dueDate: "2026-11-20",
      recurrence: true,
    };
    await createTransaction(db, {
      ...recurring,
      name: "Internet",
      type: "EXPENSE",
      amount: 24.95,
      categoryId: category.id,
    });
    await createTransaction(db, {
      ...recurring,
      name: "Receita mensal",
      type: "INCOME",
      amount: 100.05,
    });
    const options = {
      month: "2027-01",
      ownerId: owner.id,
      referenceDate: new Date(2026, 10, 15),
    };
    const forecast = await getMonthlySummary(db, options);
    expect(forecast.totals).toEqual({
      incomeTotal: 100.05,
      expenseTotal: 24.95,
      cashFlow: 75.1,
      paidIncomeTotal: 0,
      paidExpenseTotal: 0,
      realizedCashFlow: 0,
    });
    expect(forecast.comparison).toMatchObject({
      incomeTotal: 100.05,
      expenseTotal: 24.95,
      cashFlowDelta: 0,
    });
    expect(forecast.toPayAmount).toBe(24.95);
    expect(forecast.categoryBudgets[0]).toMatchObject({
      spentAmount: 24.95,
      remainingAmount: 25.05,
      percentage: 49.9,
    });
    await ensureRecurringInstallments(db, new Date(2027, 0, 1));
    expect(await getMonthlySummary(db, options)).toEqual(forecast);
  });

  it("computes monthly toPayAmount/overdue and separates previousMonthsOverdue only in the current month", async () => {
    const selfOwner = (await getSelfOwner(db))!;

    const janOverdue = await createTransaction(db, {
      name: "Conta Janeiro",
      type: "EXPENSE",
      amount: 300,
      dueDate: "2026-01-20",
      ownerId: selfOwner.id,
    });
    await registerInstallmentPayment(db, {
      installmentId: janOverdue.installments[0].id,
      amount: 100,
      paidAt: "2026-02-05",
    });

    await createTransaction(db, {
      name: "Conta Abril Vencida",
      type: "EXPENSE",
      amount: 250,
      dueDate: "2026-04-10",
      ownerId: selfOwner.id,
    });

    await createTransaction(db, {
      name: "Conta Hoje",
      type: "EXPENSE",
      amount: 400,
      dueDate: "2026-04-15",
      ownerId: selfOwner.id,
    });

    await createTransaction(db, {
      name: "Conta Fim do Mês",
      type: "EXPENSE",
      amount: 150,
      dueDate: "2026-04-28",
      ownerId: selfOwner.id,
    });

    const paidApril = await createTransaction(db, {
      name: "Conta Paga",
      type: "EXPENSE",
      amount: 500,
      dueDate: "2026-04-02",
      ownerId: selfOwner.id,
    });
    await settleInstallment(db, paidApril.installments[0].id, {
      confirmed: true,
    });

    await createTransaction(db, {
      name: "Receita Atrasada Não Conta",
      type: "INCOME",
      amount: 900,
      dueDate: "2026-04-01",
      ownerId: selfOwner.id,
    });

    await createTransaction(db, {
      name: "Conta Maio Futuro",
      type: "EXPENSE",
      amount: 700,
      dueDate: "2026-05-05",
      ownerId: selfOwner.id,
    });

    const referenceDate = new Date(2026, 3, 15, 23, 30, 0);

    const aprilSummary = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate,
    });
    expect(aprilSummary.overdueCount).toBe(1);
    expect(aprilSummary.overdueAmount).toBe(250);
    expect(aprilSummary.previousMonthsOverdueCount).toBe(1);
    expect(aprilSummary.previousMonthsOverdueAmount).toBe(200);
    expect(aprilSummary.toPayAmount).toBe(800);

    const januarySummary = await getMonthlySummary(db, {
      month: "2026-01",
      referenceDate,
    });
    expect(januarySummary.overdueCount).toBe(1);
    expect(januarySummary.overdueAmount).toBe(200);
    expect(januarySummary.previousMonthsOverdueCount).toBe(0);
    expect(januarySummary.previousMonthsOverdueAmount).toBe(0);
    expect(januarySummary.toPayAmount).toBe(200);

    const maySummary = await getMonthlySummary(db, {
      month: "2026-05",
      referenceDate,
    });
    expect(maySummary.overdueCount).toBe(0);
    expect(maySummary.overdueAmount).toBe(0);
    expect(maySummary.previousMonthsOverdueCount).toBe(0);
    expect(maySummary.previousMonthsOverdueAmount).toBe(0);
    expect(maySummary.toPayAmount).toBe(700);
  });

  it("filters summary metrics by ownerId", async () => {
    const selfOwner = (await getSelfOwner(db))!;
    const otherOwner = await createOwner(db, { name: "João" });
    const cat = await createCategory(db, {
      name: "Lazer",
      budget: 500,
      month: "2026-04",
    });

    await createTransaction(db, {
      name: "Salário Meu",
      type: "INCOME",
      amount: 3000,
      dueDate: "2026-04-05",
      ownerId: selfOwner.id,
    });
    await createTransaction(db, {
      name: "Cinema Meu",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-04-08",
      ownerId: selfOwner.id,
      categoryId: cat.id,
    });

    await createTransaction(db, {
      name: "Reembolso João",
      type: "INCOME",
      amount: 800,
      dueDate: "2026-04-06",
      ownerId: otherOwner.id,
    });
    await createTransaction(db, {
      name: "Jantar João",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-04-20",
      ownerId: otherOwner.id,
      categoryId: cat.id,
    });
    await createTransaction(db, {
      name: "Atrasada João",
      type: "EXPENSE",
      amount: 150,
      dueDate: "2026-03-20",
      ownerId: otherOwner.id,
    });

    const otherSummary = await getMonthlySummary(db, {
      month: "2026-04",
      ownerId: otherOwner.id,
      referenceDate: new Date(2026, 3, 15, 12, 0, 0),
    });

    expect(otherSummary.ownerId).toBe(otherOwner.id);
    expect(otherSummary.totals.incomeTotal).toBe(800);
    expect(otherSummary.totals.expenseTotal).toBe(200);
    expect(otherSummary.overdueCount).toBe(0);
    expect(otherSummary.overdueAmount).toBe(0);
    expect(otherSummary.previousMonthsOverdueCount).toBe(1);
    expect(otherSummary.previousMonthsOverdueAmount).toBe(150);
    expect(otherSummary.toPayAmount).toBe(200);
    expect(otherSummary.categoryBudgets[0].spentAmount).toBe(200);
  });

  it("computes categoryBudgets ordered by percentage DESC then categoryName NOCASE ASC and goalAmount", async () => {
    const selfOwner = (await getSelfOwner(db))!;

    const catBeta = await createCategory(db, {
      name: "beta",
      color: "#111111",
      icon: "star",
      budget: 200,
      month: "2026-01",
    });
    const catAlpha = await createCategory(db, {
      name: "Alpha",
      color: "#222222",
      icon: "heart",
      budget: 200,
      month: "2026-01",
    });
    const catExceeded = await createCategory(db, {
      name: "Mercado",
      color: "#333333",
      icon: "cart",
      budget: 100,
      month: "2026-02",
    });
    const catZero = await createCategory(db, {
      name: "Zero",
      budget: 100,
      month: "2026-01",
    });
    await removeCategoryBudget(db, catZero.id, "2026-04");
    await createCategory(db, { name: "Sem Orçamento" });
    const catDeleted = await createCategory(db, {
      name: "Deletada",
      budget: 300,
      month: "2026-01",
    });
    // Excluída em abril: o orçamento vale só até março, sem aparecer em abril.
    await deleteCategory(db, catDeleted.id, { month: "2026-04" });
    await setCategoryBudget(db, catAlpha.id, "2026-05", 999);

    await createTransaction(db, {
      name: "Compra Alpha",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-04-05",
      ownerId: selfOwner.id,
      categoryId: catAlpha.id,
    });
    await createTransaction(db, {
      name: "Compra Beta",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-04-06",
      ownerId: selfOwner.id,
      categoryId: catBeta.id,
    });
    await createTransaction(db, {
      name: "Compra Mercado",
      type: "EXPENSE",
      amount: 125.5,
      dueDate: "2026-04-07",
      ownerId: selfOwner.id,
      categoryId: catExceeded.id,
    });
    await createTransaction(db, {
      name: "Reembolso Mercado",
      type: "INCOME",
      amount: 50,
      dueDate: "2026-04-08",
      ownerId: selfOwner.id,
      categoryId: catExceeded.id,
    });

    await setGoalForMonth(db, "2026-02", 1200);
    await setGoalForMonth(db, "2026-05", 2500);

    const summary = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate: new Date(2026, 3, 15, 12, 0, 0),
    });

    expect(summary.goalAmount).toBe(1200);
    expect(summary.categoryBudgets).toEqual([
      {
        categoryId: catExceeded.id,
        categoryName: "Mercado",
        categoryColor: "#333333",
        categoryIcon: "cart",
        budgetAmount: 100,
        spentAmount: 125.5,
        remainingAmount: -25.5,
        percentage: 125.5,
        isExceeded: true,
      },
      {
        categoryId: catAlpha.id,
        categoryName: "Alpha",
        categoryColor: "#222222",
        categoryIcon: "heart",
        budgetAmount: 200,
        spentAmount: 100,
        remainingAmount: 100,
        percentage: 50,
        isExceeded: false,
      },
      {
        categoryId: catBeta.id,
        categoryName: "beta",
        categoryColor: "#111111",
        categoryIcon: "star",
        budgetAmount: 200,
        spentAmount: 100,
        remainingAmount: 100,
        percentage: 50,
        isExceeded: false,
      },
    ]);

    await removeGoalFromMonth(db, "2026-04");
    const summaryAfterRemovedGoal = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate: new Date(2026, 3, 15, 12, 0, 0),
    });
    expect(summaryAfterRemovedGoal.goalAmount).toBeNull();
  });

  it("reports first-use progress across all months and ignores deleted records", async () => {
    const empty = {
      hasCategory: false,
      hasTransaction: false,
      hasInvoice: false,
    };
    expect(await getFirstUseProgress(db)).toEqual(empty);

    const category = await createCategory(db, { name: "Mercado" });
    const invoice = await createInvoice(db, { name: "Nubank", dueDay: 10 });
    const ownerId = (await getSelfOwner(db))!.id;
    const transaction = await createTransaction(db, {
      ownerId,
      name: "Antiga",
      amount: 10,
      type: "EXPENSE",
      dueDate: "2020-01-05",
    });
    expect(await getFirstUseProgress(db)).toEqual({
      hasCategory: true,
      hasTransaction: true,
      hasInvoice: true,
    });

    await deleteCategory(db, category.id);
    await deleteInvoice(db, invoice.id);
    await deleteTransaction(db, transaction.id);
    expect(await getFirstUseProgress(db)).toEqual(empty);
  });

  it("treats a missing first-use row as no progress", async () => {
    jest.spyOn(db, "getFirstAsync").mockResolvedValueOnce(null);
    expect(await getFirstUseProgress(db)).toEqual({
      hasCategory: false,
      hasTransaction: false,
      hasInvoice: false,
    });
  });

  it("computes monthly realized totals accurately when paid_at is a local date key", async () => {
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
      const ownerId = (await getSelfOwner(db))!.id;
      const salary = await createTransaction(db, {
        ownerId,
        name: "Salário Novembro",
        type: "INCOME",
        amount: 3000,
        dueDate: "2026-11-30",
      });
      const rent = await createTransaction(db, {
        ownerId,
        name: "Aluguel Novembro",
        type: "EXPENSE",
        amount: 1200,
        dueDate: "2026-11-30",
      });

      const settledSalary = await settleInstallment(
        db,
        salary.installments[0].id,
        { confirmed: true }
      );
      const settledRent = await settleInstallment(db, rent.installments[0].id, {
        confirmed: true,
      });

      expect(settledSalary.paidAt).toBe("2026-11-30");
      expect(settledRent.paidAt).toBe("2026-11-30");

      const summary = await getMonthlySummary(db, {
        month: "2026-11",
        referenceDate: new Date("2026-12-01T01:00:00.000Z"),
      });
      expect(summary.totals).toEqual({
        incomeTotal: 3000,
        expenseTotal: 1200,
        cashFlow: 1800,
        paidIncomeTotal: 3000,
        paidExpenseTotal: 1200,
        realizedCashFlow: 1800,
      });
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });

  it("attributes realized totals to payment month (cash basis) while keeping pending/overdue on due_date", async () => {
    const ownerId = (await getSelfOwner(db))!.id;
    const category = await createCategory(db, {
      name: "Moradia",
      budget: 500,
      month: "2026-01",
    });

    const janBill = await createTransaction(db, {
      name: "Luz Janeiro",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-10",
      ownerId,
      categoryId: category.id,
    });

    const janBefore = await getMonthlySummary(db, {
      month: "2026-01",
      referenceDate: new Date(2026, 2, 15, 12, 0, 0),
    });
    expect(janBefore.toPayAmount).toBe(100);
    expect(janBefore.overdueAmount).toBe(100);
    expect(janBefore.totals.paidExpenseTotal).toBe(0);

    await settleInstallment(db, janBill.installments[0].id, {
      confirmed: true,
      paidAt: "2026-03-05",
    });

    const janAfter = await getMonthlySummary(db, {
      month: "2026-01",
      referenceDate: new Date(2026, 2, 15, 12, 0, 0),
    });
    expect(janAfter.totals.expenseTotal).toBe(100);
    expect(janAfter.totals.paidExpenseTotal).toBe(0);
    expect(janAfter.toPayAmount).toBe(0);
    expect(janAfter.overdueAmount).toBe(0);
    expect(janAfter.categoryBudgets[0].spentAmount).toBe(100);

    const marAfter = await getMonthlySummary(db, {
      month: "2026-03",
      referenceDate: new Date(2026, 2, 15, 12, 0, 0),
    });
    expect(marAfter.totals.expenseTotal).toBe(0);
    expect(marAfter.totals.paidExpenseTotal).toBe(100);
    expect(marAfter.totals.realizedCashFlow).toBe(-100);
    expect(marAfter.categoryBudgets[0].spentAmount).toBe(0);

    const months = await listSummaryMonths(db, ownerId);
    expect(months.map((row) => row.month).sort()).toEqual([
      "2026-01",
      "2026-03",
    ]);
  });

  it("splits partial payments across payment months and resets realized on revert", async () => {
    const ownerId = (await getSelfOwner(db))!.id;
    const tx = await createTransaction(db, {
      name: "Conta Parcela Única",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-10",
      ownerId,
    });
    const instId = tx.installments[0].id;

    await registerInstallmentPayment(db, {
      installmentId: instId,
      amount: 40,
      paidAt: "2026-02-10",
    });
    await registerInstallmentPayment(db, {
      installmentId: instId,
      amount: 60,
      paidAt: "2026-03-05",
    });

    const ref = new Date(2026, 2, 15, 12, 0, 0);
    expect(
      (await getMonthlySummary(db, { month: "2026-01", referenceDate: ref }))
        .totals.paidExpenseTotal
    ).toBe(0);
    expect(
      (await getMonthlySummary(db, { month: "2026-02", referenceDate: ref }))
        .totals.paidExpenseTotal
    ).toBe(40);
    expect(
      (await getMonthlySummary(db, { month: "2026-03", referenceDate: ref }))
        .totals.paidExpenseTotal
    ).toBe(60);

    await revertInstallmentPayment(db, instId, { confirmed: true });

    expect(
      (await getMonthlySummary(db, { month: "2026-02", referenceDate: ref }))
        .totals.paidExpenseTotal
    ).toBe(0);
    expect(
      (await getMonthlySummary(db, { month: "2026-03", referenceDate: ref }))
        .totals.paidExpenseTotal
    ).toBe(0);
    expect(
      (await getMonthlySummary(db, { month: "2026-01", referenceDate: ref }))
        .toPayAmount
    ).toBe(100);
  });

  it("handles month-start cutoffs, today-not-overdue, Dec/Jan rollover, and local date near UTC midnight", async () => {
    const ownerId = (await getSelfOwner(db))!.id;

    await createTransaction(db, {
      name: "Fim de Dezembro",
      type: "EXPENSE",
      amount: 120,
      dueDate: "2025-12-31",
      ownerId,
    });
    await createTransaction(db, {
      name: "Dia 1 Janeiro",
      type: "EXPENSE",
      amount: 80,
      dueDate: "2026-01-01",
      ownerId,
    });

    const janFirstSummary = await getMonthlySummary(db, {
      month: "2026-01",
      referenceDate: new Date(2026, 0, 1, 12, 0, 0),
    });
    expect(janFirstSummary.toPayAmount).toBe(80);
    expect(janFirstSummary.overdueCount).toBe(0);
    expect(janFirstSummary.overdueAmount).toBe(0);
    expect(janFirstSummary.previousMonthsOverdueCount).toBe(1);
    expect(janFirstSummary.previousMonthsOverdueAmount).toBe(120);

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

    try {
      await createTransaction(db, {
        name: "Vence Hoje Local",
        type: "EXPENSE",
        amount: 45,
        dueDate: "2026-11-30",
        ownerId,
      });

      const localRef = new Date("2026-12-01T01:00:00.000Z");
      const novSummary = await getMonthlySummary(db, {
        month: "2026-11",
        referenceDate: localRef,
      });
      expect(novSummary.toPayAmount).toBe(45);
      expect(novSummary.overdueCount).toBe(0);
      expect(novSummary.previousMonthsOverdueCount).toBe(2);
      expect(novSummary.previousMonthsOverdueAmount).toBe(200);

      const decSummary = await getMonthlySummary(db, {
        month: "2026-12",
        referenceDate: localRef,
      });
      expect(decSummary.previousMonthsOverdueCount).toBe(0);
      expect(decSummary.previousMonthsOverdueAmount).toBe(0);
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });

  it("excludes PAID, INCOME, deleted transactions and projected recurrences from overdue and previousMonthsOverdue", async () => {
    const ownerId = (await getSelfOwner(db))!.id;

    const paidOld = await createTransaction(db, {
      name: "Paga Antiga",
      type: "EXPENSE",
      amount: 90,
      dueDate: "2026-01-10",
      ownerId,
    });
    await settleInstallment(db, paidOld.installments[0].id, {
      confirmed: true,
      paidAt: "2026-01-10",
    });

    await createTransaction(db, {
      name: "Receita Antiga",
      type: "INCOME",
      amount: 500,
      dueDate: "2026-01-15",
      ownerId,
    });

    const deletedOld = await createTransaction(db, {
      name: "Deletada Antiga",
      type: "EXPENSE",
      amount: 70,
      dueDate: "2026-01-20",
      ownerId,
    });
    await deleteTransaction(db, deletedOld.id);

    await createTransaction(db, {
      name: "Assinatura Recorrente",
      type: "EXPENSE",
      amount: 50,
      dueDate: "2026-02-05",
      ownerId,
      recurrence: true,
    });

    const referenceDate = new Date(2026, 3, 20, 12, 0, 0);
    const aprilSummary = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate,
    });

    // Only the materialized Feb installment counts as previousMonthsOverdue;
    // the projected April recurrence enters only monthly toPayAmount.
    expect(aprilSummary.toPayAmount).toBe(50);
    expect(aprilSummary.overdueCount).toBe(0);
    expect(aprilSummary.overdueAmount).toBe(0);
    expect(aprilSummary.previousMonthsOverdueCount).toBe(1);
    expect(aprilSummary.previousMonthsOverdueAmount).toBe(50);
  });

  it("applies owner, category and uncategorized filters to both monthly and previousMonthsOverdue metrics", async () => {
    const selfOwner = (await getSelfOwner(db))!;
    const maria = await createOwner(db, { name: "Maria" });
    const food = await createCategory(db, { name: "Mercado" });
    const transport = await createCategory(db, { name: "Transporte" });

    await createTransaction(db, {
      name: "Mercado Antigo Meu",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-02-10",
      ownerId: selfOwner.id,
      categoryId: food.id,
    });
    await createTransaction(db, {
      name: "Transporte Antigo Maria",
      type: "EXPENSE",
      amount: 75,
      dueDate: "2026-02-15",
      ownerId: maria.id,
      categoryId: transport.id,
    });
    await createTransaction(db, {
      name: "Avulsa Antiga Meu",
      type: "EXPENSE",
      amount: 40,
      dueDate: "2026-03-05",
      ownerId: selfOwner.id,
    });
    await createTransaction(db, {
      name: "Mercado Abril Meu",
      type: "EXPENSE",
      amount: 60,
      dueDate: "2026-04-05",
      ownerId: selfOwner.id,
      categoryId: food.id,
    });
    await createTransaction(db, {
      name: "Avulsa Abril Maria",
      type: "EXPENSE",
      amount: 25,
      dueDate: "2026-04-20",
      ownerId: maria.id,
    });

    const referenceDate = new Date(2026, 3, 15, 12, 0, 0);

    const all = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate,
    });
    expect(all.toPayAmount).toBe(85);
    expect(all.overdueCount).toBe(1);
    expect(all.overdueAmount).toBe(60);
    expect(all.previousMonthsOverdueCount).toBe(3);
    expect(all.previousMonthsOverdueAmount).toBe(215);

    const mineFood = await getMonthlySummary(db, {
      month: "2026-04",
      ownerId: selfOwner.id,
      categoryId: food.id,
      referenceDate,
    });
    expect(mineFood.toPayAmount).toBe(60);
    expect(mineFood.overdueCount).toBe(1);
    expect(mineFood.overdueAmount).toBe(60);
    expect(mineFood.previousMonthsOverdueCount).toBe(1);
    expect(mineFood.previousMonthsOverdueAmount).toBe(100);

    const uncategorized = await getMonthlySummary(db, {
      month: "2026-04",
      categoryId: "uncategorized",
      referenceDate,
    });
    expect(uncategorized.toPayAmount).toBe(25);
    expect(uncategorized.overdueCount).toBe(0);
    expect(uncategorized.previousMonthsOverdueCount).toBe(1);
    expect(uncategorized.previousMonthsOverdueAmount).toBe(40);
  });

  it("tracks cent-level partial payments, full settlement, and revert on previousMonthsOverdue while preserving ZIO-39 cash basis", async () => {
    const ownerId = (await getSelfOwner(db))!.id;
    const janTx = await createTransaction(db, {
      name: "Parcela Antiga Centavos",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-10",
      ownerId,
    });
    const instId = janTx.installments[0].id;
    const aprilRef = new Date(2026, 3, 15, 12, 0, 0);

    await registerInstallmentPayment(db, {
      installmentId: instId,
      amount: 33.33,
      paidAt: "2026-02-10",
    });

    const afterPartial = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate: aprilRef,
    });
    expect(afterPartial.previousMonthsOverdueCount).toBe(1);
    expect(afterPartial.previousMonthsOverdueAmount).toBe(66.67);
    expect(afterPartial.toPayAmount).toBe(0);
    expect(afterPartial.totals.paidExpenseTotal).toBe(0);

    await registerInstallmentPayment(db, {
      installmentId: instId,
      amount: 66.67,
      paidAt: "2026-04-12",
    });

    const afterSettle = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate: aprilRef,
    });
    expect(afterSettle.previousMonthsOverdueCount).toBe(0);
    expect(afterSettle.previousMonthsOverdueAmount).toBe(0);
    expect(afterSettle.totals.paidExpenseTotal).toBe(66.67);

    await revertInstallmentPayment(db, instId, { confirmed: true });

    const afterRevert = await getMonthlySummary(db, {
      month: "2026-04",
      referenceDate: aprilRef,
    });
    expect(afterRevert.previousMonthsOverdueCount).toBe(1);
    expect(afterRevert.previousMonthsOverdueAmount).toBe(100);
    expect(afterRevert.totals.paidExpenseTotal).toBe(0);
  });
});
