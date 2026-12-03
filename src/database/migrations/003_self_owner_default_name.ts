import * as SQLite from "expo-sqlite";
import { DEFAULT_SELF_OWNER_NAME, LEGACY_SELF_OWNER_NAME } from "../seed";
import { Migration } from "./types";

/**
 * Renomeia o responsável próprio de "EU" (nome antigo do seed) para "Você".
 * Só muda quando o nome atual é exatamente "EU": nomes personalizados ficam.
 */
export const migration003SelfOwnerDefaultName: Migration = {
  version: 3,
  name: "self_owner_default_name",
  async up(db: SQLite.SQLiteDatabase): Promise<void> {
    await db.runAsync(
      `UPDATE owners
       SET name = ?
       WHERE is_self = 1 AND deleted_at IS NULL AND name = ?`,
      DEFAULT_SELF_OWNER_NAME,
      LEGACY_SELF_OWNER_NAME
    );
  },
};
