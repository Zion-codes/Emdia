import { newestPlaintextBackup } from "./migrationRecovery";

describe("newestPlaintextBackup", () => {
  it("seleciona o timestamp numérico mais recente sem confundir arquivos auxiliares", () => {
    expect(
      newestPlaintextBackup("emdia.db", [
        "emdia.db.plain-bak-9",
        "emdia.db.plain-bak-100-wal",
        "emdia.db.plain-bak-20",
        "emdia.db.plain-bak-100",
        "emdia.db.plain-bak-100-shm",
        "outro.db.plain-bak-999",
        "emdia.db.plain-bak-abc",
        "emdia.db.plain-bak-10",
      ])
    ).toBe("emdia.db.plain-bak-100");
  });

  it("retorna null sem arquivo principal correspondente", () => {
    expect(
      newestPlaintextBackup("emdia.db", ["emdia.db.plain-bak-1-wal"])
    ).toBeNull();
  });
});
