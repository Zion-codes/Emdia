export interface EffectiveOccurrenceSql {
  name: string;
  categoryId: string;
  ownerId: string;
}

export function effectiveOccurrenceSql(
  installmentAlias: string,
  transactionAlias: string
): EffectiveOccurrenceSql {
  return {
    name: `COALESCE(${installmentAlias}.override_name, ${transactionAlias}.name)`,
    categoryId: `CASE WHEN ${installmentAlias}.override_category_set = 1 THEN ${installmentAlias}.override_category_id ELSE ${transactionAlias}.category_id END`,
    ownerId: `COALESCE(${installmentAlias}.override_owner_id, ${transactionAlias}.owner_id)`,
  };
}

export function effectiveCategoryFilterSql(
  categoryId: string,
  installmentAlias: string,
  transactionAlias: string
): { clause: string; params: string[] } {
  const effectiveCategory = effectiveOccurrenceSql(
    installmentAlias,
    transactionAlias
  ).categoryId;

  if (categoryId === "uncategorized") {
    return {
      clause: `(${effectiveCategory}) IS NULL`,
      params: [],
    };
  }

  return {
    clause: `(${effectiveCategory}) = ?`,
    params: [categoryId],
  };
}

export function resolveEffectiveOccurrenceMetadata(
  base: {
    name: string;
    categoryId: string | null;
    ownerId: string;
  },
  override: {
    overrideName: string | null;
    overrideCategoryId: string | null;
    overrideCategorySet: boolean;
    overrideOwnerId: string | null;
  }
): {
  name: string;
  categoryId: string | null;
  ownerId: string;
} {
  return {
    name: override.overrideName ?? base.name,
    categoryId: override.overrideCategorySet
      ? override.overrideCategoryId
      : base.categoryId,
    ownerId: override.overrideOwnerId ?? base.ownerId,
  };
}
