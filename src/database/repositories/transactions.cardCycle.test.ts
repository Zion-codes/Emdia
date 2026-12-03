import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { generateUuid, nowIsoUtc } from "../utils";
import { settleInstallment } from "./installments";
import { createOwner, getSelfOwner } from "./owners";
import {
  createSplitTransaction,
  createTransaction,
  findDuplicateTransactions,
  listTransactions,
  updateTransaction,
} from "./transactions";

async function insertInvoice(
  db: SQLite.SQLiteDatabase,
  name: string,
  closingDay: number | null,
  dueDay: number
): Promise<string> {
  const id = generateUuid();
  const timestamp = nowIsoUtc();
  await db.runAsync(
    `INSERT INTO invoices (
       id, name, limit_amount, color, due_day, closing_day, created_at, updated_at, deleted_at
     ) VALUES (?, ?, 500000, NULL, ?, ?, ?, ?, NULL)`,
    id,
    name,
    dueDay,
    closingDay,
    timestamp,
    timestamp
  );
  return id;
}

describe("transactions repository: card closing day", () => {
  let db: SQLite.SQLiteDatabase;
  let ownerId: string;
  let cardId: string;
  let noClosingCardId: string;

  beforeEach(async () => {
    db = await createTestDatabase();
    ownerId = (await getSelfOwner(db))!.id;
    // Fecha dia 25 e vence dia 5.
    cardId = await insertInvoice(db, "Cartão A", 25, 5);
    noClosingCardId = await insertInvoice(db, "Cartão B", null, 12);
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  async function installmentRows(
    transactionId: string
  ): Promise<{ number: number; due_date: string; amount: number }[]> {
    return db.getAllAsync(
      `SELECT number, due_date, amount FROM installments
       WHERE transaction_id = ? AND deleted_at IS NULL ORDER BY number`,
      transactionId
    );
  }

  async function purchaseDateOf(transactionId: string): Promise<string | null> {
    const row = await db.getFirstAsync<{ purchase_date: string | null }>(
      "SELECT purchase_date FROM transactions WHERE id = ?",
      transactionId
    );
    return row!.purchase_date;
  }

  function create(
    dueDate: string,
    extra: Partial<Parameters<typeof createTransaction>[1]> = {}
  ): ReturnType<typeof createTransaction> {
    return createTransaction(db, {
      name: "Compra",
      type: "EXPENSE",
      amount: 300,
      dueDate,
      ownerId,
      invoiceId: cardId,
      ...extra,
    });
  }

  describe("criação", () => {
    it("compra antes do fechamento vence na fatura do mês seguinte e guarda a data da compra", async () => {
      const created = await create("2026-11-20");

      expect(created.installments.map((i) => i.dueDate)).toEqual([
        "2026-12-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBe("2026-11-20");
    });

    it("compra depois do fechamento cai na fatura seguinte (28/11 vence 05/01)", async () => {
      const created = await create("2026-11-28");

      expect(created.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBe("2026-11-28");
    });

    it("compra no dia do fechamento ainda entra na fatura que fecha", async () => {
      const created = await create("2026-11-25");

      expect(created.installments[0].dueDate).toBe("2026-12-05");
    });

    it("parcela em 3x a partir do vencimento calculado", async () => {
      const created = await create("2026-11-28", { installmentsCount: 3 });

      expect(created.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
        "2027-02-05",
        "2027-03-05",
      ]);
      expect(
        (await installmentRows(created.id)).map((r) => r.due_date)
      ).toEqual(["2027-01-05", "2027-02-05", "2027-03-05"]);
    });

    it("cartão sem dia de fechamento mantém a data informada como vencimento", async () => {
      const created = await create("2026-11-28", {
        invoiceId: noClosingCardId,
        installmentsCount: 2,
      });

      expect(created.installments.map((i) => i.dueDate)).toEqual([
        "2026-11-28",
        "2026-12-28",
      ]);
      expect(await purchaseDateOf(created.id)).toBeNull();
    });

    it("lançamento sem cartão e lançamento recorrente no cartão mantêm a data como vencimento", async () => {
      const plain = await create("2026-11-28", { invoiceId: null });
      expect(plain.installments[0].dueDate).toBe("2026-11-28");
      expect(await purchaseDateOf(plain.id)).toBeNull();

      const recurring = await create("2026-11-28", {
        name: "Assinatura",
        recurrence: true,
      });
      expect(recurring.installments[0].dueDate).toBe("2026-11-28");
      expect(await purchaseDateOf(recurring.id)).toBeNull();
    });

    it("detecta duplicidade pelo vencimento calculado", async () => {
      await create("2026-11-28");

      await expect(create("2026-11-28")).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await expect(
        create("2026-11-28", { allowDuplicate: true })
      ).resolves.toBeDefined();

      const duplicates = await findDuplicateTransactions(db, {
        name: "Compra",
        amount: 300,
        dueDate: "2026-11-28",
        ownerId,
        invoiceId: cardId,
      });
      expect(duplicates).toHaveLength(2);

      const withoutCard = await findDuplicateTransactions(db, {
        name: "Compra",
        amount: 300,
        dueDate: "2026-11-28",
        ownerId,
      });
      expect(withoutCard).toHaveLength(0);
    });

    it("aplica o ciclo a cada parte de uma divisão no cartão", async () => {
      const friend = await createOwner(db, { name: "Maria" });
      const parts = await createSplitTransaction(db, {
        name: "Pizza",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-11-28",
        invoiceId: cardId,
        parts: [
          { ownerId, amount: 50 },
          { ownerId: friend.id, amount: 50, installmentsCount: 2 },
        ],
      });

      expect(parts[0].installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
      ]);
      expect(parts[1].installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
        "2027-02-05",
      ]);
      expect(await purchaseDateOf(parts[1].id)).toBe("2026-11-28");
    });
  });

  describe("listagem", () => {
    it("expõe a data da compra e mantém null nas ocorrências projetadas", async () => {
      await create("2026-11-20");
      await create("2026-11-10", {
        name: "Assinatura",
        invoiceId: noClosingCardId,
        recurrence: true,
      });

      const items = await listTransactions(db, {
        month: "2026-12",
        referenceDate: new Date("2026-12-01T12:00:00.000Z"),
      });

      expect(
        items.map((i) => [i.name, i.isProjected, i.purchaseDate]).sort()
      ).toEqual([
        ["Assinatura", true, null],
        ["Compra", false, "2026-11-20"],
      ]);
    });
  });

  describe("edição", () => {
    it("recalcula as parcelas em aberto ao mudar a data da compra", async () => {
      const created = await create("2026-11-20", { installmentsCount: 2 });

      const updated = await updateTransaction(db, created.id, {
        dueDate: "2026-11-28",
      });

      expect(updated.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
        "2027-02-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBe("2026-11-28");
    });

    it("reenviar a mesma data da compra não altera nada", async () => {
      const created = await create("2026-11-28");

      const updated = await updateTransaction(db, created.id, {
        name: "Renomeada",
        dueDate: "2026-11-28",
        amount: 300,
        installmentsCount: 1,
      });

      expect(updated.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBe("2026-11-28");
    });

    it("mudar valor e parcelas mantém a data da compra e usa o ciclo do cartão", async () => {
      const created = await create("2026-11-28", { installmentsCount: 2 });

      const updated = await updateTransaction(db, created.id, {
        amount: 600,
        installmentsCount: 3,
      });

      expect(updated.installments.map((i) => [i.dueDate, i.amount])).toEqual([
        ["2027-01-05", 200],
        ["2027-02-05", 200],
        ["2027-03-05", 200],
      ]);
      expect(await purchaseDateOf(created.id)).toBe("2026-11-28");

      const reduced = await updateTransaction(db, created.id, {
        installmentsCount: 1,
      });
      expect(reduced.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
      ]);
    });

    it("recalcula só as parcelas em aberto e preserva as pagas", async () => {
      const created = await create("2026-11-20", { installmentsCount: 3 });
      await settleInstallment(db, created.installments[0].id, {
        confirmed: true,
        paidAt: "2026-12-04",
      });

      const updated = await updateTransaction(db, created.id, {
        dueDate: "2026-11-28",
        installmentsCount: 3,
      });

      expect(
        updated.installments.map((i) => [i.number, i.dueDate, i.status])
      ).toEqual([
        [1, "2026-12-05", "PAID"],
        [2, "2027-02-05", "PENDING"],
        [3, "2027-03-05", "PENDING"],
      ]);
    });

    it("lançamento antigo sem data da compra só vira compra quando a data é alterada", async () => {
      const created = await create("2026-11-28", { installmentsCount: 2 });
      await db.runAsync(
        "UPDATE transactions SET purchase_date = NULL WHERE id = ?",
        created.id
      );

      const sameDate = await updateTransaction(db, created.id, {
        amount: 400,
        dueDate: "2027-01-05",
      });
      expect(sameDate.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
        "2027-02-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBeNull();

      const changed = await updateTransaction(db, created.id, {
        dueDate: "2026-11-20",
      });
      expect(changed.installments.map((i) => i.dueDate)).toEqual([
        "2026-12-05",
        "2027-01-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBe("2026-11-20");
    });

    it("trocar para um cartão com fechamento trata a data exibida como data da compra", async () => {
      const created = await create("2026-11-28", {
        invoiceId: noClosingCardId,
        installmentsCount: 2,
      });

      const updated = await updateTransaction(db, created.id, {
        invoiceId: cardId,
        dueDate: "2026-11-28",
      });

      expect(updated.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
        "2027-02-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBe("2026-11-28");

      const noDate = await create("2026-11-20", {
        name: "Outra",
        invoiceId: noClosingCardId,
      });
      const moved = await updateTransaction(db, noDate.id, {
        invoiceId: cardId,
      });
      expect(moved.installments[0].dueDate).toBe("2026-12-05");
      expect(await purchaseDateOf(noDate.id)).toBe("2026-11-20");
    });

    it("trocar para cartão com fechamento sem parcelas ativas não inventa vencimento", async () => {
      const created = await create("2026-11-28", {
        invoiceId: noClosingCardId,
      });
      await db.runAsync(
        "UPDATE installments SET deleted_at = ? WHERE transaction_id = ?",
        nowIsoUtc(),
        created.id
      );

      const updated = await updateTransaction(db, created.id, {
        invoiceId: cardId,
      });

      expect(updated.installments).toHaveLength(0);
      expect(await purchaseDateOf(created.id)).toBeNull();
    });

    it("trocar para cartão sem fechamento limpa a data da compra e mantém os vencimentos", async () => {
      const created = await create("2026-11-28", { installmentsCount: 2 });

      const updated = await updateTransaction(db, created.id, {
        invoiceId: noClosingCardId,
        dueDate: "2027-01-05",
      });

      expect(updated.installments.map((i) => i.dueDate)).toEqual([
        "2027-01-05",
        "2027-02-05",
      ]);
      expect(await purchaseDateOf(created.id)).toBeNull();
    });

    it("lançamentos divididos preservam a data da compra ao trocar de cartão", async () => {
      const friend = await createOwner(db, { name: "Maria" });
      const [part] = await createSplitTransaction(db, {
        name: "Pizza",
        type: "EXPENSE",
        totalAmount: 100,
        dueDate: "2026-11-28",
        invoiceId: cardId,
        parts: [
          { ownerId, amount: 50 },
          { ownerId: friend.id, amount: 50 },
        ],
      });

      await expect(
        updateTransaction(db, part.id, { dueDate: "2026-12-01" })
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

      const updated = await updateTransaction(db, part.id, {
        invoiceId: noClosingCardId,
        dueDate: "2027-01-05",
      });
      expect(updated.installments[0].dueDate).toBe("2027-01-05");
      expect(await purchaseDateOf(part.id)).toBe("2026-11-28");
    });

    it("lançamentos recorrentes continuam usando a data como vencimento", async () => {
      const created = await create("2026-11-28", { recurrence: true });

      const updated = await updateTransaction(db, created.id, {
        dueDate: "2026-11-30",
        recurrenceScope: "all",
      });

      expect(updated.installments[0].dueDate).toBe("2026-11-30");
      expect(await purchaseDateOf(created.id)).toBeNull();
    });

    it("tornar recorrente um lançamento de cartão limpa a data da compra", async () => {
      const created = await create("2026-11-28");

      await updateTransaction(db, created.id, { recurrence: true });

      expect(await purchaseDateOf(created.id)).toBeNull();
    });
  });
});
