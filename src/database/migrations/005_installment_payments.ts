import * as SQLite from "expo-sqlite";
import { normalizePaidAtToLocalDate } from "../dates";
import { generateUuid, nowIsoUtc } from "../utils";
import { Migration } from "./types";

const CREATE_INSTALLMENT_PAYMENTS_SQL = `
CREATE TABLE IF NOT EXISTS installment_payments (
  id TEXT PRIMARY KEY NOT NULL,
  installment_id TEXT NOT NULL REFERENCES installments(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  paid_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_installment_payments_installment_id
  ON installment_payments(installment_id);

CREATE INDEX IF NOT EXISTS idx_installment_payments_paid_at
  ON installment_payments(paid_at);
`;

interface LegacyPaidInstallmentRow {
  id: string;
  paid_amount: number;
  due_date: string;
  paid_at: string | null;
  deleted_at: string | null;
}

/**
 * Cria a tabela `installment_payments` e gera 1 registro inicial para cada
 * parcela já paga ou parcialmente paga (`paid_amount > 0`), usando `paid_at`
 * da parcela (ou `due_date` quando nulo).
 */
export const migration005InstallmentPayments: Migration = {
  version: 5,
  name: "installment_payments",
  async up(db: SQLite.SQLiteDatabase): Promise<void> {
    await db.execAsync(CREATE_INSTALLMENT_PAYMENTS_SQL);

    const paidInstallments = await db.getAllAsync<LegacyPaidInstallmentRow>(
      `SELECT id, paid_amount, due_date, paid_at, deleted_at
       FROM installments
       WHERE paid_amount > 0`
    );

    const timestamp = nowIsoUtc();

    for (const row of paidInstallments) {
      const paidAt =
        normalizePaidAtToLocalDate(row.paid_at) ?? row.due_date.slice(0, 10);

      await db.runAsync(
        `INSERT INTO installment_payments (
           id,
           installment_id,
           amount,
           paid_at,
           created_at,
           updated_at,
           deleted_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        generateUuid(),
        row.id,
        row.paid_amount,
        paidAt,
        timestamp,
        timestamp,
        row.deleted_at
      );
    }
  },
};
