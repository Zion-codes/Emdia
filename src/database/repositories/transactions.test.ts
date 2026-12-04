import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { DatabaseError } from "../errors";
import { advanceRecurringInstallment } from "../recurrence";
import { generateUuid, nowIsoUtc } from "../utils";
import { createCategory, deleteCategory } from "./categories";
import {
  registerInstallmentPayment,
  revertInstallmentPayment,
  settleInstallment,
  type InstallmentStatus,
} from "./installments";
import { getInvoiceById, getInvoiceMonthSummary } from "./invoices";
import {
  createOwner,
  deleteOwner,
  getOwnerStatement,
  getSelfOwner,
} from "./owners";
import { getRecurringExpensesOverview } from "./recurringExpenses";
import { undoDeletion, type UndoReceipt } from "./undo";
import { getMonthlySummary, listSummaryMonths } from "./summary";
import {
  type AmountMode,
  createSplitTransaction,
  createTransaction,
  deleteTransaction,
  deleteTransactionGroup,
  deleteTransactionWithUndo,
  findDuplicateTransactions,
  getTransactionDeletionSummary,
  getTransactionById,
  getTransactionGroup,
  listTransactions,
  type RemainderDistribution,
  type TransactionSortBy,
  type TransactionSortOrder,
  updateTransaction,
} from "./transactions";

async function insertInvoice(
  db: SQLite.SQLiteDatabase,
  name: string,
  closingDay: number | null = null,
  dueDay = 10
): Promise<string> {
  const id = generateUuid();
  const timestamp = nowIsoUtc();
  await db.runAsync(
    `INSERT INTO invoices (
       id, name, limit_amount, color, due_day, closing_day, created_at, updated_at, deleted_at
     ) VALUES (?, ?, 500000, '#2563EB', ?, ?, ?, ?, NULL)`,
    id,
    name,
    dueDay,
    closingDay,
    timestamp,
    timestamp
  );
  return id;
}

