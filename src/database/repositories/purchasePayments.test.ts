import * as SQLite from "expo-sqlite";
import { createTestDatabase } from "../../../tests/helpers/inMemorySqlite";
import { getSelfOwner } from "./owners";
import { settlePurchaseBalance } from "./purchasePayments";
import { createTransaction, getTransactionById } from "./transactions";

describe("purchasePayments repository", () => {
  let db: SQLite.SQLiteDatabase;
  const previousTz = process.env.TZ;

  beforeEach(async () => {
    db = await createTestDatabase();
  });

  afterEach(async () => {
    if (previousTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = previousTz;
    }
    await db.closeAsync();
  });

  it("records local date key paid_at and UTC updated_at when settling a purchase at 22:00 UTC-3", async () => {
    process.env.TZ = "America/Sao_Paulo";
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
  });
});
