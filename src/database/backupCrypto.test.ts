import {
  BACKUP_APP,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupPayloadV1,
  MAX_BACKUP_FILE_SIZE_BYTES,
} from "./backup";
import {
  BACKUP_PBKDF2_ITERATIONS,
  base64ToBytes,
  bytesToBase64,
  decryptBackupPayload,
  decryptSafetyBackupJson,
  ENCRYPTED_BACKUP_CIPHER,
  ENCRYPTED_BACKUP_FORMAT,
  ENCRYPTED_BACKUP_KDF,
  ENCRYPTED_BACKUP_VERSION,
  encryptBackupJson,
  encryptSafetyBackupJson,
  MIN_BACKUP_PBKDF2_ITERATIONS,
  parseEncryptedBackupEnvelope,
  SAFETY_BACKUP_FORMAT,
  SAFETY_BACKUP_KEY_BYTES,
  SAFETY_BACKUP_VERSION,
} from "./backupCrypto";
import { DatabaseError } from "./errors";

function buildSamplePayload(schemaVersion = 6): BackupPayloadV1 {
  const ts = "2026-03-01T12:00:00.000Z";
  return {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    backupVersion: BACKUP_VERSION,
    schemaVersion,
    exportedAt: ts,
    data: {
      categories: [
        {
          id: "cat-1",
          name: "Alimentação",
          color: "#22C55E",
          icon: "restaurant",
          created_at: ts,
          updated_at: ts,
          deleted_at: null,
        },
      ],
      owners: [
        {
          id: "owner-1",
          name: "Você",
          is_self: 1,
          created_at: ts,
          updated_at: ts,
          deleted_at: null,
        },
      ],
      invoices: [],
      goals: [],
      investments: [],
      app_settings: [],
      category_budgets: [],
      transactions: [],
      installments: [],
      installment_payments: [],
      investment_contributions: [],
    },
  };
}

