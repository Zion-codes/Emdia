import { createInMemorySqliteAdapter } from "./inMemorySqlite";

describe("in-memory SQLite adapter", () => {
  let db: ReturnType<typeof createInMemorySqliteAdapter>;

  beforeEach(() => {
    db = createInMemorySqliteAdapter();
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it("commits successful transactions", async () => {
    await db.execAsync("CREATE TABLE values_table (value INTEGER NOT NULL)");
    await db.withTransactionAsync(async () => {
      await db.runAsync("INSERT INTO values_table VALUES (?)", 42);
    });
    await expect(
      db.getFirstAsync<{ value: number }>("SELECT value FROM values_table")
    ).resolves.toEqual({ value: 42 });
  });

  it("rolls back failed transactions and preserves the original error", async () => {
    await db.execAsync("CREATE TABLE values_table (value INTEGER NOT NULL)");
    const failure = new Error("transaction failed");
    await expect(
      db.withTransactionAsync(async () => {
        await db.runAsync("INSERT INTO values_table VALUES (?)", 42);
        throw failure;
      })
    ).rejects.toBe(failure);
    await expect(
      db.getFirstAsync("SELECT value FROM values_table")
    ).resolves.toBeNull();
  });

  it("enforces foreign keys", async () => {
    await db.execAsync(
      "CREATE TABLE parent (id INTEGER PRIMARY KEY); CREATE TABLE child (parent_id INTEGER REFERENCES parent(id));"
    );
    await expect(
      db.runAsync("INSERT INTO child(parent_id) VALUES (?)", 999)
    ).rejects.toThrow(/FOREIGN KEY constraint failed/);
  });

  it.each([
    ["regular", "regular"],
    ["regular", "exclusive"],
    ["exclusive", "regular"],
    ["exclusive", "exclusive"],
  ] as const)(
    "rejects nested %s/%s transactions before the inner callback",
    async (outer, inner) => {
      let callbackRan = false;
      const runInner = () =>
        inner === "regular"
          ? db.withTransactionAsync(async () => {
              callbackRan = true;
            })
          : db.withExclusiveTransactionAsync(async () => {
              callbackRan = true;
            });
      const runOuter = (task: () => Promise<void>) =>
        outer === "regular"
          ? db.withTransactionAsync(task)
          : db.withExclusiveTransactionAsync(async () => task());

      await expect(runOuter(runInner)).rejects.toThrow(
        "Nested SQLite transactions are not supported"
      );
      expect(callbackRan).toBe(false);
    }
  );

  it("recovers after a transaction error", async () => {
    await db.execAsync("CREATE TABLE values_table (value INTEGER NOT NULL)");
    await expect(
      db.withExclusiveTransactionAsync(async () => {
        await db.runAsync("INSERT INTO values_table VALUES (?)", 1);
        throw new Error("stop");
      })
    ).rejects.toThrow("stop");
    await db.withTransactionAsync(async () => {
      await db.runAsync("INSERT INTO values_table VALUES (?)", 2);
    });
    await expect(
      db.getFirstAsync<{ value: number }>("SELECT value FROM values_table")
    ).resolves.toEqual({ value: 2 });
  });

  it("does not change depth when BEGIN is rejected", async () => {
    await db.execAsync("CREATE TABLE values_table (value INTEGER NOT NULL)");
    await db.execAsync("BEGIN");
    const callback = jest.fn(async () => undefined);
    await expect(db.withTransactionAsync(callback)).rejects.toThrow();
    expect(callback).not.toHaveBeenCalled();
    await db.execAsync("ROLLBACK");
    await db.withTransactionAsync(async () => {
      await db.runAsync("INSERT INTO values_table VALUES (?)", 7);
    });
    await expect(
      db.getFirstAsync<{ value: number }>("SELECT value FROM values_table")
    ).resolves.toEqual({ value: 7 });
  });

  it("normalizes positional, array and named bind arguments", async () => {
    await db.execAsync(
      "CREATE TABLE values_table (id INTEGER PRIMARY KEY, value TEXT NOT NULL)"
    );
    await db.runAsync("INSERT INTO values_table VALUES (?, ?)", 1, "one");
    await db.runAsync("INSERT INTO values_table VALUES (?, ?)", [2, "two"]);
    await db.runAsync("INSERT INTO values_table VALUES ($id, $value)", {
      $id: 3,
      $value: "three",
    });
    await expect(
      db.getAllAsync<{ id: number; value: string }>(
        "SELECT id, value FROM values_table ORDER BY id"
      )
    ).resolves.toEqual([
      { id: 1, value: "one" },
      { id: 2, value: "two" },
      { id: 3, value: "three" },
    ]);
  });
});
