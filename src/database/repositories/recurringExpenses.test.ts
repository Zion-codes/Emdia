import type { SQLiteDatabase } from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { advanceRecurringInstallment, stopRecurrence } from "../recurrence";
import { settleInstallment } from "./installments";
import { createOwner, getSelfOwner } from "./owners";
import { getRecurringExpensesOverview } from "./recurringExpenses";
import {
  createTransaction,
  deleteTransaction,
  type TransactionWithInstallments,
  updateTransaction,
} from "./transactions";

describe("recurring expenses overview", () => {
  let db: SQLiteDatabase;
  beforeEach(async () => {
    db = await createTestDatabase();
  });
  afterEach(async () => {
    await db.closeAsync();
  });

  it("only includes active recurring expenses for the local owner", async () => {
    const self = (await getSelfOwner(db))!;
    const other = await createOwner(db, { name: "Ana" });
    const expense = {
      type: "EXPENSE" as const,
      recurrence: true,
      amount: 45,
      dueDate: "2026-11-03",
      ownerId: self.id,
    };
    await createTransaction(db, {
      ...expense,
      name: "Outra pessoa",
      ownerId: other.id,
    });
    await createTransaction(db, {
      ...expense,
      name: "Salário",
      type: "INCOME",
    });
    await createTransaction(db, {
      ...expense,
      name: "Loja",
      recurrence: false,
    });
    const cancelled = await createTransaction(db, {
      ...expense,
      name: "Jornal",
    });
    await stopRecurrence(db, cancelled.id);
    const deleted = await createTransaction(db, { ...expense, name: "Clube" });
    await deleteTransaction(db, deleted.id);

    jest.setSystemTime(new Date(2026, 11, 30, 12));
    expect(await getRecurringExpensesOverview(db)).toEqual({
      items: [],
      nextMonth: "2027-01",
      nextMonthTotal: 0,
    });
  });

  it("shows each next charge once and totals the full commitment of the following month", async () => {
    const ownerId = (await getSelfOwner(db))!.id;
    const create = (
      name: string,
      amount: number,
      dueDate: string
    ): Promise<TransactionWithInstallments> =>
      createTransaction(db, {
        name,
        amount,
        dueDate,
        type: "EXPENSE",
        recurrence: true,
        ownerId,
      });
    const mobile = await create("Celular", 89.99, "2026-01-31");
    const cloud = await create("Nuvem", 10.05, "2026-09-03");
    const today = await create("Academia", 92, "2026-11-29");
    const gas = await create("Gás", 15.2, "2026-11-03");
    const decemberGas = await advanceRecurringInstallment(db, gas.id);
    await db.runAsync(
      "UPDATE installments SET amount = ? WHERE id = ?",
      1615,
      decemberGas.id
    );
    const rent = await create("Aluguel", 1250.13, "2026-12-07");
    await settleInstallment(db, rent.installments[0].id, {
      confirmed: true,
      paidAt: "2026-11-25",
    });
    const future = await create("Curso", 230, "2027-02-04");
    const rowsBefore = await db.getFirstAsync(
      "SELECT COUNT(*) AS count FROM installments"
    );
    const overview = await getRecurringExpensesOverview(
      db,
      new Date(2026, 10, 29, 12)
    );
    expect(overview).toEqual({
      items: [
        {
          transactionId: today.id,
          name: today.name,
          amount: 92,
          nextDueDate: "2026-11-29",
        },
        {
          transactionId: mobile.id,
          name: mobile.name,
          amount: 89.99,
          nextDueDate: "2026-11-30",
        },
        {
          transactionId: gas.id,
          name: gas.name,
          amount: 16.15,
          nextDueDate: "2026-12-03",
        },
        {
          transactionId: cloud.id,
          name: cloud.name,
          amount: 10.05,
          nextDueDate: "2026-12-03",
        },
        {
          transactionId: rent.id,
          name: rent.name,
          amount: 1250.13,
          nextDueDate: "2027-01-07",
        },
        {
          transactionId: future.id,
          name: future.name,
          amount: 230,
          nextDueDate: "2027-02-04",
        },
      ],
      nextMonth: "2026-12",
      nextMonthTotal: 1458.32,
    });
    expect(
      await db.getFirstAsync("SELECT COUNT(*) AS count FROM installments")
    ).toEqual(rowsBefore);
  });

  it("isolates 'this' overrides on last occurrence from next-month projection and honors owner/name overrides", async () => {
    const self = (await getSelfOwner(db))!;
    const other = await createOwner(db, { name: "Bia" });

    // ZIO-73: editar última ocorrência com "Só esta" não vaza para projeção do mês seguinte
    const internet = await createTransaction(db, {
      name: "Internet",
      type: "EXPENSE",
      amount: 100,
      dueDate: "2026-11-10",
      ownerId: self.id,
      recurrence: true,
    });
    await updateTransaction(db, internet.id, {
      amount: 250,
      recurrenceScope: "this",
      occurrenceNumber: 1,
    });

    // ZIO-44: recorrência de outro responsável com ocorrência futura atribuída a Você e renomeada
    const club = await createTransaction(db, {
      name: "Clube",
      type: "EXPENSE",
      amount: 80,
      dueDate: "2026-11-15",
      ownerId: other.id,
      recurrence: true,
    });
    const decClub = await advanceRecurringInstallment(db, club.id);
    await updateTransaction(db, club.id, {
      name: "Clube Dez",
      ownerId: self.id,
      amount: 95,
      recurrenceScope: "this",
      occurrenceNumber: decClub.number,
    });

    // Ocorrência pendente de recorrência do self transferida para outro responsável não entra no próximo pagamento do self
    const gym = await createTransaction(db, {
      name: "Academia",
      type: "EXPENSE",
      amount: 120,
      dueDate: "2026-11-05",
      ownerId: self.id,
      recurrence: true,
    });
    const decGym = await advanceRecurringInstallment(db, gym.id);
    await updateTransaction(db, gym.id, {
      ownerId: other.id,
      recurrenceScope: "this",
      occurrenceNumber: decGym.number,
    });

    const overview = await getRecurringExpensesOverview(
      db,
      new Date(2026, 10, 20, 12)
    );
    expect(overview).toEqual({
      items: [
        {
          transactionId: internet.id,
          name: "Internet",
          amount: 100,
          nextDueDate: "2026-12-10",
        },
        {
          transactionId: club.id,
          name: "Clube Dez",
          amount: 95,
          nextDueDate: "2026-12-15",
        },
        {
          transactionId: gym.id,
          name: "Academia",
          amount: 120,
          nextDueDate: "2027-01-05",
        },
      ],
      nextMonth: "2026-12",
      nextMonthTotal: 195,
    });

    await db.runAsync(
      "UPDATE owners SET deleted_at = '2026-11-20T00:00:00.000Z' WHERE id = ?",
      self.id
    );
    expect(
      await getRecurringExpensesOverview(db, new Date(2026, 10, 20, 12))
    ).toEqual({
      items: [],
      nextMonth: "2026-12",
      nextMonthTotal: 0,
    });
  });
});