describe("backupCrypto", () => {
  it("encodes and decodes base64 across padding lengths and rejects invalid input", () => {
    const samples = [
      new Uint8Array([]),
      new Uint8Array([1]),
      new Uint8Array([1, 2]),
      new Uint8Array([1, 2, 3]),
      new Uint8Array([0, 255, 128, 64, 32]),
    ];

    for (const sample of samples) {
      if (sample.length === 0) {
        expect(bytesToBase64(sample)).toBe("");
        continue;
      }
      const encoded = bytesToBase64(sample);
      expect(base64ToBytes(encoded)).toEqual(sample);
    }

    expect(() => base64ToBytes("")).toThrow("Invalid base64 payload");
    expect(() => base64ToBytes("abc")).toThrow("Invalid base64 payload");
    expect(() => base64ToBytes("ab$d")).toThrow("Invalid base64 payload");
  });

  it("performs full round-trip encryption and decryption with 310k PBKDF2-SHA256 + AES-256-GCM", async () => {
    const payload = buildSamplePayload(6);
    const plaintext = JSON.stringify(payload, null, 2);

    const envelope = await encryptBackupJson(plaintext, "senha-segura-123");

    expect(envelope.format).toBe(ENCRYPTED_BACKUP_FORMAT);
    expect(envelope.version).toBe(ENCRYPTED_BACKUP_VERSION);
    expect(envelope.kdf.name).toBe(ENCRYPTED_BACKUP_KDF);
    expect(envelope.kdf.iterations).toBe(BACKUP_PBKDF2_ITERATIONS);
    expect(base64ToBytes(envelope.kdf.salt).length).toBe(16);
    expect(envelope.cipher.name).toBe(ENCRYPTED_BACKUP_CIPHER);
    expect(base64ToBytes(envelope.cipher.nonce).length).toBe(12);

    const serialized = JSON.stringify(envelope);
    const parsedEnvelope = parseEncryptedBackupEnvelope(serialized);
    expect(parsedEnvelope).toEqual(envelope);

    const decrypted = await decryptBackupPayload(
      parsedEnvelope!,
      "senha-segura-123"
    );
    expect(decrypted).toEqual(payload);
  });

  it("rejects wrong password and tampered ciphertext, nonce, or salt with exact error message", async () => {
    const plaintext = JSON.stringify(buildSamplePayload(6));
    const envelope = await encryptBackupJson(
      plaintext,
      "senha-correta-99",
      MIN_BACKUP_PBKDF2_ITERATIONS
    );

    await expect(
      decryptBackupPayload(envelope, "senha-errada-99")
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Senha incorreta ou arquivo corrompido",
    });

    const cipherBytes = base64ToBytes(envelope.ciphertext);
    cipherBytes[0] ^= 0xff;
    const tamperedCipher: typeof envelope = {
      ...envelope,
      ciphertext: bytesToBase64(cipherBytes),
    };

    await expect(
      decryptBackupPayload(tamperedCipher, "senha-correta-99")
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Senha incorreta ou arquivo corrompido",
    });

    const nonceBytes = base64ToBytes(envelope.cipher.nonce);
    nonceBytes[0] ^= 0x01;
    await expect(
      decryptBackupPayload(
        {
          ...envelope,
          cipher: { ...envelope.cipher, nonce: bytesToBase64(nonceBytes) },
        },
        "senha-correta-99"
      )
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Senha incorreta ou arquivo corrompido",
    });
  });

  it("returns null for unencrypted backups and migrates older schemas after decryption", async () => {
    const legacyPayload = buildSamplePayload(1);
    const legacyJson = JSON.stringify(legacyPayload);
    expect(parseEncryptedBackupEnvelope(legacyJson)).toBeNull();

    const envelope = await encryptBackupJson(
      legacyJson,
      "minha-senha-antiga",
      MIN_BACKUP_PBKDF2_ITERATIONS
    );
    const decrypted = await decryptBackupPayload(
      envelope,
      "minha-senha-antiga"
    );
    expect(decrypted.schemaVersion).toBe(6);
  });

  it("validates encryption options, envelope structure, size limits, and empty decrypt password", async () => {
    await expect(encryptBackupJson("{}", "curta")).rejects.toThrow(
      DatabaseError
    );
    await expect(
      encryptBackupJson("{}", "senha-valida-1", 1000)
    ).rejects.toThrow("Parâmetro de derivação PBKDF2 inválido.");

    expect(() => parseEncryptedBackupEnvelope("   ")).toThrow(
      "O arquivo de backup está vazio."
    );
    expect(() =>
      parseEncryptedBackupEnvelope("a".repeat(MAX_BACKUP_FILE_SIZE_BYTES + 1))
    ).toThrow(
      "O arquivo de backup excede o tamanho máximo permitido de 20 MB."
    );
    expect(() => parseEncryptedBackupEnvelope("{bad")).toThrow(
      "O arquivo de backup não contém um JSON válido."
    );
    expect(() => parseEncryptedBackupEnvelope("[]")).toThrow(
      "Estrutura de backup inválida."
    );

    const base = {
      format: ENCRYPTED_BACKUP_FORMAT,
      version: 1,
      kdf: {
        name: ENCRYPTED_BACKUP_KDF,
        iterations: MIN_BACKUP_PBKDF2_ITERATIONS,
        salt: bytesToBase64(new Uint8Array(16).fill(1)),
      },
      cipher: {
        name: ENCRYPTED_BACKUP_CIPHER,
        nonce: bytesToBase64(new Uint8Array(12).fill(2)),
      },
      ciphertext: bytesToBase64(new Uint8Array(24).fill(3)),
    };

    expect(() =>
      parseEncryptedBackupEnvelope(JSON.stringify({ ...base, version: 2 }))
    ).toThrow("Versão de arquivo de backup criptografado não suportada.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({ ...base, kdf: { ...base.kdf, name: "ARGON2" } })
      )
    ).toThrow("Algoritmo KDF do backup criptografado não suportado.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({ ...base, kdf: { ...base.kdf, iterations: 1000 } })
      )
    ).toThrow("Número de iterações PBKDF2 inválido no backup.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({ ...base, kdf: { ...base.kdf, salt: 123 } })
      )
    ).toThrow("Campo inválido no backup criptografado: kdf.salt.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({ ...base, kdf: { ...base.kdf, salt: "$$$" } })
      )
    ).toThrow("Campo inválido no backup criptografado: kdf.salt.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({
          ...base,
          kdf: {
            ...base.kdf,
            salt: bytesToBase64(new Uint8Array(8).fill(1)),
          },
        })
      )
    ).toThrow("Tamanho inválido no backup criptografado: kdf.salt.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({ ...base, cipher: { ...base.cipher, name: "CBC" } })
      )
    ).toThrow("Cifra do backup criptografado não suportada.");

    expect(() =>
      parseEncryptedBackupEnvelope(JSON.stringify({ ...base, ciphertext: 42 }))
    ).toThrow("Dados criptografados ausentes ou inválidos.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({ ...base, ciphertext: "not*base64" })
      )
    ).toThrow("Dados criptografados inválidos.");

    expect(() =>
      parseEncryptedBackupEnvelope(
        JSON.stringify({
          ...base,
          ciphertext: bytesToBase64(new Uint8Array(8)),
        })
      )
    ).toThrow("Dados criptografados incompletos ou corrompidos.");

    await expect(decryptBackupPayload(base as never, "")).rejects.toThrow(
      "Informe a senha do backup."
    );
  });
});

