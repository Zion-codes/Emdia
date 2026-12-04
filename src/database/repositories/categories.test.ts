import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { DatabaseError } from "../errors";
import {
  type Category,
  createCategory,
  deleteCategory,
  getCategoryBudgetForMonth,
  getCategoryById,
  listCategories,
  listCategoryColors,
  listCategoryBudgetHistory,
  removeCategoryBudget,
  setCategoryBudget,
  updateCategory,
} from "./categories";
import { createInvoice, getInvoiceMonthSummary } from "./invoices";
import { createOwner, getOwnerStatement, type Owner } from "./owners";
import { getMonthlySummary } from "./summary";
import {
  createTransaction,
  getTransactionById,
  listTransactions,
  type TransactionWithInstallments,
  updateTransaction,
} from "./transactions";

describe("categories repository", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("creates, lists, and gets categories ordered case-insensitively with optional budget", async () => {
    const food = await createCategory(db, {
      name: " Alimentação ",
      color: "#ff0000",
      icon: "utensils",
      budget: 800,
      month: "2026-03",
    });
    const transport = await createCategory(db, {
      name: "transporte",
      budget: 0,
      month: "2026-03",
    });
    const leisure = await createCategory(db, {
      name: "Lazer",
    });

    expect(food.name).toBe("Alimentação");
    expect(food.budget).toBe(800);
    expect(transport.budget).toBeNull();
    expect(leisure.budget).toBeNull();

    const list = await listCategories(db, { month: "2026-03" });
    expect(list.map((item) => item.name)).toEqual([
      "Alimentação",
      "Lazer",
      "transporte",
    ]);
    expect(list[0].budget).toBe(800);

    const fetched = await getCategoryById(db, food.id, { month: "2026-04" });
    expect(fetched?.budget).toBe(800);
    expect(await getCategoryById(db, "missing")).toBeNull();
  });

  it("uses current month by default when listing categories", async () => {
    jest.setSystemTime(new Date(2026, 4, 15));
    await createCategory(db, {
      name: "Saúde",
      budget: 500,
    });

    const list = await listCategories(db);
    expect(list).toHaveLength(1);
    expect(list[0].budget).toBe(500);
  });

  it("validates category name and updates fields", async () => {
    await expect(createCategory(db, { name: "   " })).rejects.toThrow(
      DatabaseError
    );

    const created = await createCategory(db, {
      name: "Moradia",
      color: "#111",
      icon: "home",
    });

    const updatedNameOnly = await updateCategory(db, created.id, {
      name: " Casa ",
    });
    expect(updatedNameOnly.name).toBe("Casa");
    expect(updatedNameOnly.color).toBe("#111");
    expect(updatedNameOnly.icon).toBe("home");

    const updatedMetaOnly = await updateCategory(db, created.id, {
      color: null,
      icon: "building",
    });
    expect(updatedMetaOnly.name).toBe("Casa");
    expect(updatedMetaOnly.color).toBeNull();
    expect(updatedMetaOnly.icon).toBe("building");

    await expect(
      updateCategory(db, "missing", { name: "Teste" })
    ).rejects.toThrow("Categoria não encontrada.");
    await expect(updateCategory(db, created.id, { name: "" })).rejects.toThrow(
      "O nome da categoria é obrigatório."
    );
  });

  it("rolls back a rename when the budget cannot be saved", async () => {
    const category = await createCategory(db, { name: "Casa", budget: 100 });
    await expect(
      updateCategory(db, category.id, { name: "Moradia", budget: -1 })
    ).rejects.toThrow(DatabaseError);
    expect(await getCategoryById(db, category.id)).toMatchObject({
      name: "Casa",
      budget: 100,
    });
  });

  describe("exclusão preservando o histórico", () => {
    const NOW = new Date(2026, 10, 15, 12);

    beforeEach(() => {
      jest.setSystemTime(NOW);
    });

    async function seedHistory(): Promise<{
      owner: Owner;
      category: Category;
      past: TransactionWithInstallments;
      future: TransactionWithInstallments;
    }> {
      const owner = await createOwner(db, { name: "Bia" });
      const category = await createCategory(db, {
        name: "Educação",
        color: "#112233",
        budget: 400,
        month: "2026-08",
      });
      const create = (
        name: string,
        dueDate: string
      ): Promise<TransactionWithInstallments> =>
        createTransaction(db, {
          name,
          type: "EXPENSE",
          amount: 100,
          ownerId: owner.id,
          categoryId: category.id,
          dueDate,
        });
      const past = await create("Curso", "2026-09-10");
      const future = await create("Matrícula", "2027-01-10");
      return { owner, category, past, future };
    }

    it("keeps the transaction link and the category name in the history", async () => {
      const { category, past } = await seedHistory();

      await deleteCategory(db, category.id);

      expect(await getCategoryById(db, category.id)).toBeNull();
      expect((await listCategories(db)).map((item) => item.id)).toEqual([]);
      const [item] = await listTransactions(db, { month: "2026-09" });
      expect(item).toMatchObject({
        categoryId: category.id,
        categoryName: "Educação",
      });
      const detail = await getTransactionById(db, past.id);
      expect(detail?.categoryId).toBe(category.id);
      expect(
        (await listTransactions(db, { categoryId: category.id })).length
      ).toBe(2);
    });

    it("keeps past budgets in the reports and ends the budget at the current month", async () => {
      const { category } = await seedHistory();
      await setCategoryBudget(db, category.id, "2026-10", 500);

      await deleteCategory(db, category.id);

      for (const [month, amount] of [
        ["2026-08", 400],
        ["2026-09", 400],
        ["2026-10", 500],
      ] as const) {
        const summary = await getMonthlySummary(db, { month });
        expect(summary.categoryBudgets).toMatchObject([
          {
            categoryId: category.id,
            categoryName: "Educação",
            categoryColor: "#112233",
            budgetAmount: amount,
          },
        ]);
      }
      for (const month of ["2026-11", "2026-12", "2027-01"]) {
        expect(
          (await getMonthlySummary(db, { month })).categoryBudgets
        ).toEqual([]);
        expect(await getCategoryBudgetForMonth(db, category.id, month)).toBe(
          null
        );
      }
      expect(await getCategoryBudgetForMonth(db, category.id, "2026-10")).toBe(
        500
      );
    });

    it("removes budgets scheduled for the current and future months", async () => {
      const { category } = await seedHistory();
      await setCategoryBudget(db, category.id, "2026-11", 600);
      await setCategoryBudget(db, category.id, "2027-02", 700);

      await deleteCategory(db, category.id);

      expect(await getCategoryBudgetForMonth(db, category.id, "2027-03")).toBe(
        null
      );
      expect(await getCategoryBudgetForMonth(db, category.id, "2026-10")).toBe(
        400
      );
      const active = await db.getAllAsync<{ month: string; amount: number }>(
        `SELECT month, amount FROM category_budgets
         WHERE category_id = ? AND deleted_at IS NULL ORDER BY month`,
        category.id
      );
      expect(active).toEqual([
        { month: "2026-08", amount: 40000 },
        { month: "2026-11", amount: 0 },
      ]);
    });

    it("deletes a category without budget or transactions", async () => {
      const category = await createCategory(db, { name: "Vazia" });

      await deleteCategory(db, category.id, { month: "2026-11" });

      expect(await getCategoryById(db, category.id)).toBeNull();
      const rows = await db.getAllAsync(
        "SELECT id FROM category_budgets WHERE category_id = ?",
        category.id
      );
      expect(rows).toEqual([]);
      await expect(deleteCategory(db, category.id)).rejects.toThrow(
        "Categoria não encontrada."
      );
      await expect(
        deleteCategory(db, category.id, { month: "invalid" })
      ).rejects.toThrow();
    });

    it("counts transactions affected by the deletion, including occurrence overrides", async () => {
      const { owner, category } = await seedHistory();
      const other = await createCategory(db, { name: "Outra" });
      const overridden = await createTransaction(db, {
        name: "Mercado",
        type: "EXPENSE",
        amount: 50,
        ownerId: owner.id,
        categoryId: other.id,
        dueDate: "2026-10-05",
      });
      await db.runAsync(
        `UPDATE installments
         SET override_category_id = ?, override_category_set = 1
         WHERE transaction_id = ?`,
        category.id,
        overridden.id
      );

      const [listed] = await listCategories(db);
      expect(listed.transactionsCount).toBe(3);
      expect((await getCategoryById(db, other.id))?.transactionsCount).toBe(1);

      await deleteCategory(db, category.id);

      const [item] = await listTransactions(db, { month: "2026-10" });
      expect(item.categoryId).toBe(category.id);
      expect(item.categoryName).toBe("Educação");
      const row = await db.getFirstAsync<{
        override_category_id: string;
        override_category_set: number;
      }>(
        `SELECT override_category_id, override_category_set
         FROM installments WHERE transaction_id = ?`,
        overridden.id
      );
      expect(row).toEqual({
        override_category_id: category.id,
        override_category_set: 1,
      });
    });

    it("does not offer the deleted category for new links", async () => {
      const { owner, category, past } = await seedHistory();
      await deleteCategory(db, category.id);

      await expect(
        createTransaction(db, {
          name: "Novo",
          type: "EXPENSE",
          amount: 10,
          ownerId: owner.id,
          categoryId: category.id,
          dueDate: "2026-11-20",
        })
      ).rejects.toThrow("Categoria não encontrada.");
      await expect(
        setCategoryBudget(db, category.id, "2026-12", 10)
      ).rejects.toThrow("Categoria não encontrada.");
      const another = await createTransaction(db, {
        name: "Sem categoria",
        type: "EXPENSE",
        amount: 10,
        ownerId: owner.id,
        dueDate: "2026-11-20",
      });
      await expect(
        updateTransaction(db, another.id, { categoryId: category.id })
      ).rejects.toThrow("Categoria não encontrada.");

      const edited = await updateTransaction(db, past.id, {
        name: "Curso editado",
      });
      expect(edited.name).toBe("Curso editado");
      expect(edited.categoryId).toBe(category.id);
      const cleared = await updateTransaction(db, past.id, {
        categoryId: null,
      });
      expect(cleared.categoryId).toBeNull();
    });

    it("keeps a deleted category on recurring edits and occurrence overrides", async () => {
      const owner = await createOwner(db, { name: "Bia" });
      const category = await createCategory(db, { name: "Assinatura" });
      const recurring = await createTransaction(db, {
        name: "Streaming",
        type: "EXPENSE",
        amount: 30,
        ownerId: owner.id,
        categoryId: category.id,
        dueDate: "2026-09-10",
        recurrence: true,
      });
      await db.runAsync(
        `INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, override_category_id, override_category_set, created_at, updated_at, deleted_at)
         VALUES ('rec-2', ?, 2, 3000, 0, '2026-10-10', NULL, 'PENDING', ?, 1, 't', 't', NULL)`,
        recurring.id,
        category.id
      );
      await deleteCategory(db, category.id);

      await expect(
        updateTransaction(db, recurring.id, {
          categoryId: category.id,
          recurrenceScope: "all",
          occurrenceNumber: 2,
        })
      ).rejects.toThrow("Categoria não encontrada.");

      await updateTransaction(db, recurring.id, {
        name: "Streaming HD",
        recurrenceScope: "this",
        occurrenceNumber: 2,
      });
      await updateTransaction(db, recurring.id, {
        amount: 35,
        recurrenceScope: "all",
        occurrenceNumber: 2,
      });

      const [item] = await listTransactions(db, { month: "2026-10" });
      expect(item).toMatchObject({
        name: "Streaming HD",
        categoryId: category.id,
        categoryName: "Assinatura",
      });
    });

    it("lets a new category reuse the name without taking over the history", async () => {
      const { category } = await seedHistory();
      await deleteCategory(db, category.id);

      const recreated = await createCategory(db, {
        name: "Educação",
        budget: 250,
        month: "2026-11",
      });

      expect(recreated.id).not.toBe(category.id);
      const [listed] = await listCategories(db);
      expect(listed).toMatchObject({
        id: recreated.id,
        transactionsCount: 0,
        budget: 250,
      });
      const [item] = await listTransactions(db, { month: "2026-09" });
      expect(item.categoryId).toBe(category.id);
      const september = await getMonthlySummary(db, { month: "2026-09" });
      expect(september.categoryBudgets.map((row) => row.categoryId)).toEqual([
        category.id,
      ]);
      const november = await getMonthlySummary(db, { month: "2026-11" });
      expect(november.categoryBudgets.map((row) => row.categoryId)).toEqual([
        recreated.id,
      ]);
    });

    it("lists the colors of deleted categories for the history", async () => {
      const { category } = await seedHistory();
      const active = await createCategory(db, { name: "Lazer", color: "#abc" });
      await deleteCategory(db, category.id);

      const colors = await listCategoryColors(db);

      expect(colors.get(category.id)).toBe("#112233");
      expect(colors.get(active.id)).toBe("#abc");
      expect(colors.size).toBe(2);
    });

    it("keeps the history visible in owner statements and invoices", async () => {
      const { owner, category } = await seedHistory();
      const invoice = await createInvoice(db, {
        name: "Cartão",
        dueDay: 20,
        limitAmount: 1000,
      });
      await createTransaction(db, {
        name: "Compra no cartão",
        type: "EXPENSE",
        amount: 80,
        ownerId: owner.id,
        categoryId: category.id,
        invoiceId: invoice.id,
        dueDate: "2026-09-20",
      });
      await deleteCategory(db, category.id);

      const statement = await getOwnerStatement(db, {
        ownerId: owner.id,
        period: "range",
        from: "2026-09-01",
        to: "2026-09-30",
      });
      expect(
        statement.items.find(
          (row) => row.transactionName === "Compra no cartão"
        )?.categoryName
      ).toBe("Educação");
      const detail = await getInvoiceMonthSummary(db, invoice.id, "2026-09");
      expect(detail.installments[0].categoryName).toBe("Educação");
    });
  });

  it("manages historical category budgets without redundant records", async () => {
    const category = await createCategory(db, { name: "Mercado" });

    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-01")
    ).toBeNull();

    expect(await setCategoryBudget(db, category.id, "2026-01", 1000)).toBe(
      1000
    );
    expect(await getCategoryBudgetForMonth(db, category.id, "2026-02")).toBe(
      1000
    );

    expect(await setCategoryBudget(db, category.id, "2026-02", 1000)).toBe(
      1000
    );
    let history = await listCategoryBudgetHistory(db, category.id);
    expect(history).toHaveLength(1);
    expect(history[0].month).toBe("2026-01");

    expect(await setCategoryBudget(db, category.id, "2026-03", 1200)).toBe(
      1200
    );
    expect(await setCategoryBudget(db, category.id, "2026-03", 1500)).toBe(
      1500
    );
    history = await listCategoryBudgetHistory(db, category.id);
    expect(history.map((item) => [item.month, item.amount])).toEqual([
      ["2026-03", 1500],
      ["2026-01", 1000],
    ]);

    expect(await setCategoryBudget(db, category.id, "2026-03", 1000)).toBe(
      1000
    );
    history = await listCategoryBudgetHistory(db, category.id);
    expect(history.map((item) => [item.month, item.amount])).toEqual([
      ["2026-01", 1000],
    ]);
  });

  it("removes category budget from a month, preserves prior months, and soft-deletes future records", async () => {
    const category = await createCategory(db, { name: "Assinaturas" });
    const otherCategory = await createCategory(db, {
      name: "Transporte",
      budget: 500,
      month: "2026-05",
    });

    await removeCategoryBudget(db, category.id, "2026-01");
    expect(await listCategoryBudgetHistory(db, category.id)).toHaveLength(0);

    await setCategoryBudget(db, category.id, "2026-03", 300);
    await setCategoryBudget(db, category.id, "2026-05", 500);
    await removeCategoryBudget(db, category.id, "2026-03");
    expect(await listCategoryBudgetHistory(db, category.id)).toHaveLength(0);
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-05")
    ).toBeNull();

    await setCategoryBudget(db, category.id, "2026-01", 200);
    await setCategoryBudget(db, category.id, "2026-03", 300);
    await setCategoryBudget(db, category.id, "2026-05", 400);
    await removeCategoryBudget(db, category.id, "2026-03");

    expect(await getCategoryBudgetForMonth(db, category.id, "2026-02")).toBe(
      200
    );
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-03")
    ).toBeNull();
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-05")
    ).toBeNull();

    let history = await listCategoryBudgetHistory(db, category.id);
    expect(history.map((item) => [item.month, item.amount])).toEqual([
      ["2026-03", 0],
      ["2026-01", 200],
    ]);

    await setCategoryBudget(db, category.id, "2026-05", 450);
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-04")
    ).toBeNull();
    expect(await getCategoryBudgetForMonth(db, category.id, "2026-05")).toBe(
      450
    );

    await removeCategoryBudget(db, category.id, "2026-02");
    expect(await getCategoryBudgetForMonth(db, category.id, "2026-01")).toBe(
      200
    );
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-02")
    ).toBeNull();
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-05")
    ).toBeNull();
    history = await listCategoryBudgetHistory(db, category.id);
    expect(history.map((item) => [item.month, item.amount])).toEqual([
      ["2026-02", 0],
      ["2026-01", 200],
    ]);

    await setCategoryBudget(db, category.id, "2026-05", 600);
    await updateCategory(db, category.id, {
      budget: null,
      month: "2026-02",
    });
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-05")
    ).toBeNull();

    await removeCategoryBudget(db, category.id, "2026-01");
    expect(
      await getCategoryBudgetForMonth(db, category.id, "2026-01")
    ).toBeNull();
    expect(await listCategoryBudgetHistory(db, category.id)).toHaveLength(0);
    expect(
      await getCategoryBudgetForMonth(db, otherCategory.id, "2026-05")
    ).toBe(500);
  });
});
