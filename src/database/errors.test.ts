import {
  DatabaseError,
  DatabaseRecoveryError,
  isDatabaseError,
  isDatabaseRecoveryError,
} from "./errors";

describe("DatabaseError", () => {
  it("creates an error with code, message, name, and optional data", () => {
    const error = new DatabaseError("NOT_FOUND", "Registro não encontrado.");

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error.name).toBe("DatabaseError");
    expect(error.code).toBe("NOT_FOUND");
    expect(error.message).toBe("Registro não encontrado.");
    expect(error.data).toBeUndefined();

    const conflict = new DatabaseError("CONFLICT", "Saldo alterado.", {
      currentPendingAmount: 150,
    });
    expect(conflict.code).toBe("CONFLICT");
    expect(conflict.data).toEqual({ currentPendingAmount: 150 });
  });

  it("identifies DatabaseError instances with isDatabaseError", () => {
    expect(isDatabaseError(new DatabaseError("CONFLICT", "Conflito."))).toBe(
      true
    );
    expect(
      isDatabaseError(new DatabaseError("VALIDATION_ERROR", "Inválido."))
    ).toBe(true);
    expect(isDatabaseError(new DatabaseError("FORBIDDEN", "Proibido."))).toBe(
      true
    );
    expect(isDatabaseError(new Error("generic"))).toBe(false);
    expect(isDatabaseError("not an error")).toBe(false);
    expect(isDatabaseError(null)).toBe(false);
  });
});

describe("DatabaseRecoveryError", () => {
  it("creates an error with code, message, and name", () => {
    const error = new DatabaseRecoveryError(
      "RECOVERY_PENDING",
      "Há um backup de migração aguardando recuperação."
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(DatabaseRecoveryError);
    expect(error.name).toBe("DatabaseRecoveryError");
    expect(error.code).toBe("RECOVERY_PENDING");
    expect(error.message).toBe(
      "Há um backup de migração aguardando recuperação."
    );
    expect(error.cause).toBeUndefined();
    expect(Object.hasOwn(error, "cause")).toBe(false);
  });

  it("preserves the original failure as cause", () => {
    const original = new Error("file is not a database");
    const error = new DatabaseRecoveryError(
      "RECOVERY_PENDING",
      "Recuperação pendente.",
      original
    );

    expect(error.cause).toBe(original);
    expect(error.code).toBe("RECOVERY_PENDING");
  });

  it("identifies DatabaseRecoveryError instances with isDatabaseRecoveryError", () => {
    expect(
      isDatabaseRecoveryError(
        new DatabaseRecoveryError("BACKUP_UNAVAILABLE", "Indisponível.")
      )
    ).toBe(true);
    expect(isDatabaseRecoveryError(new DatabaseError("CONFLICT", "x"))).toBe(
      false
    );
    expect(isDatabaseRecoveryError(new Error("generic"))).toBe(false);
    expect(isDatabaseRecoveryError(null)).toBe(false);
    expect(
      isDatabaseError(new DatabaseRecoveryError("RECOVERY_PENDING", "x"))
    ).toBe(false);
  });
});
