import * as SQLite from "expo-sqlite";
import { Migration } from "./types";

/**
 * Guarda a data da compra dos lançamentos de cartão com `closing_day`.
 * Lançamentos existentes ficam com NULL (a data antiga não é remanejada).
 */
export const migration002TransactionPurchaseDate: Migration = {
  version: 2,
  name: "transaction_purchase_date",
  async up(db: SQLite.SQLiteDatabase): Promise<void> {
    await db.execAsync(
      "ALTER TABLE transactions ADD COLUMN purchase_date TEXT"
    );
  },
};