describe("transactions repository", () => {
  let db: SQLite.SQLiteDatabase;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("creates single, installment (total and per_installment), and recurring transactions", async () => {
    const selfOwner = await getSelfOwner(db);
    const category = await createCategory(db, { name: "Moradia" });
    const invoiceId = await insertInvoice(db, "Cartão Nubank");

    const single = await createTransaction(db, {
      name: "  Salário  ",
      type: "INCOME",
      amount: 5000,
      dueDate: "2026-01-05",
      ownerId: selfOwner!.id,
      recurrence: true,
      active: false,
      notes: "  Folha mensal  ",
    });

    expect(single.name).toBe("Salário");
    expect(single.type).toBe("INCOME");
    expect(single.amount).toBe(5000);
    expect(single.recurrence).toBe(true);
    expect(single.active).toBe(false);
    expect(single.notes).toBe("Folha mensal");
    expect(single.installments).toHaveLength(1);
    expect(single.installments[0].dueDate).toBe("2026-01-05");

    const parcelledTotal = await createTransaction(db, {
      name: "Celular",
      type: "EXPENSE",
      amount: 100.02,
      dueDate: "2026-01-31",
      ownerId: selfOwner!.id,
      categoryId: category.id,
      invoiceId,
      installmentsCount: 4,
      amountMode: "total",
      remainderDistribution: "last",
      notes: "   ",
    });

    expect(parcelledTotal.amount).toBe(100.02);
    expect(parcelledTotal.categoryId).toBe(category.id);
    expect(parcelledTotal.invoiceId).toBe(invoiceId);
    expect(parcelledTotal.notes).toBeNull();
    expect(parcelledTotal.installments.map((i) => i.amount)).toEqual([
      25, 25, 25.01, 25.01,
    ]);
    expect(parcelledTotal.installments.map((i) => i.dueDate)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);

    const perInstallment = await createTransaction(db, {
      name: "Curso",
      type: "EXPENSE",
      amount: 150,
      dueDate: "2026-03-10",
      ownerId: selfOwner!.id,
      installmentsCount: 3,
      amountMode: "per_installment",
    });

    expect(perInstallment.amount).toBe(450);
    expect(perInstallment.installments.map((i) => i.amount)).toEqual([
      150, 150, 150,
    ]);
  });

  it("validates inputs, foreign keys, recurrence/installment conflict, and duplicates", async () => {
    const selfOwner = await getSelfOwner(db);

    await expect(
      createTransaction(db, {
        name: "   ",
        type: "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: selfOwner!.id,
      })
    ).rejects.toThrow("O nome do lançamento é obrigatório.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 100,
        dueDate: "2026-03-01",
        ownerId: selfOwner!.id,
        installmentsCount: 361,
      })
    ).rejects.toThrow("A quantidade de parcelas não pode exceder 360.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 90071992547409,
        dueDate: "2026-03-01",
        ownerId: selfOwner!.id,
        installmentsCount: 2,
        amountMode: "per_installment",
      })
    ).rejects.toThrow("O valor total das parcelas excede o limite seguro.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 100,
        dueDate: "2026-03-01",
        ownerId: selfOwner!.id,
        amountMode: "invalid" as AmountMode,
      })
    ).rejects.toThrow("Modo de valor inválido. Use total ou per_installment.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 100,
        dueDate: "2026-03-01",
        ownerId: selfOwner!.id,
        remainderDistribution: "middle" as RemainderDistribution,
      })
    ).rejects.toThrow("Distribuição de centavos inválida. Use last ou first.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "INVALID" as "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: selfOwner!.id,
      })
    ).rejects.toThrow("O tipo do lançamento deve ser INCOME ou EXPENSE.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: "   ",
      })
    ).rejects.toThrow("O responsável é obrigatório.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: selfOwner!.id,
        installmentsCount: 0,
      })
    ).rejects.toThrow(
      "A quantidade de parcelas deve ser um inteiro maior ou igual a 1."
    );

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: selfOwner!.id,
        installmentsCount: 2,
        recurrence: true,
      })
    ).rejects.toThrow("Lançamentos recorrentes não podem ser parcelados.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 0.02,
        dueDate: "2026-01-10",
        ownerId: selfOwner!.id,
        installmentsCount: 3,
      })
    ).rejects.toThrow(
      "O valor total deve ser de pelo menos 1 centavo por parcela."
    );

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: "missing-owner",
      })
    ).rejects.toThrow("Responsável não encontrado.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: selfOwner!.id,
        categoryId: "missing-category",
      })
    ).rejects.toThrow("Categoria não encontrada.");

    await expect(
      createTransaction(db, {
        name: "Teste",
        type: "EXPENSE",
        amount: 10,
        dueDate: "2026-01-10",
        ownerId: selfOwner!.id,
        invoiceId: "missing-invoice",
      })
    ).rejects.toThrow("Fatura não encontrada.");

    await createTransaction(db, {
      name: "Café da Manhã",
      type: "EXPENSE",
      amount: 35,
      dueDate: "2026-05-10",
      ownerId: selfOwner!.id,
    });

    const foundDuplicates = await findDuplicateTransactions(db, {
      name: "  café da manhã ",
      type: "EXPENSE",
      amount: 35,
      dueDate: "2026-05-10",
      ownerId: selfOwner!.id,
    });
    expect(foundDuplicates).toHaveLength(1);

    await expect(
      createTransaction(db, {
        name: "café da manhã",
        type: "EXPENSE",
        amount: 35,
        dueDate: "2026-05-10",
        ownerId: selfOwner!.id,
      })
    ).rejects.toThrow(
      "Já existe um lançamento semelhante para este responsável, valor e vencimento."
    );

    const allowedDuplicate = await createTransaction(db, {
      name: "café da manhã",
      type: "EXPENSE",
      amount: 35,
      dueDate: "2026-05-10",
      ownerId: selfOwner!.id,
      allowDuplicate: true,
    });
    expect(allowedDuplicate.id).toBeDefined();
  });

  it("creates split transactions atomically and rolls back on failure", async () => {
    const selfOwner = await getSelfOwner(db);
    const friendA = await createOwner(db, { name: "Ana" });
    const friendB = await createOwner(db, { name: "Bruno" });

    await expect(
      createSplitTransaction(db, {
        name: "Jantar",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-06-10",
        parts: [
          { ownerId: selfOwner!.id, amount: 50000000000000 },
          { ownerId: friendA.id, amount: 50000000000000 },
        ],
      })
    ).rejects.toThrow("A soma das partes excede o limite seguro.");

    await expect(
      createSplitTransaction(db, {
        name: "Jantar",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-06-10",
        parts: [{ ownerId: selfOwner!.id, amount: 100 }],
      })
    ).rejects.toThrow("A divisão de contas exige entre 2 e 10 responsáveis.");

    await expect(
      createSplitTransaction(db, {
        name: "Jantar",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-06-10",
        parts: Array.from({ length: 11 }, () => ({
          ownerId: selfOwner!.id,
          amount: 10,
        })),
      })
    ).rejects.toThrow("A divisão de contas exige entre 2 e 10 responsáveis.");

    await expect(
      createSplitTransaction(db, {
        name: "Jantar",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-06-10",
        parts: [
          { ownerId: selfOwner!.id, amount: 50 },
          { ownerId: selfOwner!.id, amount: 50 },
        ],
      })
    ).rejects.toThrow("Os responsáveis da divisão devem ser distintos.");

    await expect(
      createSplitTransaction(db, {
        name: "Jantar",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-06-10",
        parts: [
          { ownerId: selfOwner!.id, amount: 60 },
          { ownerId: friendA.id, amount: 39.99 },
        ],
      })
    ).rejects.toThrow(
      "A soma das partes deve ser exatamente igual ao valor total."
    );

    await expect(
      createSplitTransaction(db, {
        name: "Jantar",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-06-10",
        parts: [
          { ownerId: selfOwner!.id, amount: 50 },
          { ownerId: "missing-owner", amount: 50 },
        ],
      })
    ).rejects.toThrow("Responsável não encontrado.");

    const afterRollback = await listTransactions(db);
    expect(afterRollback).toHaveLength(0);

    const created = await createSplitTransaction(db, {
      name: "Compra Compartilhada",
      type: "EXPENSE",
      totalAmount: 300,
      dueDate: "2026-08-15",
      parts: [
        {
          ownerId: selfOwner!.id,
          amount: 100,
          installmentsCount: 2,
          amountMode: "total",
        },
        {
          ownerId: friendA.id,
          amount: 50,
          installmentsCount: 2,
          amountMode: "per_installment",
        },
        {
          ownerId: friendB.id,
          amount: 100,
          installmentsCount: 3,
          remainderDistribution: "first",
        },
      ],
    });

    expect(created).toHaveLength(3);
    const groupId = created[0].groupId as string;
    expect(created.every((tx) => tx.groupId === groupId)).toBe(true);
    expect(created[2].installments.map((i) => i.amount)).toEqual([
      33.34, 33.33, 33.33,
    ]);

    const group = await getTransactionGroup(db, groupId);
    expect(group).toHaveLength(3);
    expect(await getTransactionGroup(db, "missing-group")).toEqual([]);

    await expect(getTransactionGroup(db, "   ")).rejects.toThrow(
      "O identificador do grupo é obrigatório."
    );
  });

  it("gets, updates, and soft deletes single transactions and groups", async () => {
    const selfOwner = await getSelfOwner(db);
    const otherOwner = await createOwner(db, { name: "Carlos" });
    const category = await createCategory(db, { name: "Transporte" });
    const invoiceId = await insertInvoice(db, "Cartão Inter");

    expect(await getTransactionById(db, "missing")).toBeNull();

    const created = await createTransaction(db, {
      name: "Uber",
      type: "EXPENSE",
      amount: 45,
      dueDate: "2026-04-10",
      ownerId: selfOwner!.id,
    });

    const fetched = await getTransactionById(db, created.id);
    expect(fetched?.id).toBe(created.id);

    const updated = await updateTransaction(db, created.id, {
      name: "Uber Trabalho",
      type: "EXPENSE",
      categoryId: category.id,
      ownerId: otherOwner.id,
      invoiceId,
      recurrence: true,
      active: false,
      notes: "Reembolsável",
    });

    expect(updated.name).toBe("Uber Trabalho");
    expect(updated.categoryId).toBe(category.id);
    expect(updated.ownerId).toBe(otherOwner.id);
    expect(updated.invoiceId).toBe(invoiceId);
    expect(updated.recurrence).toBe(true);
    expect(updated.active).toBe(false);
    expect(updated.notes).toBe("Reembolsável");

    const updatedNoChanges = await updateTransaction(db, created.id, {});
    expect(updatedNoChanges.name).toBe("Uber Trabalho");

    const updatedToggled = await updateTransaction(db, created.id, {
      recurrence: false,
      active: true,
    });
    expect(updatedToggled.recurrence).toBe(false);
    expect(updatedToggled.active).toBe(true);

    await expect(getTransactionById(db, "   ")).rejects.toThrow(
      "O identificador do lançamento é obrigatório."
    );

    await expect(updateTransaction(db, "   ", { name: "X" })).rejects.toThrow(
      "O identificador do lançamento é obrigatório."
    );

    await expect(deleteTransaction(db, "   ")).rejects.toThrow(
      "O identificador do lançamento é obrigatório."
    );

    await expect(
      updateTransaction(db, "missing", { name: "X" })
    ).rejects.toThrow("Lançamento não encontrado.");

    const parcelled = await createTransaction(db, {
      name: "Sofá",
      type: "EXPENSE",
      amount: 600,
      dueDate: "2026-04-10",
      ownerId: selfOwner!.id,
      installmentsCount: 2,
    });

    await expect(
      updateTransaction(db, parcelled.id, { recurrence: true })
    ).rejects.toThrow("Lançamentos recorrentes não podem ser parcelados.");

    await deleteTransaction(db, created.id);
    expect(await getTransactionById(db, created.id)).toBeNull();

    await expect(deleteTransaction(db, created.id)).rejects.toThrow(
      "Lançamento não encontrado."
    );

    const split = await createSplitTransaction(db, {
      name: "Aluguel",
      type: "EXPENSE",
      totalAmount: 1000,
      dueDate: "2026-09-10",
      parts: [
        { ownerId: selfOwner!.id, amount: 500 },
        { ownerId: otherOwner.id, amount: 500 },
      ],
    });
    const groupId = split[0].groupId as string;

    await deleteTransactionGroup(db, groupId);
    expect(await getTransactionGroup(db, groupId)).toEqual([]);

    await expect(deleteTransactionGroup(db, groupId)).rejects.toThrow(
      "Grupo de lançamentos não encontrado."
    );

    await expect(deleteTransactionGroup(db, "  ")).rejects.toThrow(
      DatabaseError
    );
  });

  it("redistributes an edited purchase around paid installments and preserves the paid rows", async () => {
    const owner = await getSelfOwner(db);
    const purchase = await createTransaction(db, {
      name: "Compra",
      type: "EXPENSE",
      amount: 120,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      installmentsCount: 12,
    });
    for (const installment of purchase.installments.slice(0, 3)) {
      await settleInstallment(db, installment.id, { confirmed: true });
    }
    const paidBefore = purchase.installments.slice(0, 3).map((item) => ({
      id: item.id,
      amount: item.amount,
      dueDate: item.dueDate,
    }));

    const edited = await updateTransaction(db, purchase.id, {
      amount: 100,
      installmentsCount: 10,
      dueDate: "2026-04-15",
    });
    expect(edited.installments).toHaveLength(10);
    expect(
      edited.installments
        .slice(0, 3)
        .map(({ id, amount, dueDate }) => ({ id, amount, dueDate }))
    ).toEqual(paidBefore);
    expect(
      edited.installments.reduce(
        (sum, item) => sum + Math.round(item.amount * 100),
        0
      )
    ).toBe(10000);
    expect(edited.installments.map((item) => item.dueDate)).toEqual([
      "2026-01-10",
      "2026-02-10",
      "2026-03-10",
      "2026-04-15",
      "2026-05-15",
      "2026-06-15",
      "2026-07-15",
      "2026-08-15",
      "2026-09-15",
      "2026-10-15",
    ]);
  });

  it("supports adding installments and rejects a total below paid installments", async () => {
    const owner = await getSelfOwner(db);
    const purchase = await createTransaction(db, {
      name: "Notebook",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    await settleInstallment(db, purchase.installments[0].id, {
      confirmed: true,
    });
    const expanded = await updateTransaction(db, purchase.id, {
      amount: 150,
      installmentsCount: 4,
    });
    expect(expanded.installments).toHaveLength(4);
    expect(
      expanded.installments.reduce(
        (sum, item) => sum + Math.round(item.amount * 100),
        0
      )
    ).toBe(15000);
    await expect(
      updateTransaction(db, purchase.id, { amount: 40 })
    ).rejects.toThrow(
      "O novo valor não pode ser menor que a soma das parcelas pagas."
    );
  });

  it("applies recurring edits to this occurrence, future occurrences, or all open occurrences", async () => {
    const owner = await getSelfOwner(db);
    const recurring = await createTransaction(db, {
      name: "Aluguel",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      recurrence: true,
    });
    await db.runAsync(
      `INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
       VALUES ('future-2', ?, 2, 10000, 0, '2026-02-10', NULL, 'PENDING', 't', 't', NULL),
              ('future-3', ?, 3, 10000, 0, '2026-03-10', NULL, 'PENDING', 't', 't', NULL)`,
      recurring.id,
      recurring.id
    );
    await updateTransaction(db, recurring.id, {
      amount: 120,
      dueDate: "2026-02-12",
      recurrenceScope: "this",
      occurrenceNumber: 2,
    });
    let current = await getTransactionById(db, recurring.id);
    expect(current!.installments.map((item) => item.dueDate)).toEqual([
      "2026-01-10",
      "2026-02-12",
      "2026-03-10",
    ]);
    await updateTransaction(db, recurring.id, {
      amount: 130,
      dueDate: "2026-02-14",
      recurrenceScope: "this_and_future",
      occurrenceNumber: 2,
    });
    current = await getTransactionById(db, recurring.id);
    expect(current!.installments.map((item) => item.dueDate)).toEqual([
      "2026-01-10",
      "2026-02-14",
      "2026-03-14",
    ]);
    await settleInstallment(db, current!.installments[0].id, {
      confirmed: true,
    });
    await updateTransaction(db, recurring.id, {
      amount: 140,
      recurrenceScope: "all",
      occurrenceNumber: 2,
    });
    current = await getTransactionById(db, recurring.id);
    expect(current!.installments.map((item) => item.amount)).toEqual([
      100, 140, 140,
    ]);
  });

  it("rejects protected changes for split, paid, partially paid, and invalid recurrence edits", async () => {
    const owner = await getSelfOwner(db);
    const split = await createSplitTransaction(db, {
      name: "Dividida",
      type: "EXPENSE",
      totalAmount: 20,
      dueDate: "2026-01-10",
      parts: [
        { ownerId: owner!.id, amount: 10 },
        { ownerId: (await createOwner(db, { name: "Bia" })).id, amount: 10 },
      ],
    });
    await expect(
      updateTransaction(db, split[0].id, { amount: 30 })
    ).rejects.toThrow("Valor, data e parcelas não podem ser alterados");
    const renamedSplit = await updateTransaction(db, split[0].id, {
      name: "Dividida renomeada",
      amount: 10,
      dueDate: "2026-01-10",
    });
    expect(renamedSplit.name).toBe("Dividida renomeada");

    const simple = await createTransaction(db, {
      name: "Quitada",
      type: "EXPENSE",
      amount: 10,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      invoiceId: await insertInvoice(db, "Cartão quitado"),
    });
    await settleInstallment(db, simple.installments[0].id, { confirmed: true });
    await expect(
      updateTransaction(db, simple.id, { amount: 11 })
    ).rejects.toThrow("Estorne o pagamento para alterar valor ou data.");
    const renamedPaid = await updateTransaction(db, simple.id, {
      name: "Quitada renomeada",
      amount: 10,
      dueDate: "2026-01-10",
    });
    expect(renamedPaid.name).toBe("Quitada renomeada");
    await expect(
      updateTransaction(db, simple.id, { invoiceId: null })
    ).rejects.toThrow("A fatura de parcelas pagas não pode ser alterada.");

    const partial = await createTransaction(db, {
      name: "Parcial",
      type: "EXPENSE",
      amount: 20,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    await db.runAsync(
      "UPDATE installments SET paid_amount = 100 WHERE id = ?",
      partial.installments[0].id
    );
    await expect(
      updateTransaction(db, partial.id, { amount: 21 })
    ).rejects.toThrow("Estorne os pagamentos parciais");
    await expect(
      updateTransaction(db, partial.id, { dueDate: "2026-03-10" })
    ).rejects.toThrow("Estorne os pagamentos parciais");
    await expect(
      updateTransaction(db, partial.id, { installmentsCount: 3 })
    ).rejects.toThrow("Estorne os pagamentos parciais");

    const recurring = await createTransaction(db, {
      name: "Mensal",
      type: "EXPENSE",
      amount: 10,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      recurrence: true,
    });
    await expect(
      updateTransaction(db, recurring.id, { amount: 12 })
    ).rejects.toThrow("Escolha o escopo da alteração recorrente.");
    await expect(
      updateTransaction(db, recurring.id, {
        amount: 12,
        recurrenceScope: "this",
        occurrenceNumber: 8,
      })
    ).rejects.toThrow("Ocorrência não encontrada.");
    await expect(
      updateTransaction(db, recurring.id, { installmentsCount: 2 })
    ).rejects.toThrow(
      "A quantidade de parcelas não pode ser alterada em lançamentos recorrentes."
    );
    await updateTransaction(db, recurring.id, { recurrenceScope: "all" });
    const savedRecurring = await getTransactionById(db, recurring.id);
    await settleInstallment(db, savedRecurring!.installments[0].id, {
      confirmed: true,
    });
    await expect(
      updateTransaction(db, recurring.id, {
        amount: 15,
        recurrenceScope: "this",
      })
    ).rejects.toThrow("Não há ocorrências em aberto neste escopo.");
    await expect(
      updateTransaction(db, recurring.id, {
        name: "Mensal renomeada",
        recurrenceScope: "this",
      })
    ).rejects.toThrow("Não há ocorrências em aberto neste escopo.");
    await expect(
      updateTransaction(db, recurring.id, {
        name: "Mensal renomeada",
      })
    ).rejects.toThrow("Escolha o escopo da alteração recorrente.");
    const notesUpdated = await updateTransaction(db, recurring.id, {
      notes: "Obs",
    });
    expect(notesUpdated.notes).toBe("Obs");
    expect(notesUpdated.name).toBe("Mensal");
    expect(notesUpdated.installments[0].amount).toBe(10);
  });

  it("excludes partially paid occurrences from recurring scopes", async () => {
    const owner = await getSelfOwner(db);
    const recurring = await createTransaction(db, {
      name: "Aluguel",
      type: "EXPENSE",
      amount: 10,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      recurrence: true,
    });
    await db.runAsync(
      "UPDATE installments SET paid_amount = 3 WHERE id = ?",
      recurring.installments[0].id
    );
    await expect(
      updateTransaction(db, recurring.id, {
        amount: 20,
        recurrenceScope: "all",
      })
    ).rejects.toThrow("Não há ocorrências em aberto neste escopo.");
    await expect(
      updateTransaction(db, recurring.id, {
        name: "Aluguel renomeado",
      })
    ).rejects.toThrow("Escolha o escopo da alteração recorrente.");
    await expect(
      updateTransaction(db, recurring.id, {
        name: "Aluguel renomeado",
        recurrenceScope: "all",
      })
    ).rejects.toThrow("Não há ocorrências em aberto neste escopo.");
  });

  it("applies date-only and amount-only recurring edits to open occurrences", async () => {
    const owner = await getSelfOwner(db);
    const recurring = await createTransaction(db, {
      name: "Streaming",
      type: "EXPENSE",
      amount: 10,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      recurrence: true,
    });
    for (const [number, due] of [
      [2, "2026-02-10"],
      [3, "2026-03-10"],
    ] as const) {
      await db.runAsync(
        `INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, 1000, 0, ?, NULL, 'PENDING', 'x', 'x', NULL)`,
        `extra-${number}`,
        recurring.id,
        number,
        due
      );
    }
    const moved = await updateTransaction(db, recurring.id, {
      dueDate: "2026-02-15",
      recurrenceScope: "this_and_future",
      occurrenceNumber: 2,
    });
    expect(moved.installments.map((item) => item.dueDate)).toEqual([
      "2026-01-10",
      "2026-02-15",
      "2026-03-15",
    ]);
    const repriced = await updateTransaction(db, recurring.id, {
      amount: 20,
      recurrenceScope: "all",
    });
    expect(repriced.installments.map((item) => item.amount)).toEqual([
      20, 20, 20,
    ]);
    expect(repriced.installments.map((item) => item.dueDate)).toEqual([
      "2026-01-10",
      "2026-02-15",
      "2026-03-15",
    ]);
  });

  it("enforces installment minimums and handles edits with no remaining balance", async () => {
    const owner = await getSelfOwner(db);
    const purchase = await createTransaction(db, {
      name: "À vista parcelada",
      type: "EXPENSE",
      amount: 30,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      installmentsCount: 3,
    });
    await settleInstallment(db, purchase.installments[0].id, {
      confirmed: true,
    });
    await expect(
      updateTransaction(db, purchase.id, { amount: 40, installmentsCount: 1 })
    ).rejects.toThrow("O número de parcelas precisa ser maior");
    const updated = await updateTransaction(db, purchase.id, {
      amount: 10,
      installmentsCount: 1,
    });
    expect(updated.installments).toHaveLength(1);
    expect(updated.installmentsCount).toBe(1);
    expect(updated.installments[0].status).toBe("PAID");
  });

  it("calculates the first open date when a purchase has no paid installments", async () => {
    const owner = await getSelfOwner(db);
    const purchase = await createTransaction(db, {
      name: "Sem pagamentos",
      type: "EXPENSE",
      amount: 90,
      dueDate: "2026-01-31",
      ownerId: owner!.id,
      installmentsCount: 3,
    });
    const updated = await updateTransaction(db, purchase.id, {
      amount: 120,
      installmentsCount: 4,
    });
    expect(updated.installments.map((item) => item.dueDate)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
  });

  it("adds open installments when every existing installment is paid", async () => {
    const owner = await getSelfOwner(db);
    const purchase = await createTransaction(db, {
      name: "Quitada toda",
      type: "EXPENSE",
      amount: 20,
      dueDate: "2026-01-10",
      ownerId: owner!.id,
      installmentsCount: 2,
    });
    for (const installment of purchase.installments) {
      await settleInstallment(db, installment.id, { confirmed: true });
    }
    const updated = await updateTransaction(db, purchase.id, {
      amount: 30,
      installmentsCount: 3,
    });
    expect(updated.installments).toHaveLength(3);
    expect(
      updated.installments.filter((item) => item.status === "PAID")
    ).toHaveLength(2);
  });

  it("preserves paid installment history when deleting a partially paid transaction", async () => {
    const owner = (await getSelfOwner(db))!;
    const purchase = await createTransaction(db, {
      name: "Compra 10x",
      type: "EXPENSE",
      amount: 1000,
      dueDate: "2026-01-10",
      ownerId: owner.id,
      installmentsCount: 10,
    });

    for (const installment of purchase.installments.slice(0, 6)) {
      await settleInstallment(db, installment.id, {
        confirmed: true,
        paidAt: "2026-01-15",
      });
    }

    const realizedBefore = await Promise.all(
      purchase.installments.slice(0, 6).map((installment) =>
        getMonthlySummary(db, {
          month: installment.dueDate.slice(0, 7),
          referenceDate: new Date(2026, 0, 20),
        })
      )
    );
    expect(
      realizedBefore.map((summary) => summary.totals.paidExpenseTotal)
    ).toEqual([600, 0, 0, 0, 0, 0]);

    await deleteTransaction(db, purchase.id);

    const activeInstallments = await db.getAllAsync<{
      status: string;
      deleted_at: string | null;
    }>(
      "SELECT status, deleted_at FROM installments WHERE transaction_id = ?",
      purchase.id
    );
    expect(
      activeInstallments.filter((row) => row.deleted_at === null)
    ).toHaveLength(6);
    expect(
      activeInstallments.filter((row) => row.deleted_at !== null)
    ).toHaveLength(4);
    expect((await getTransactionById(db, purchase.id))?.id).toBe(purchase.id);

    const realizedAfter = await Promise.all(
      purchase.installments.slice(0, 6).map((installment) =>
        getMonthlySummary(db, {
          month: installment.dueDate.slice(0, 7),
          referenceDate: new Date(2026, 0, 20),
        })
      )
    );
    expect(
      realizedAfter.map((summary) => summary.totals.paidExpenseTotal)
    ).toEqual(realizedBefore.map((summary) => summary.totals.paidExpenseTotal));
  });

  it("blocks deleting a transaction whose installments are all paid without changing data", async () => {
    const owner = (await getSelfOwner(db))!;
    const purchase = await createTransaction(db, {
      name: "Quitada",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-10",
      ownerId: owner.id,
      installmentsCount: 2,
    });
    for (const installment of purchase.installments) {
      await settleInstallment(db, installment.id, { confirmed: true });
    }

    await expect(deleteTransaction(db, purchase.id)).rejects.toThrow(
      "Todas as parcelas já foram pagas. Estorne os pagamentos para excluir o lançamento."
    );
    expect((await getTransactionById(db, purchase.id))?.id).toBe(purchase.id);
    expect(
      await db.getFirstAsync<{ count: number }>(
        "SELECT COUNT(*) AS count FROM installments WHERE transaction_id = ? AND deleted_at IS NULL",
        purchase.id
      )
    ).toEqual({ count: 2 });
  });

  it("returns zero deletion counts when a transaction has no active installments", async () => {
    const owner = (await getSelfOwner(db))!;
    const purchase = await createTransaction(db, {
      name: "Sem parcelas ativas",
      type: "EXPENSE",
      amount: 10,
      dueDate: "2026-01-10",
      ownerId: owner.id,
    });
    await db.runAsync(
      "UPDATE installments SET deleted_at = ? WHERE transaction_id = ?",
      nowIsoUtc(),
      purchase.id
    );

    await expect(
      getTransactionDeletionSummary(db, purchase.id)
    ).resolves.toEqual({
      paidInstallments: 0,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 0,
      totalInstallments: 0,
    });
  });

  it("uses zero deletion counts when the database has no aggregate row", async () => {
    const database = {
      getFirstAsync: jest.fn().mockResolvedValue(null),
    } as unknown as SQLite.SQLiteDatabase;

    await expect(
      getTransactionDeletionSummary(database, "transaction-id")
    ).resolves.toEqual({
      paidInstallments: 0,
      partiallyPaidInstallments: 0,
      unpaidInstallments: 0,
      totalInstallments: 0,
    });
  });

  it("preserves a partially paid installment because it contributes to realized totals", async () => {
    const owner = (await getSelfOwner(db))!;
    const purchase = await createTransaction(db, {
      name: "Parcela paga em parte",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-01-10",
      ownerId: owner.id,
      installmentsCount: 2,
    });
    await registerInstallmentPayment(db, {
      installmentId: purchase.installments[0].id,
      amount: 25,
    });

    await deleteTransaction(db, purchase.id);

    expect((await getTransactionById(db, purchase.id))?.id).toBe(purchase.id);
    expect(
      await db.getFirstAsync<{
        paid_amount: number;
        deleted_at: string | null;
      }>(
        "SELECT paid_amount, deleted_at FROM installments WHERE id = ?",
        purchase.installments[0].id
      )
    ).toMatchObject({ paid_amount: 2500, deleted_at: null });
    expect(
      await db.getFirstAsync<{ deleted_at: string | null }>(
        "SELECT deleted_at FROM installments WHERE id = ?",
        purchase.installments[1].id
      )
    ).toMatchObject({ deleted_at: expect.any(String) });
  });

  it("preserves paid installments per transaction when deleting a group", async () => {
    const owner = (await getSelfOwner(db))!;
    const secondOwner = await createOwner(db, { name: "Pessoa da divisão" });
    const split = await createSplitTransaction(db, {
      name: "Despesa compartilhada",
      type: "EXPENSE",
      totalAmount: 200,
      dueDate: "2026-01-10",
      parts: [
        { ownerId: owner.id, amount: 100 },
        { ownerId: secondOwner.id, amount: 100 },
      ],
    });
    const first = split[0];
    const second = split[1];
    const groupId = first.groupId as string;
    await settleInstallment(db, first.installments[0].id, {
      confirmed: true,
    });

    await deleteTransactionGroup(db, groupId);

    expect((await getTransactionById(db, first.id))?.id).toBe(first.id);
    expect(await getTransactionById(db, second.id)).toBeNull();
    expect(
      await db.getFirstAsync<{ deleted_at: string | null }>(
        "SELECT deleted_at FROM installments WHERE id = ?",
        first.installments[0].id
      )
    ).toEqual({ deleted_at: null });
  });

  it("lists transactions with filters, escaped search, includeOverdue, and sorting", async () => {
    const selfOwner = await getSelfOwner(db);
    const friend = await createOwner(db, { name: "Duda" });
    const catFood = await createCategory(db, { name: "Alimentação" });
    const invoiceId = await insertInvoice(db, "Visa");

    const overdueTx = await createTransaction(db, {
      name: "100% Supermercado_Teste",
      type: "EXPENSE",
      amount: 120,
      dueDate: "2026-02-10",
      ownerId: selfOwner!.id,
      categoryId: catFood.id,
      invoiceId,
    });

    const paidTx = await createTransaction(db, {
      name: "Academia",
      type: "EXPENSE",
      amount: 90,
      dueDate: "2026-03-05",
      ownerId: selfOwner!.id,
    });
    await settleInstallment(db, paidTx.installments[0].id, {
      confirmed: true,
      paidAt: "2026-03-04",
    });

    const incomeTx = await createTransaction(db, {
      name: "Bônus",
      type: "INCOME",
      amount: 800,
      dueDate: "2026-03-20",
      ownerId: friend.id,
    });

    const split = await createSplitTransaction(db, {
      name: "Pizza",
      type: "EXPENSE",
      totalAmount: 100,
      dueDate: "2026-03-15",
      parts: [
        { ownerId: selfOwner!.id, amount: 50 },
        { ownerId: friend.id, amount: 50 },
      ],
    });
    const groupId = split[0].groupId as string;

    const referenceDate = new Date(2026, 2, 18);

    const monthWithOverdue = await listTransactions(db, {
      month: "2026-03",
      includeOverdue: true,
      referenceDate,
      sortBy: "overdue_first",
      sortOrder: "asc",
    });
    expect(monthWithOverdue[0].transactionId).toBe(overdueTx.id);
    expect(monthWithOverdue[0].isOverdue).toBe(true);

    const monthOnly = await listTransactions(db, {
      month: "2026-03",
      includeOverdue: false,
      referenceDate,
    });
    expect(monthOnly.some((item) => item.transactionId === overdueTx.id)).toBe(
      false
    );

    const escapedSearch = await listTransactions(db, {
      search: "100% Supermercado_Teste",
    });
    expect(escapedSearch).toHaveLength(1);
    expect(escapedSearch[0].transactionId).toBe(overdueTx.id);

    const blankSearch = await listTransactions(db, {
      search: "   ",
      sortBy: "name",
      sortOrder: "desc",
    });
    expect(blankSearch.length).toBeGreaterThanOrEqual(4);

    const filteredByAll = await listTransactions(db, {
      categoryId: catFood.id,
      ownerId: selfOwner!.id,
      invoiceId,
      type: "EXPENSE",
      status: "PENDING",
      sortBy: "due_date",
      sortOrder: "desc",
    });
    expect(filteredByAll).toHaveLength(1);
    expect(filteredByAll[0].categoryName).toBe("Alimentação");
    expect(filteredByAll[0].invoiceName).toBe("Visa");

    const filteredByGroup = await listTransactions(db, {
      groupId,
      sortBy: "overdue_first",
      sortOrder: "desc",
    });
    expect(filteredByGroup).toHaveLength(2);

    const filteredIncome = await listTransactions(db, {
      type: "INCOME",
      ownerId: friend.id,
    });
    expect(filteredIncome).toHaveLength(1);
    expect(filteredIncome[0].transactionId).toBe(incomeTx.id);

    await expect(
      listTransactions(db, { status: "CANCELLED" as InstallmentStatus })
    ).rejects.toThrow("Status da parcela inválido. Use PENDING ou PAID.");

    await expect(
      listTransactions(db, { sortBy: "amount" as TransactionSortBy })
    ).rejects.toThrow("Campo de ordenação inválido.");

    await expect(
      listTransactions(db, { sortOrder: "random" as TransactionSortOrder })
    ).rejects.toThrow("Direção de ordenação inválida. Use asc ou desc.");
  });

  it("projects active recurring transactions into future months and respects filters and sorting", async () => {
    const selfOwner = await getSelfOwner(db);
    const catFood = await createCategory(db, { name: "Alimentação" });
    const invoiceId = await insertInvoice(db, "Nubank");

    const recurring = await createTransaction(db, {
      name: "Academia",
      type: "EXPENSE",
      amount: 150,
      dueDate: "2026-01-31",
      ownerId: selfOwner!.id,
      categoryId: catFood.id,
      invoiceId,
      recurrence: true,
    });

    await createTransaction(db, {
      name: "Streaming Encerrado",
      type: "EXPENSE",
      amount: 50,
      dueDate: "2026-01-15",
      ownerId: selfOwner!.id,
      recurrence: true,
      active: false,
    });

    const orphanRecurring = await createTransaction(db, {
      name: "Sem Parcela",
      type: "EXPENSE",
      amount: 75,
      dueDate: "2026-01-20",
      ownerId: selfOwner!.id,
      recurrence: true,
    });
    await db.runAsync(
      `DELETE FROM installments WHERE transaction_id = ?`,
      orphanRecurring.id
    );

    const regular = await createTransaction(db, {
      name: "Beta Parcelada",
      type: "EXPENSE",
      amount: 200,
      dueDate: "2026-02-10",
      ownerId: selfOwner!.id,
      installmentsCount: 2,
    });

    const janItems = await listTransactions(db, {
      month: "2026-01",
      referenceDate: new Date(2026, 0, 10),
    });
    expect(janItems).toHaveLength(2);
    expect(janItems.every((item) => item.isProjected === false)).toBe(true);

    const febItems = await listTransactions(db, {
      month: "2026-02",
      referenceDate: new Date(2026, 1, 5),
      sortBy: "due_date",
      sortOrder: "asc",
    });
    expect(febItems.map((item) => item.name)).toEqual([
      "Beta Parcelada",
      "Academia",
    ]);
    const projectedFeb = febItems.find(
      (item) => item.transactionId === recurring.id
    )!;
    expect(projectedFeb.installmentId).toBe(
      `projected:${recurring.id}:2026-02`
    );
    expect(projectedFeb.isProjected).toBe(true);
    expect(projectedFeb.dueDate).toBe("2026-02-28");
    expect(projectedFeb.number).toBe(2);
    expect(projectedFeb.status).toBe("PENDING");
    expect(projectedFeb.paidAmount).toBe(0);
    expect(projectedFeb.remainingAmount).toBe(150);
    expect(projectedFeb.paidAt).toBeNull();
    expect(projectedFeb.isOverdue).toBe(false);

    const marItemsByNameDesc = await listTransactions(db, {
      month: "2026-03",
      referenceDate: new Date(2026, 2, 15),
      sortBy: "name",
      sortOrder: "desc",
    });
    expect(marItemsByNameDesc.map((item) => item.name)).toEqual([
      "Beta Parcelada",
      "Academia",
    ]);
    expect(marItemsByNameDesc[1].dueDate).toBe("2026-03-31");
    expect(marItemsByNameDesc[1].number).toBe(3);

    const marOverdueFirstDesc = await listTransactions(db, {
      month: "2026-03",
      referenceDate: new Date(2026, 2, 15),
      sortBy: "overdue_first",
      sortOrder: "desc",
    });
    expect(marOverdueFirstDesc[0].transactionId).toBe(recurring.id);
    expect(marOverdueFirstDesc[1].transactionId).toBe(regular.id);

    const sameDayA = await createTransaction(db, {
      name: "Mesma Data",
      type: "EXPENSE",
      amount: 10,
      dueDate: "2026-02-28",
      ownerId: selfOwner!.id,
      recurrence: true,
    });
    const sameDayB = await createTransaction(db, {
      name: "Mesma Data",
      type: "EXPENSE",
      amount: 20,
      dueDate: "2026-01-28",
      ownerId: selfOwner!.id,
      recurrence: true,
    });

    const tieByDueDate = await listTransactions(db, {
      month: "2026-03",
      referenceDate: new Date(2026, 2, 29),
      sortBy: "due_date",
      sortOrder: "asc",
    });
    const tieDueNames = tieByDueDate
      .filter(
        (item) =>
          item.transactionId === sameDayA.id ||
          item.transactionId === sameDayB.id
      )
      .map((item) => item.number);
    expect(tieDueNames).toEqual([2, 3]);

    const tieByName = await listTransactions(db, {
      month: "2026-03",
      referenceDate: new Date(2026, 2, 29),
      sortBy: "name",
      sortOrder: "asc",
    });
    const tieNameNumbers = tieByName
      .filter(
        (item) =>
          item.transactionId === sameDayA.id ||
          item.transactionId === sameDayB.id
      )
      .map((item) => item.number);
    expect(tieNameNumbers).toEqual([2, 3]);

    const tieByOverdue = await listTransactions(db, {
      month: "2026-03",
      referenceDate: new Date(2026, 2, 29),
      sortBy: "overdue_first",
      sortOrder: "asc",
    });
    expect(tieByOverdue[0].isOverdue).toBe(true);
    expect(tieByOverdue[tieByOverdue.length - 1].isOverdue).toBe(false);

    const marFiltered = await listTransactions(db, {
      month: "2026-03",
      categoryId: catFood.id,
      ownerId: selfOwner!.id,
      invoiceId,
      type: "EXPENSE",
      search: "acad",
    });
    expect(marFiltered).toHaveLength(1);
    expect(marFiltered[0].isProjected).toBe(true);

    const marPaidOnly = await listTransactions(db, {
      month: "2026-03",
      status: "PAID",
    });
    expect(marPaidOnly).toHaveLength(0);
  });

  describe("duplicata considera o tipo do lançamento (ZIO-48)", () => {
    const base = {
      name: "Reembolso",
      amount: 80,
      dueDate: "2026-06-10",
    };

    it("não trata entrada e saída iguais como duplicatas", async () => {
      const owner = (await getSelfOwner(db))!;
      const expense = await createTransaction(db, {
        ...base,
        type: "EXPENSE",
        ownerId: owner.id,
      });

      const income = await createTransaction(db, {
        ...base,
        type: "INCOME",
        ownerId: owner.id,
      });

      expect(income.id).not.toBe(expense.id);
      expect(
        await findDuplicateTransactions(db, {
          ...base,
          type: "INCOME",
          ownerId: owner.id,
        })
      ).toEqual([expect.objectContaining({ id: income.id })]);
      expect(
        await findDuplicateTransactions(db, {
          ...base,
          type: "EXPENSE",
          ownerId: owner.id,
        })
      ).toEqual([expect.objectContaining({ id: expense.id })]);
    });

    it("continua bloqueando duas saídas ou duas entradas iguais e respeita allowDuplicate", async () => {
      const owner = (await getSelfOwner(db))!;

      for (const type of ["EXPENSE", "INCOME"] as const) {
        await createTransaction(db, { ...base, type, ownerId: owner.id });

        await expect(
          createTransaction(db, { ...base, type, ownerId: owner.id })
        ).rejects.toMatchObject({ code: "CONFLICT" });

        await expect(
          createTransaction(db, {
            ...base,
            type,
            ownerId: owner.id,
            allowDuplicate: true,
          })
        ).resolves.toBeDefined();

        expect(
          await findDuplicateTransactions(db, {
            ...base,
            type,
            ownerId: owner.id,
          })
        ).toHaveLength(2);
      }
    });

    it("valida o tipo informado na busca de duplicatas", async () => {
      const owner = (await getSelfOwner(db))!;

      await expect(
        findDuplicateTransactions(db, {
          ...base,
          type: "OTHER" as never,
          ownerId: owner.id,
        })
      ).rejects.toThrow("O tipo do lançamento deve ser INCOME ou EXPENSE.");
    });

    it("aplica o tipo também na divisão entre responsáveis", async () => {
      const owner = (await getSelfOwner(db))!;
      const friend = await createOwner(db, { name: "Bia" });
      const split = (
        type: "INCOME" | "EXPENSE",
        extra: { allowDuplicate?: boolean } = {}
      ): ReturnType<typeof createSplitTransaction> =>
        createSplitTransaction(db, {
          name: "Rateio",
          type,
          totalAmount: 100,
          dueDate: "2026-06-10",
          parts: [
            { ownerId: owner.id, amount: 50 },
            { ownerId: friend.id, amount: 50 },
          ],
          ...extra,
        });

      await split("EXPENSE");
      await expect(split("INCOME")).resolves.toHaveLength(2);
      await expect(split("EXPENSE")).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await expect(split("INCOME")).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await expect(
        split("EXPENSE", { allowDuplicate: true })
      ).resolves.toHaveLength(2);
    });
  });

  describe("guarda de troca de tipo na edição (ZIO-43)", () => {
    const PAYMENT_BLOCK_MESSAGE =
      "Estorne todos os pagamentos deste lançamento antes de alterar o tipo.";
    const INVOICE_BLOCK_MESSAGE =
      "Não é possível alterar o tipo de um lançamento vinculado a uma fatura. Salve a desvinculação antes de alterar o tipo.";

    it("permite trocar o tipo livremente nas duas direções quando não há pagamentos nem fatura", async () => {
      const owner = (await getSelfOwner(db))!;
      const tx = await createTransaction(db, {
        name: "Ajuste",
        type: "EXPENSE",
        amount: 150,
        dueDate: "2026-05-10",
        ownerId: owner.id,
        installmentsCount: 2,
      });

      const asIncome = await updateTransaction(db, tx.id, { type: "INCOME" });
      expect(asIncome.type).toBe("INCOME");

      const backToExpense = await updateTransaction(db, tx.id, {
        type: "EXPENSE",
      });
      expect(backToExpense.type).toBe("EXPENSE");
    });

    it("bloqueia troca de tipo com pagamento parcial ou integral nas duas direções e libera após estorno completo", async () => {
      const owner = (await getSelfOwner(db))!;
      const expense = await createTransaction(db, {
        name: "Conta de Luz",
        type: "EXPENSE",
        amount: 200,
        dueDate: "2026-06-10",
        ownerId: owner.id,
      });
      await registerInstallmentPayment(db, {
        installmentId: expense.installments[0].id,
        amount: 50,
        paidAt: "2026-06-05",
      });

      await expect(
        updateTransaction(db, expense.id, { type: "INCOME" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });

      await settleInstallment(db, expense.installments[0].id, {
        confirmed: true,
        paidAt: "2026-06-06",
      });
      await expect(
        updateTransaction(db, expense.id, { type: "INCOME" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });

      await revertInstallmentPayment(db, expense.installments[0].id, {
        confirmed: true,
      });
      const updatedExpense = await updateTransaction(db, expense.id, {
        type: "INCOME",
      });
      expect(updatedExpense.type).toBe("INCOME");

      const income = await createTransaction(db, {
        name: "Freelance",
        type: "INCOME",
        amount: 300,
        dueDate: "2026-06-15",
        ownerId: owner.id,
      });
      await settleInstallment(db, income.installments[0].id, {
        confirmed: true,
        paidAt: "2026-06-15",
      });

      await expect(
        updateTransaction(db, income.id, { type: "EXPENSE" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });
    });

    it("bloqueia troca de tipo por pagamento em outra parcela e em ocorrência recorrente passada", async () => {
      const owner = (await getSelfOwner(db))!;
      const purchase = await createTransaction(db, {
        name: "Curso 3x",
        type: "EXPENSE",
        amount: 300,
        dueDate: "2026-04-10",
        ownerId: owner.id,
        installmentsCount: 3,
      });
      await settleInstallment(db, purchase.installments[1].id, {
        confirmed: true,
        paidAt: "2026-05-10",
      });

      await expect(
        updateTransaction(db, purchase.id, { type: "INCOME" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });

      const recurring = await createTransaction(db, {
        name: "Assinatura",
        type: "EXPENSE",
        amount: 80,
        dueDate: "2026-01-10",
        ownerId: owner.id,
        recurrence: true,
      });
      await db.runAsync(
        `INSERT INTO installments (id, transaction_id, number, amount, paid_amount, due_date, paid_at, status, created_at, updated_at, deleted_at)
         VALUES ('rec-occ-2', ?, 2, 8000, 0, '2026-02-10', NULL, 'PENDING', 't', 't', NULL)`,
        recurring.id
      );
      await settleInstallment(db, recurring.installments[0].id, {
        confirmed: true,
        paidAt: "2026-01-10",
      });

      await expect(
        updateTransaction(db, recurring.id, {
          type: "INCOME",
          recurrenceScope: "this",
          occurrenceNumber: 2,
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });
    });

    it("bloqueia troca de tipo com ledger ativo mesmo quando o cache da parcela está incoerente", async () => {
      const owner = (await getSelfOwner(db))!;
      const tx = await createTransaction(db, {
        name: "Cache incoerente",
        type: "EXPENSE",
        amount: 120,
        dueDate: "2026-07-10",
        ownerId: owner.id,
      });
      const ts = nowIsoUtc();
      await db.runAsync(
        `INSERT INTO installment_payments (
           id, installment_id, amount, paid_at, created_at, updated_at, deleted_at
         ) VALUES (?, ?, 4000, '2026-07-05', ?, ?, NULL)`,
        generateUuid(),
        tx.installments[0].id,
        ts,
        ts
      );

      await expect(
        updateTransaction(db, tx.id, { type: "INCOME" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });
    });

    it("bloqueia troca de tipo com fatura atual, proposta, remoção simultânea, fatura arquivada e receita legada", async () => {
      const owner = (await getSelfOwner(db))!;
      const invoiceId = await insertInvoice(db, "Cartão Principal", 25, 5);
      const archivedInvoiceId = await insertInvoice(
        db,
        "Cartão Arquivado",
        null,
        10
      );

      const linkedExpense = await createTransaction(db, {
        name: "Compra no cartão",
        type: "EXPENSE",
        amount: 250,
        dueDate: "2026-08-10",
        ownerId: owner.id,
        invoiceId,
      });

      await expect(
        updateTransaction(db, linkedExpense.id, { type: "INCOME" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: INVOICE_BLOCK_MESSAGE,
      });

      await expect(
        updateTransaction(db, linkedExpense.id, {
          type: "INCOME",
          invoiceId: null,
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: INVOICE_BLOCK_MESSAGE,
      });

      const unlinked = await updateTransaction(db, linkedExpense.id, {
        invoiceId: null,
      });
      expect(unlinked.invoiceId).toBeNull();
      const afterUnlink = await updateTransaction(db, linkedExpense.id, {
        type: "INCOME",
      });
      expect(afterUnlink.type).toBe("INCOME");

      const plainTx = await createTransaction(db, {
        name: "Sem cartão",
        type: "EXPENSE",
        amount: 90,
        dueDate: "2026-08-15",
        ownerId: owner.id,
      });
      await expect(
        updateTransaction(db, plainTx.id, {
          type: "INCOME",
          invoiceId,
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: INVOICE_BLOCK_MESSAGE,
      });

      const legacyIncomeOnCard = await createTransaction(db, {
        name: "Estorno legado",
        type: "INCOME",
        amount: 50,
        dueDate: "2026-08-20",
        ownerId: owner.id,
        invoiceId,
      });
      await expect(
        updateTransaction(db, legacyIncomeOnCard.id, { type: "EXPENSE" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: INVOICE_BLOCK_MESSAGE,
      });

      const archivedTx = await createTransaction(db, {
        name: "Compra cartão arquivado",
        type: "EXPENSE",
        amount: 75,
        dueDate: "2026-08-22",
        ownerId: owner.id,
        invoiceId: archivedInvoiceId,
      });
      await db.runAsync(
        "UPDATE invoices SET deleted_at = ? WHERE id = ?",
        nowIsoUtc(),
        archivedInvoiceId
      );
      await expect(
        updateTransaction(db, archivedTx.id, {
          type: "INCOME",
          invoiceId: null,
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: INVOICE_BLOCK_MESSAGE,
      });
    });

    it("prioriza bloqueio de pagamento antes do bloqueio de fatura", async () => {
      const owner = (await getSelfOwner(db))!;
      const invoiceId = await insertInvoice(db, "Cartão Combo", null, 10);
      const tx = await createTransaction(db, {
        name: "Compra paga no cartão",
        type: "EXPENSE",
        amount: 100,
        dueDate: "2026-09-10",
        ownerId: owner.id,
        invoiceId,
      });
      await settleInstallment(db, tx.installments[0].id, {
        confirmed: true,
        paidAt: "2026-09-05",
      });

      await expect(
        updateTransaction(db, tx.id, { type: "INCOME" })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });
    });

    it("permite renomear com tipo idêntico ou omitido mesmo com pagamento ou fatura", async () => {
      const owner = (await getSelfOwner(db))!;
      const invoiceId = await insertInvoice(db, "Cartão Edição", null, 10);
      const tx = await createTransaction(db, {
        name: "Original",
        type: "EXPENSE",
        amount: 150,
        dueDate: "2026-09-10",
        ownerId: owner.id,
        invoiceId,
      });
      await registerInstallmentPayment(db, {
        installmentId: tx.installments[0].id,
        amount: 50,
        paidAt: "2026-09-05",
      });

      const renamedSameType = await updateTransaction(db, tx.id, {
        name: "Renomeada igual",
        type: "EXPENSE",
      });
      expect(renamedSameType.name).toBe("Renomeada igual");
      expect(renamedSameType.type).toBe("EXPENSE");

      const renamedOmittedType = await updateTransaction(db, tx.id, {
        name: "Renomeada omitida",
      });
      expect(renamedOmittedType.name).toBe("Renomeada omitida");
      expect(renamedOmittedType.type).toBe("EXPENSE");
    });

    it("rejeita troca de tipo de forma atômica mesmo com alterações simultâneas e mantém realizado e fatura intactos", async () => {
      const owner = (await getSelfOwner(db))!;
      const invoiceId = await insertInvoice(db, "Cartão Atômico", null, 10);

      const paidPurchase = await createTransaction(db, {
        name: "Compra Atômica",
        type: "EXPENSE",
        amount: 300,
        dueDate: "2026-10-10",
        ownerId: owner.id,
        installmentsCount: 3,
      });
      await registerInstallmentPayment(db, {
        installmentId: paidPurchase.installments[0].id,
        amount: 40,
        paidAt: "2026-10-05",
      });

      const cardPurchase = await createTransaction(db, {
        name: "Fatura Atômica",
        type: "EXPENSE",
        amount: 200,
        dueDate: "2026-10-12",
        ownerId: owner.id,
        invoiceId,
        installmentsCount: 2,
      });

      const summaryBefore = await getMonthlySummary(db, {
        month: "2026-10",
        referenceDate: new Date(2026, 9, 15),
      });
      const invoiceBefore = await getInvoiceById(db, invoiceId, {
        month: "2026-10",
        referenceDate: new Date(2026, 9, 15),
      });
      const invoiceMonthBefore = await getInvoiceMonthSummary(
        db,
        invoiceId,
        "2026-10",
        new Date(2026, 9, 15)
      );

      await expect(
        updateTransaction(db, paidPurchase.id, {
          name: "Alterado",
          type: "INCOME",
          amount: 999,
          dueDate: "2026-11-20",
          installmentsCount: 5,
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: PAYMENT_BLOCK_MESSAGE,
      });

      await expect(
        updateTransaction(db, cardPurchase.id, {
          name: "Cartão Alterado",
          type: "INCOME",
          invoiceId: null,
          amount: 500,
          dueDate: "2026-11-25",
          installmentsCount: 4,
        })
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: INVOICE_BLOCK_MESSAGE,
      });

      const paidAfter = await getTransactionById(db, paidPurchase.id);
      expect(paidAfter).toMatchObject({
        name: "Compra Atômica",
        type: "EXPENSE",
        amount: 300,
        installmentsCount: 3,
      });
      expect(paidAfter!.installments.map((item) => item.amount)).toEqual([
        100, 100, 100,
      ]);
      expect(paidAfter!.installments[0].paidAmount).toBe(40);

      const paymentsRows = await db.getAllAsync<{
        amount: number;
        deleted_at: string | null;
      }>(
        `SELECT ip.amount, ip.deleted_at
         FROM installment_payments ip
         INNER JOIN installments i ON i.id = ip.installment_id
         WHERE i.transaction_id = ?`,
        paidPurchase.id
      );
      expect(paymentsRows).toEqual([{ amount: 4000, deleted_at: null }]);

      const cardAfter = await getTransactionById(db, cardPurchase.id);
      expect(cardAfter).toMatchObject({
        name: "Fatura Atômica",
        type: "EXPENSE",
        invoiceId,
        amount: 200,
        installmentsCount: 2,
      });
      expect(cardAfter!.installments.map((item) => item.dueDate)).toEqual([
        "2026-10-12",
        "2026-11-12",
      ]);

      const summaryAfter = await getMonthlySummary(db, {
        month: "2026-10",
        referenceDate: new Date(2026, 9, 15),
      });
      expect(summaryAfter.totals).toEqual(summaryBefore.totals);

      const invoiceAfter = await getInvoiceById(db, invoiceId, {
        month: "2026-10",
        referenceDate: new Date(2026, 9, 15),
      });
      expect(invoiceAfter).toMatchObject({
        usedLimit: invoiceBefore!.usedLimit,
        monthTotal: invoiceBefore!.monthTotal,
        monthPaid: invoiceBefore!.monthPaid,
        monthPending: invoiceBefore!.monthPending,
      });

      const invoiceMonthAfter = await getInvoiceMonthSummary(
        db,
        invoiceId,
        "2026-10",
        new Date(2026, 9, 15)
      );
      expect(invoiceMonthAfter.totalAmount).toBe(
        invoiceMonthBefore.totalAmount
      );
      expect(invoiceMonthAfter.pendingAmount).toBe(
        invoiceMonthBefore.pendingAmount
      );
    });
  });

  describe("ZIO-44 e ZIO-73: overrides por ocorrência e template_amount em recorrentes", () => {
    it("edita nome, categoria (inclusive Sem categoria), responsável, valor e data em cada escopo", async () => {
      const self = (await getSelfOwner(db))!;
      const bia = await createOwner(db, { name: "Bia" });
      const moradia = await createCategory(db, { name: "Moradia" });
      const lazer = await createCategory(db, { name: "Lazer" });

      const tx = await createTransaction(db, {
        name: "Internet",
        type: "EXPENSE",
        amount: 100,
        dueDate: "2026-01-10",
        ownerId: self.id,
        categoryId: moradia.id,
        recurrence: true,
      });
      await advanceRecurringInstallment(db, tx.id); // #2 fev
      await advanceRecurringInstallment(db, tx.id); // #3 mar

      // Valida rejeição sem escopo para cada campo e escopo inválido
      for (const payload of [
        { name: "Internet X" },
        { categoryId: lazer.id },
        { categoryId: null },
        { ownerId: bia.id },
        { amount: 110 },
        { dueDate: "2026-01-12" },
      ]) {
        await expect(updateTransaction(db, tx.id, payload)).rejects.toThrow(
          "Escolha o escopo da alteração recorrente."
        );
      }
      await expect(
        updateTransaction(db, tx.id, {
          name: "X",
          recurrenceScope: "invalid" as "all",
        })
      ).rejects.toThrow("Escopo da alteração recorrente inválido.");

      // "Só esta" na ocorrência 2: muda nome, categoria para "Sem categoria" (null), responsável, valor e data
      await updateTransaction(db, tx.id, {
        name: "Internet Fev",
        categoryId: null,
        ownerId: bia.id,
        amount: 145,
        dueDate: "2026-02-15",
        recurrenceScope: "this",
        occurrenceNumber: 2,
      });

      const janItems = await listTransactions(db, { month: "2026-01" });
      const febItems = await listTransactions(db, { month: "2026-02" });
      const marItems = await listTransactions(db, { month: "2026-03" });
      const aprProjected = await listTransactions(db, { month: "2026-04" });

      expect(janItems[0]).toMatchObject({
        name: "Internet",
        categoryId: moradia.id,
        categoryName: "Moradia",
        ownerId: self.id,
        amount: 100,
        dueDate: "2026-01-10",
      });
      expect(febItems[0]).toMatchObject({
        name: "Internet Fev",
        categoryId: null,
        categoryName: null,
        ownerId: bia.id,
        ownerName: "Bia",
        amount: 145,
        dueDate: "2026-02-15",
      });
      expect(marItems[0]).toMatchObject({
        name: "Internet",
        categoryId: moradia.id,
        ownerId: self.id,
        amount: 100,
        dueDate: "2026-03-10",
      });
      expect(aprProjected[0]).toMatchObject({
        isProjected: true,
        name: "Internet",
        categoryId: moradia.id,
        ownerId: self.id,
        amount: 100,
      });

      // ZIO-73: editar o valor da ÚLTIMA parcela gerada (#3) com "Só esta" não vaza para projeção
      await updateTransaction(db, tx.id, {
        amount: 250,
        recurrenceScope: "this",
        occurrenceNumber: 3,
      });
      const aprAfterLastOverride = await listTransactions(db, {
        month: "2026-04",
      });
      expect(aprAfterLastOverride[0].amount).toBe(100);
      expect(aprAfterLastOverride[0].isProjected).toBe(true);

      // "Esta e as próximas" a partir de #2: preserva #1 com overrides antigos, limpa overrides de #2 e #3 e atualiza template_amount
      await updateTransaction(db, tx.id, {
        name: "Fibra",
        categoryId: lazer.id,
        ownerId: bia.id,
        amount: 180,
        dueDate: "2026-02-20",
        recurrenceScope: "this_and_future",
        occurrenceNumber: 2,
      });

      const janAfterFuture = await listTransactions(db, { month: "2026-01" });
      const febAfterFuture = await listTransactions(db, { month: "2026-02" });
      const marAfterFuture = await listTransactions(db, { month: "2026-03" });
      const aprAfterFuture = await listTransactions(db, { month: "2026-04" });
      expect(janAfterFuture[0]).toMatchObject({
        name: "Internet",
        categoryId: moradia.id,
        ownerId: self.id,
        amount: 100,
      });
      expect(febAfterFuture[0]).toMatchObject({
        name: "Fibra",
        categoryId: lazer.id,
        ownerId: bia.id,
        amount: 180,
        dueDate: "2026-02-20",
      });
      expect(marAfterFuture[0]).toMatchObject({
        name: "Fibra",
        categoryId: lazer.id,
        ownerId: bia.id,
        amount: 180,
        dueDate: "2026-03-20",
      });
      expect(aprAfterFuture[0]).toMatchObject({
        name: "Fibra",
        categoryId: lazer.id,
        ownerId: bia.id,
        amount: 180,
        isProjected: true,
      });

      // "Todas" com #1 paga e #2 com pagamento parcial: #1 e #2 são preservadas com seus valores antigos, #3 muda
      const txNow = (await getTransactionById(db, tx.id))!;
      await settleInstallment(db, txNow.installments[0].id, {
        confirmed: true,
        paidAt: "2026-01-10",
      });
      await registerInstallmentPayment(db, {
        installmentId: txNow.installments[1].id,
        amount: 50,
        paidAt: "2026-02-20",
      });

      await updateTransaction(db, tx.id, {
        name: "Fibra Pro",
        categoryId: moradia.id,
        ownerId: self.id,
        amount: 200,
        recurrenceScope: "all",
        occurrenceNumber: 3,
      });

      expect(
        (await listTransactions(db, { month: "2026-01" }))[0]
      ).toMatchObject({
        name: "Internet",
        categoryId: moradia.id,
        ownerId: self.id,
        amount: 100,
      });
      expect(
        (await listTransactions(db, { month: "2026-02" }))[0]
      ).toMatchObject({
        name: "Fibra",
        categoryId: lazer.id,
        ownerId: bia.id,
        amount: 180,
      });
      expect(
        (await listTransactions(db, { month: "2026-03" }))[0]
      ).toMatchObject({
        name: "Fibra Pro",
        categoryId: moradia.id,
        ownerId: self.id,
        amount: 200,
      });
      expect(
        (await listTransactions(db, { month: "2026-04" }))[0]
      ).toMatchObject({
        name: "Fibra Pro",
        categoryId: moradia.id,
        ownerId: self.id,
        amount: 200,
        isProjected: true,
      });
    });

    it("mantém overrides já existentes em < N ao aplicar 'Esta e as próximas' e aplica filtros/resumos/faturas/extrato sobre valores efetivos", async () => {
      const self = (await getSelfOwner(db))!;
      const bia = await createOwner(db, { name: "Bia" });
      const moradia = await createCategory(db, {
        name: "Moradia",
        budget: 500,
        month: "2026-01",
      });
      const lazer = await createCategory(db, {
        name: "Lazer",
        budget: 500,
        month: "2026-01",
      });
      const invoiceId = await insertInvoice(db, "Cartão Recorrente");

      const tx = await createTransaction(db, {
        name: "Streaming",
        type: "EXPENSE",
        amount: 100,
        dueDate: "2026-01-10",
        ownerId: self.id,
        categoryId: lazer.id,
        invoiceId,
        recurrence: true,
      });
      await advanceRecurringInstallment(db, tx.id); // #2 fev
      await advanceRecurringInstallment(db, tx.id); // #3 mar

      // #1 recebe override pontual antes de editar #3 com "this_and_future"
      await updateTransaction(db, tx.id, {
        name: "Streaming Jan",
        categoryId: null,
        ownerId: bia.id,
        recurrenceScope: "this",
        occurrenceNumber: 1,
      });
      // #3 (e futuras) mudam para moradia / Bia / "Clube" -> #1 mantém seus overrides e #2 recebe os valores antigos ("Streaming", lazer, self)
      await updateTransaction(db, tx.id, {
        name: "Clube",
        categoryId: moradia.id,
        ownerId: bia.id,
        recurrenceScope: "this_and_future",
        occurrenceNumber: 3,
      });

      const jan = await listTransactions(db, {
        month: "2026-01",
        categoryId: "uncategorized",
        ownerId: bia.id,
        search: "Jan",
      });
      expect(jan).toHaveLength(1);
      expect(jan[0]).toMatchObject({
        name: "Streaming Jan",
        categoryId: null,
        ownerId: bia.id,
      });

      const febBySelf = await listTransactions(db, {
        month: "2026-02",
        ownerId: self.id,
        categoryId: lazer.id,
        sortBy: "name",
      });
      expect(febBySelf).toHaveLength(1);
      expect(febBySelf[0].name).toBe("Streaming");
      expect(
        await listTransactions(db, { month: "2026-02", ownerId: bia.id })
      ).toEqual([]);

      // Pagamento em março realizado em março (caixa) e atraso em jan para Bia
      const loaded = (await getTransactionById(db, tx.id))!;
      await settleInstallment(db, loaded.installments[2].id, {
        confirmed: true,
        paidAt: "2026-03-10",
      });

      const janSummaryBia = await getMonthlySummary(db, {
        month: "2026-01",
        ownerId: bia.id,
        categoryId: "uncategorized",
        referenceDate: new Date(2026, 2, 15),
      });
      expect(janSummaryBia.totals.expenseTotal).toBe(100);
      expect(janSummaryBia.toPayAmount).toBe(100);
      expect(janSummaryBia.overdueCount).toBe(1);

      const marSummaryBia = await getMonthlySummary(db, {
        month: "2026-03",
        ownerId: bia.id,
        referenceDate: new Date(2026, 2, 15),
      });
      expect(marSummaryBia.totals.expenseTotal).toBe(100);
      expect(marSummaryBia.totals.paidExpenseTotal).toBe(100);
      expect(marSummaryBia.previousMonthsOverdueCount).toBe(1);
      expect(marSummaryBia.previousMonthsOverdueAmount).toBe(100);

      const marSummaryBiaMoradia = await getMonthlySummary(db, {
        month: "2026-03",
        ownerId: bia.id,
        categoryId: moradia.id,
        referenceDate: new Date(2026, 2, 15),
      });
      expect(marSummaryBiaMoradia.totals.expenseTotal).toBe(100);
      expect(marSummaryBiaMoradia.totals.paidExpenseTotal).toBe(100);
      expect(marSummaryBiaMoradia.previousMonthsOverdueCount).toBe(0);

      const febSummarySelf = await getMonthlySummary(db, {
        month: "2026-02",
        ownerId: self.id,
        referenceDate: new Date(2026, 1, 5),
      });
      expect(
        febSummarySelf.categoryBudgets.find((b) => b.categoryId === lazer.id)
          ?.spentAmount
      ).toBe(100);
      expect(
        febSummarySelf.categoryBudgets.find((b) => b.categoryId === moradia.id)
          ?.spentAmount
      ).toBe(0);

      // Fatura mostra valores efetivos
      const invoiceMar = await getInvoiceMonthSummary(
        db,
        invoiceId,
        "2026-03",
        new Date(2026, 2, 15)
      );
      expect(invoiceMar.installments[0]).toMatchObject({
        name: "Clube",
        categoryId: moradia.id,
        categoryName: "Moradia",
        ownerId: bia.id,
        ownerName: "Bia",
      });

      // Extrato e proteção de exclusão do responsável
      const biaStatement = await getOwnerStatement(db, {
        ownerId: bia.id,
        period: "all",
      });
      expect(biaStatement.items.map((i) => i.transactionName)).toEqual([
        "Streaming Jan",
        "Clube",
      ]);
      const selfMonths = await listSummaryMonths(db, self.id);
      expect(selfMonths.map((m) => m.month)).toEqual(["2026-02"]);

      // Se a base voltar para self, Bia ainda tem override_owner_id em #1, logo não pode ser excluída
      await updateTransaction(db, tx.id, {
        ownerId: self.id,
        recurrenceScope: "this_and_future",
        occurrenceNumber: 2,
      });
      await expect(deleteOwner(db, bia.id)).rejects.toThrow(
        "Não é possível excluir um responsável com lançamentos vinculados."
      );

      // Excluir categoria moradia preserva também override_category_id (histórico)
      await updateTransaction(db, tx.id, {
        categoryId: moradia.id,
        recurrenceScope: "this",
        occurrenceNumber: 2,
      });
      await deleteCategory(db, moradia.id);
      const febAfterCatDelete = await listTransactions(db, {
        month: "2026-02",
      });
      expect(febAfterCatDelete[0].categoryId).toBe(moradia.id);
      expect(febAfterCatDelete[0].categoryName).toBe("Moradia");

      // Visão geral de recorrências usa valores efetivos e template_amount
      const overview = await getRecurringExpensesOverview(
        db,
        new Date(2026, 1, 1)
      );
      expect(overview.items).toEqual([
        {
          transactionId: tx.id,
          name: "Streaming",
          amount: 100,
          nextDueDate: "2026-02-10",
        },
      ]);

      // Fallback quando template_amount está nulo no banco e conversão para não recorrente
      await db.runAsync(
        `UPDATE transactions SET template_amount = NULL WHERE id = ?`,
        tx.id
      );
      const afterNullFallback = await updateTransaction(db, tx.id, {
        recurrence: true,
      });
      expect(afterNullFallback.templateAmount).toBe(100);

      const afterTurnOffRecurrence = await updateTransaction(db, tx.id, {
        recurrence: false,
      });
      expect(afterTurnOffRecurrence.recurrence).toBe(false);
      expect(afterTurnOffRecurrence.templateAmount).toBeNull();
    });
  });

  describe("installments_count após excluir parcelas abertas (ZIO-74)", () => {
    const storedCount = async (id: string): Promise<number> =>
      (await db.getFirstAsync<{ installments_count: number }>(
        "SELECT installments_count FROM transactions WHERE id = ?",
        id
      ))!.installments_count;

    /** Compra de 4 parcelas com as 2 primeiras pagas e as abertas excluídas. */
    const createPartiallyDeletedPurchase = async (): Promise<{
      id: string;
      paidIds: string[];
      receipt: UndoReceipt;
    }> => {
      const owner = (await getSelfOwner(db))!;
      const purchase = await createTransaction(db, {
        name: "Geladeira",
        type: "EXPENSE",
        amount: 400,
        dueDate: "2026-01-10",
        ownerId: owner.id,
        installmentsCount: 4,
      });
      const paid = purchase.installments.slice(0, 2);
      for (const installment of paid) {
        await settleInstallment(db, installment.id, { confirmed: true });
      }
      const receipt = await deleteTransactionWithUndo(db, purchase.id);
      return { id: purchase.id, paidIds: paid.map((item) => item.id), receipt };
    };

    const activeInstallments = async (
      id: string
    ): Promise<{ id: string; number: number; status: string }[]> =>
      db.getAllAsync<{ id: string; number: number; status: string }>(
        "SELECT id, number, status FROM installments WHERE transaction_id = ? AND deleted_at IS NULL ORDER BY number",
        id
      );

    it("expõe a contagem real de parcelas ativas sem reescrever o valor gravado", async () => {
      const { id } = await createPartiallyDeletedPurchase();

      expect(await storedCount(id)).toBe(4);
      const loaded = await getTransactionById(db, id);
      expect(loaded?.installmentsCount).toBe(2);
      expect(loaded?.installments).toHaveLength(2);
    });

    it("expõe a contagem real também no grupo de uma divisão", async () => {
      const owner = (await getSelfOwner(db))!;
      const friend = await createOwner(db, { name: "Carla" });
      const split = await createSplitTransaction(db, {
        name: "Rateio parcelado",
        type: "EXPENSE",
        totalAmount: 400,
        dueDate: "2026-01-10",
        parts: [
          { ownerId: owner.id, amount: 200, installmentsCount: 2 },
          { ownerId: friend.id, amount: 200, installmentsCount: 2 },
        ],
      });
      await settleInstallment(db, split[0].installments[0].id, {
        confirmed: true,
      });
      await deleteTransaction(db, split[0].id);

      const group = await getTransactionGroup(db, split[0].groupId!);
      const mine = group.find((item) => item.id === split[0].id)!;
      const other = group.find((item) => item.id === split[1].id)!;
      expect(mine.installmentsCount).toBe(1);
      expect(other.installmentsCount).toBe(2);
      expect(await storedCount(split[0].id)).toBe(2);
    });

    it("salvar a edição de data não recria as parcelas excluídas", async () => {
      const { id, paidIds } = await createPartiallyDeletedPurchase();

      const edited = await updateTransaction(db, id, {
        dueDate: "2026-03-20",
        installmentsCount: 2,
      });

      expect(edited.installmentsCount).toBe(2);
      expect(edited.installments.map((item) => item.id)).toEqual(paidIds);
      expect(await activeInstallments(id)).toHaveLength(2);
      expect(await storedCount(id)).toBe(2);
    });

    it("salvar a edição sem informar parcelas mantém só as ativas e acerta a contagem", async () => {
      const { id } = await createPartiallyDeletedPurchase();

      const edited = await updateTransaction(db, id, {
        name: "Geladeira nova",
      });

      expect(edited.name).toBe("Geladeira nova");
      expect(edited.installmentsCount).toBe(2);
      expect(await activeInstallments(id)).toHaveLength(2);
      expect(await storedCount(id)).toBe(2);
    });

    it("exige aumentar as parcelas para alterar o valor e só então cria as abertas", async () => {
      const { id } = await createPartiallyDeletedPurchase();

      await expect(
        updateTransaction(db, id, { amount: 500, installmentsCount: 2 })
      ).rejects.toThrow("O número de parcelas precisa ser maior que 2");
      expect(await activeInstallments(id)).toHaveLength(2);

      const expanded = await updateTransaction(db, id, {
        amount: 500,
        installmentsCount: 3,
      });
      expect(expanded.installmentsCount).toBe(3);
      expect(expanded.installments).toHaveLength(3);
      expect(expanded.installments[2].amount).toBe(300);
    });

    it("desfazer a exclusão restaura as parcelas e a contagem original", async () => {
      const { id, receipt } = await createPartiallyDeletedPurchase();
      expect((await getTransactionById(db, id))?.installmentsCount).toBe(2);

      await undoDeletion(db, receipt);

      const restored = await getTransactionById(db, id);
      expect(restored?.installmentsCount).toBe(4);
      expect(restored?.installments).toHaveLength(4);
      expect(await storedCount(id)).toBe(4);
    });

    it("trata como parcela única paga quando só resta uma parcela paga", async () => {
      const owner = (await getSelfOwner(db))!;
      const purchase = await createTransaction(db, {
        name: "Duas vezes",
        type: "EXPENSE",
        amount: 100,
        dueDate: "2026-01-10",
        ownerId: owner.id,
        installmentsCount: 2,
      });
      await settleInstallment(db, purchase.installments[0].id, {
        confirmed: true,
      });
      await deleteTransaction(db, purchase.id);

      expect(
        (await getTransactionById(db, purchase.id))?.installmentsCount
      ).toBe(1);
      await expect(
        updateTransaction(db, purchase.id, { dueDate: "2026-02-10" })
      ).rejects.toThrow("Estorne o pagamento para alterar valor ou data.");
    });

    it("permite salvar sem mudar parcelas em uma divisão cujas parcelas abertas foram excluídas", async () => {
      const owner = (await getSelfOwner(db))!;
      const friend = await createOwner(db, { name: "Davi" });
      const split = await createSplitTransaction(db, {
        name: "Rateio",
        type: "EXPENSE",
        totalAmount: 400,
        dueDate: "2026-01-10",
        parts: [
          { ownerId: owner.id, amount: 200, installmentsCount: 2 },
          { ownerId: friend.id, amount: 200, installmentsCount: 2 },
        ],
      });
      await settleInstallment(db, split[0].installments[0].id, {
        confirmed: true,
      });
      await deleteTransaction(db, split[0].id);

      const edited = await updateTransaction(db, split[0].id, {
        notes: "Observação",
        installmentsCount: 1,
      });

      expect(edited.installmentsCount).toBe(1);
      expect(edited.installments).toHaveLength(1);
    });

    it("mantém compra totalmente aberta e totalmente paga como antes", async () => {
      const owner = (await getSelfOwner(db))!;
      const open = await createTransaction(db, {
        name: "Aberta",
        type: "EXPENSE",
        amount: 90,
        dueDate: "2026-01-10",
        ownerId: owner.id,
        installmentsCount: 3,
      });
      const paid = await createTransaction(db, {
        name: "Quitada",
        type: "EXPENSE",
        amount: 60,
        dueDate: "2026-01-11",
        ownerId: owner.id,
        installmentsCount: 2,
      });
      for (const installment of paid.installments) {
        await settleInstallment(db, installment.id, { confirmed: true });
      }

      expect((await getTransactionById(db, open.id))?.installmentsCount).toBe(
        3
      );
      expect((await getTransactionById(db, paid.id))?.installmentsCount).toBe(
        2
      );
      const grown = await updateTransaction(db, open.id, {
        installmentsCount: 4,
      });
      expect(grown.installments).toHaveLength(4);
      expect(await storedCount(open.id)).toBe(4);
    });

    it("usa a contagem gravada quando não há parcelas ativas", async () => {
      const owner = (await getSelfOwner(db))!;
      const purchase = await createTransaction(db, {
        name: "Sem parcelas ativas",
        type: "EXPENSE",
        amount: 50,
        dueDate: "2026-01-10",
        ownerId: owner.id,
        installmentsCount: 2,
      });
      await db.runAsync(
        "UPDATE installments SET deleted_at = ? WHERE transaction_id = ?",
        nowIsoUtc(),
        purchase.id
      );

      expect(
        (await getTransactionById(db, purchase.id))?.installmentsCount
      ).toBe(2);
    });
  });
});
