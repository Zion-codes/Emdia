import * as SQLite from "expo-sqlite";
import Store from "expo-sqlite/kv-store";

describe("test SQLite and key-value setup", () => {
  it("requires tests to configure a database explicitly", async () => {
    await expect(SQLite.openDatabaseAsync("test.db")).rejects.toThrow(
      "SQLite não configurado no teste: use createTestDatabase() ou configure um mock explícito de openDatabaseAsync"
    );
  });

  it("preserves the key-value store behavior", async () => {
    await Store.setItemAsync("contract", "preserved");
    await expect(Store.getItemAsync("contract")).resolves.toBe("preserved");
    await Store.removeItemAsync("contract");
    await expect(Store.getItemAsync("contract")).resolves.toBeNull();
  });
});
