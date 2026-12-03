import * as SQLite from "expo-sqlite";
import { Migration } from "./types";

const ADD_OVERRIDES_AND_TEMPLATE_SQL = `
ALTER TABLE installments ADD COLUMN override_name TEXT;
ALTER TABLE installments ADD COLUMN override_category_id TEXT REFERENCES categories(id) ON DELETE SET NULL;
ALTER TABLE installments ADD COLUMN override_category_set INTEGER NOT NULL DEFAULT 0 CHECK (override_category_set IN (0, 1));
ALTER TABLE installments ADD COLUMN override_owner_id TEXT REFERENCES owners(id) ON DELETE RESTRICT;

ALTER TABLE transactions ADD COLUMN template_amount INTEGER CHECK (template_amount IS NULL OR template_amount > 0);

CREATE INDEX IF NOT EXISTS idx_installments_override_category_id
  ON installments(override_category_id);

CREATE INDEX IF NOT EXISTS idx_installments_override_owner_id
  ON installments(override_owner_id);

UPDATE transactions
SET template_amount = COALESCE(
  (
    SELECT i.amount
    FROM installments i
    WHERE i.transaction_id = transactions.id
      AND i.deleted_at IS NULL
    ORDER BY i.number DESC
    LIMIT 1
  ),
  amount
)
WHERE recurrence = 1;
`;

/**
 * Adiciona overrides por ocorrência em `installments` e `template_amount` em
 * `transactions` (preenchido com o valor da última parcela materializada de
 * cada recorrente).
 */
export const migration006RecurrenceOverridesAndTemplate: Migration = {
  version: 6,
  name: "recurrence_overrides_and_template",
  async up(db: SQLite.SQLiteDatabase): Promise<void> {
    await db.execAsync(ADD_OVERRIDES_AND_TEMPLATE_SQL);
  },
};
