import {
  effectiveCategoryFilterSql,
  effectiveOccurrenceSql,
  resolveEffectiveOccurrenceMetadata,
} from "./effectiveOccurrence";

describe("effectiveOccurrence helpers", () => {
  it("builds SQL expressions for effective name, category, and owner", () => {
    const sql = effectiveOccurrenceSql("inst", "tx");
    expect(sql.name).toBe("COALESCE(inst.override_name, tx.name)");
    expect(sql.categoryId).toBe(
      "CASE WHEN inst.override_category_set = 1 THEN inst.override_category_id ELSE tx.category_id END"
    );
    expect(sql.ownerId).toBe("COALESCE(inst.override_owner_id, tx.owner_id)");

    expect(effectiveCategoryFilterSql("uncategorized", "i", "t")).toEqual({
      clause:
        "(CASE WHEN i.override_category_set = 1 THEN i.override_category_id ELSE t.category_id END) IS NULL",
      params: [],
    });
    expect(effectiveCategoryFilterSql("cat-1", "i", "t")).toEqual({
      clause:
        "(CASE WHEN i.override_category_set = 1 THEN i.override_category_id ELSE t.category_id END) = ?",
      params: ["cat-1"],
    });
  });

  it("resolves effective occurrence metadata in TypeScript including explicit uncategorized", () => {
    const base = {
      name: "Internet",
      categoryId: "cat-1",
      ownerId: "owner-1",
    };

    expect(
      resolveEffectiveOccurrenceMetadata(base, {
        overrideName: null,
        overrideCategoryId: null,
        overrideCategorySet: false,
        overrideOwnerId: null,
      })
    ).toEqual(base);

    expect(
      resolveEffectiveOccurrenceMetadata(base, {
        overrideName: "Internet Fibra",
        overrideCategoryId: null,
        overrideCategorySet: true,
        overrideOwnerId: "owner-2",
      })
    ).toEqual({
      name: "Internet Fibra",
      categoryId: null,
      ownerId: "owner-2",
    });

    expect(
      resolveEffectiveOccurrenceMetadata(base, {
        overrideName: null,
        overrideCategoryId: "cat-2",
        overrideCategorySet: true,
        overrideOwnerId: null,
      })
    ).toEqual({
      name: "Internet",
      categoryId: "cat-2",
      ownerId: "owner-1",
    });
  });
});