describe("safety backup encryption", () => {
  const key = new Uint8Array(SAFETY_BACKUP_KEY_BYTES).fill(7);
  const plaintext = JSON.stringify({ app: "emdia", secret: "Maria" });

  function encryptedEnvelope(): Record<string, unknown> {
    return JSON.parse(
      JSON.stringify(encryptSafetyBackupJson(plaintext, key))
    ) as Record<string, unknown>;
  }

  function expectSafetyValidationError(raw: string): void {
    const error = (() => {
      try {
        decryptSafetyBackupJson(raw, key);
        return null;
      } catch (failure) {
        return failure;
      }
    })();
    expect(error).toBeInstanceOf(DatabaseError);
    expect(error).toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Cópia de segurança inválida ou corrompida.",
    });
  }

  it("should encrypt with AES-256-GCM without exposing the plaintext and decrypt back", () => {
    const envelope = encryptSafetyBackupJson(plaintext, key);

    expect(envelope).toEqual({
      format: SAFETY_BACKUP_FORMAT,
      version: SAFETY_BACKUP_VERSION,
      cipher: { name: ENCRYPTED_BACKUP_CIPHER, nonce: expect.any(String) },
      ciphertext: expect.any(String),
    });
    expect(base64ToBytes(envelope.cipher.nonce)).toHaveLength(12);
    const serialized = JSON.stringify(envelope);
    expect(serialized).not.toContain("Maria");
    expect(serialized).not.toContain('"app"');
    expect(decryptSafetyBackupJson(serialized, key)).toBe(plaintext);
  });

  it("should reject decryption with a different key", () => {
    const serialized = JSON.stringify(encryptSafetyBackupJson(plaintext, key));
    const otherKey = new Uint8Array(SAFETY_BACKUP_KEY_BYTES).fill(9);

    expect(() => decryptSafetyBackupJson(serialized, otherKey)).toThrow(
      "Cópia de segurança inválida ou corrompida."
    );
  });

  it.each<[string, (envelope: Record<string, unknown>) => unknown]>([
    ["invalid JSON", () => "{"],
    ["non-object", () => [1]],
    ["wrong format", (envelope) => ({ ...envelope, format: "other" })],
    ["wrong version", (envelope) => ({ ...envelope, version: 2 })],
    ["missing cipher", (envelope) => ({ ...envelope, cipher: null })],
    [
      "wrong cipher",
      (envelope) => ({
        ...envelope,
        cipher: {
          name: "AES-128-CBC",
          nonce: bytesToBase64(new Uint8Array(12)),
        },
      }),
    ],
    [
      "short nonce",
      (envelope) => ({
        ...envelope,
        cipher: {
          name: ENCRYPTED_BACKUP_CIPHER,
          nonce: bytesToBase64(new Uint8Array(8)),
        },
      }),
    ],
    [
      "non-string nonce",
      (envelope) => ({
        ...envelope,
        cipher: { name: ENCRYPTED_BACKUP_CIPHER, nonce: 12 },
      }),
    ],
    ["non-string ciphertext", (envelope) => ({ ...envelope, ciphertext: 1 })],
    ["invalid ciphertext", (envelope) => ({ ...envelope, ciphertext: "@@" })],
  ])("should reject %s", (_case, mutate) => {
    const mutated = mutate(encryptedEnvelope());
    expectSafetyValidationError(
      typeof mutated === "string" ? mutated : JSON.stringify(mutated)
    );
  });
});
