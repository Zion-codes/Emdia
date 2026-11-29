import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import {
  createCategory,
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
    const all = await loadHomeDashboard(db, "2026-11", null);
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
    const filtered = await loadHomeDashboard(db, "2026-11", food.id);
    expect(filtered.summary.totals).toMatchObject({
      expenseTotal: 50,
      paidExpenseTotal: 25.1,
    });
    expect(filtered.summary.comparison.expenseTotal).toBe(18);
    expect(filtered.bills.map((i) => i.name)).toEqual(["Mercado"]);
    const uncategorized = await loadHomeDashboard(
      db,
      "2026-11",
      "uncategorized"
    );
    expect(uncategorized.summary.totals.expenseTotal).toBe(50);
    expect(uncategorized.summary.categoryBudgets).toEqual([]);
    expect(filtered.summary.categoryBudgets).toHaveLength(1);
    expect(uncategorized.summary.comparison.expenseTotal).toBe(27);
    expect(uncategorized.expenses).toHaveLength(1);
    await db.runAsync("UPDATE owners SET is_self = 0");
    await expect(loadHomeDashboard(db, "2026-11", null)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  } finally {
    await db.closeAsync();
  }
});
