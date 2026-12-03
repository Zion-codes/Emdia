import * as SQLite from "expo-sqlite";
import { normalizePaidAtToLocalDate } from "../dates";
import { Migration } from "./types";

/**
 * Converte valores antigos de `installments.paid_at` gravados como timestamp
 * ISO (contendo "T") para date key local (`YYYY-MM-DD`) no fuso do aparelho.
 * Registros que já são date key ou NULL não mudam.
 */
export const migration004PaidAtLocalDate: Migration = {
  version: 4,
  name: "paid_at_local_date",
  async up(db: SQLite.SQLiteDatabase): Promise<void> {
    const rows = await db.getAllAsync<{ id: string; paid_at: string }>(
      `SELECT id, paid_at
       FROM installments
       WHERE paid_at IS NOT NULL AND instr(paid_at, 'T') > 0`
    );

    for (const row of rows) {
      const normalized = normalizePaidAtToLocalDate(row.paid_at);
      if (normalized !== row.paid_at) {
        await db.runAsync(
          `UPDATE installments
           SET paid_at = ?
           WHERE id = ?`,
          normalized,
          row.id
        );
      }
    }
  },
};
