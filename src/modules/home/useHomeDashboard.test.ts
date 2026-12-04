import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import {
  createCategory,
  deleteCategory,
  createInvoice,
  getInvoiceMonthSummary,
  createOwner,
  createTransaction,
  getSelfOwner,
  settleInstallment,
  setCategoryBudget,
} from "../../database";
import { loadHomeDashboard } from "./useHomeDashboard";

it("keeps filters, monthly charts and bills scoped to the local profile", async () => {
  const db = await createTestDatabase();
  try {
    const owner = (await getSelfOwner(db))!;
    const other = await createOwner(db, { name: "Ana" });
    const food = await createCategory(db, {
      name: "Mercado",
      color: "#227755",
    });
    await setCategoryBudget(db, food.id, "2026-11", 300);
    const create = (
      name: string,
      amount: number,
      categoryId?: string,
      ownerId = owner.id,
      dueDate = "2026-11-10"
    ) =>
      createTransaction(db, {
        name,
        type: "EXPENSE",
        amount,
        dueDate,
        ownerId,
        categoryId,
      });
    const paid = await create("Feira", 25.1, food.id);
    await settleInstallment(db, paid.installments[0].id, {
      confirmed: true,
      paidAt: "2026-11-11",
    });
    await create("Mercado", 24.9, food.id);
    await create("Avulsa", 50);
    await create("Alheia", 77, food.id, other.id);
    await create("Antiga", 32, food.id, owner.id, "2025-11-10");
    await create("Mês anterior", 18, food.id, owner.id, "2026-10-10");
    await create("Outro gasto anterior", 27, undefined, owner.id, "2026-10-11");
    await createTransaction(db, {
      name: "Salário",
      type: "INCOME",
      amount: 130,
      ownerId: owner.id,
      dueDate: "2026-11-01",
    });
    const all = await loadHomeDashboard(db, "2026-11", null, owner.id);
    expect(all.summary.totals.expenseTotal).toBe(100);
    expect(all.months).toContain("2025-11");
    expect(all.expenses).toEqual([
      { id: food.id, name: "Mercado", color: "#227755", amount: 50 },
      {
        id: "uncategorized",
        name: "Sem categoria",
        color: "#64748B",
        amount: 50,
      },
    ]);
    expect(all.bills.map((i) => i.name).sort()).toEqual(["Avulsa", "Mercado"]);
    const filtered = await loadHomeDashboard(db, "2026-11", food.id, owner.id);
    expect(filtered.summary.totals).toMatchObject({
      expenseTotal: 50,
      paidExpenseTotal: 25.1,
    });
    expect(filtered.summary.comparison.expenseTotal).toBe(18);
    expect(filtered.bills.map((i) => i.name)).toEqual(["Mercado"]);
    const uncategorized = await loadHomeDashboard(
      db,
      "2026-11",
      "uncategorized",
      owner.id
    );
    expect(uncategorized.summary.totals.expenseTotal).toBe(50);
    expect(uncategorized.summary.categoryBudgets).toEqual([]);
    expect(filtered.summary.categoryBudgets).toHaveLength(1);
    expect(uncategorized.summary.comparison.expenseTotal).toBe(27);
    expect(uncategorized.expenses).toHaveLength(1);
    await db.runAsync("UPDATE owners SET is_self = 0");
    await expect(
      loadHomeDashboard(db, "2026-11", null, null)
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  } finally {
    await db.closeAsync();
  }
});

it("includes purchases from other owners by default and matches the invoice total", async () => {
  const db = await createTestDatabase();
  try {
    const self = (await getSelfOwner(db))!;
    const maria = await createOwner(db, { name: "Maria" });
    const card = await createInvoice(db, { name: "Cartão", dueDay: 10 });
    const buy = (name: string, amount: number, ownerId: string) =>
      createTransaction(db, {
        name,
        type: "EXPENSE",
        amount,
        dueDate: "2026-11-10",
        ownerId,
        invoiceId: card.id,
      });
    await buy("Minha", 100, self.id);
    await buy("Da Maria", 300, maria.id);
    await createTransaction(db, {
      name: "Maria antiga",
      type: "INCOME",
      amount: 10,
      dueDate: "2025-05-10",
      ownerId: maria.id,
    });
    const invoice = await getInvoiceMonthSummary(db, card.id, "2026-11");

    const all = await loadHomeDashboard(db, "2026-11", null, null);
    expect(all.ownerLabel).toBe("Todos");
    expect(all.ownerId).toBeUndefined();
    expect(all.owners).toEqual([
      { id: self.id, name: "Você" },
      { id: maria.id, name: "Maria" },
    ]);
    expect(all.summary.totals.expenseTotal).toBe(400);
    expect(all.summary.toPayAmount).toBe(invoice.pendingAmount);
    expect(all.bills.map((bill) => bill.name).sort()).toEqual([
      "Da Maria",
      "Minha",
    ]);
    expect(all.months).toContain("2025-05");

    const mine = await loadHomeDashboard(db, "2026-11", null, self.id);
    expect(mine.ownerLabel).toBe("Você");
    expect(mine.summary.totals.expenseTotal).toBe(100);
    expect(mine.months).not.toContain("2025-05");

    const hers = await loadHomeDashboard(db, "2026-11", null, maria.id);
    expect(hers.ownerLabel).toBe("Maria");
    expect(hers.summary.totals.expenseTotal).toBe(300);
    expect(hers.bills.map((bill) => bill.name)).toEqual(["Da Maria"]);

    const stale = await loadHomeDashboard(db, "2026-11", null, "removido");
    expect(stale.ownerLabel).toBe("Todos");
    expect(stale.summary.totals.expenseTotal).toBe(400);
  } finally {
    await db.closeAsync();
  }
});

it("uses injected referenceDate for current month, keeps charts/budgets/bills monthly, and exposes previousMonthsOverdue separately", async () => {
  const db = await createTestDatabase();
  try {
    const owner = (await getSelfOwner(db))!;
    const food = await createCategory(db, {
      name: "Mercado",
      color: "#227755",
    });
    await setCategoryBudget(db, food.id, "2026-04", 300);

    await createTransaction(db, {
      name: "Atrasada Janeiro",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-10",
      ownerId: owner.id,
      categoryId: food.id,
    });
    await createTransaction(db, {
      name: "Conta Abril",
      type: "EXPENSE",
      amount: 120,
      dueDate: "2026-04-20",
      ownerId: owner.id,
      categoryId: food.id,
    });

    const referenceDate = new Date(2026, 3, 15, 12, 0, 0);
    const april = await loadHomeDashboard(
      db,
      "2026-04",
      null,
      null,
      referenceDate
    );

    expect(april.summary.toPayAmount).toBe(120);
    expect(april.summary.overdueCount).toBe(0);
    expect(april.summary.previousMonthsOverdueCount).toBe(1);
    expect(april.summary.previousMonthsOverdueAmount).toBe(200);
    expect(april.bills.map((bill) => bill.name)).toEqual(["Conta Abril"]);
    expect(april.expenses).toEqual([
      { id: food.id, name: "Mercado", color: "#227755", amount: 120 },
    ]);
    expect(april.summary.categoryBudgets[0].spentAmount).toBe(120);
    expect(april.months).toEqual(["2026-05", "2026-04", "2026-03", "2026-01"]);
    expect(april.firstUse.hasTransaction).toBe(true);

    const may = await loadHomeDashboard(
      db,
      "2026-05",
      null,
      null,
      referenceDate
    );
    expect(may.summary.previousMonthsOverdueCount).toBe(0);
    expect(may.summary.previousMonthsOverdueAmount).toBe(0);
    expect(may.firstUse.hasTransaction).toBe(true);
  } finally {
    await db.closeAsync();
  }
});

it("keeps the name and color of a deleted category in the month history", async () => {
  const db = await createTestDatabase();
  try {
    const owner = (await getSelfOwner(db))!;
    const food = await createCategory(db, {
      name: "Mercado",
      color: "#227755",
    });
    await createTransaction(db, {
      name: "Feira",
      type: "EXPENSE",
      amount: 40,
      dueDate: "2026-10-10",
      ownerId: owner.id,
      categoryId: food.id,
    });
    await deleteCategory(db, food.id, { month: "2026-11" });

    const history = await loadHomeDashboard(db, "2026-10", null, owner.id);

    expect(history.expenses).toEqual([
      {
        id: food.id,
        name: "Mercado",
        color: "#227755",
        amount: 40,
      },
    ]);
    expect(history.categories).toEqual([]);
  } finally {
    await db.closeAsync();
  }
});
