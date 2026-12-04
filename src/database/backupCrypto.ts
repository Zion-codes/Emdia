import { gcm } from "@noble/ciphers/aes.js";
import { bytesToUtf8, utf8ToBytes } from "@noble/ciphers/utils.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import * as Crypto from "expo-crypto";
import {
  type BackupPayloadV1,
  getUtf8ByteLength,
  MAX_BACKUP_FILE_SIZE_BYTES,
  parseAndValidateBackup,
} from "./backup";
import { DatabaseError } from "./errors";

export const ENCRYPTED_BACKUP_FORMAT = "emdia-backup-encrypted" as const;
export const ENCRYPTED_BACKUP_VERSION = 1 as const;
export const ENCRYPTED_BACKUP_KDF = "PBKDF2-SHA256" as const;
export const ENCRYPTED_BACKUP_CIPHER = "AES-256-GCM" as const;

// Padrão OWASP para PBKDF2-HMAC-SHA256 (310.000 iterações) com yield periódico
// via pbkdf2Async para manter o indicador de progresso responsivo na UI.
export const BACKUP_PBKDF2_ITERATIONS = 310_000;
export const MIN_BACKUP_PBKDF2_ITERATIONS = 100_000;
export const MAX_BACKUP_PBKDF2_ITERATIONS = 1_000_000;
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_NONCE_BYTES = 12;
export const BACKUP_MIN_PASSWORD_LENGTH = 8;

const PBKDF2_ASYNC_TICK_MS = 16;
const AES_KEY_BYTES = 32;
const GCM_TAG_BYTES = 16;
const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

const BASE64_LOOKUP = ((): Int16Array => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

export interface EncryptedBackupEnvelopeV1 {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: typeof ENCRYPTED_BACKUP_VERSION;
  kdf: {
    name: typeof ENCRYPTED_BACKUP_KDF;
    iterations: number;
    salt: string;
  };
  cipher: {
    name: typeof ENCRYPTED_BACKUP_CIPHER;
    nonce: string;
  };
  ciphertext: string;
}

function validationError(message: string): never {
  throw new DatabaseError("VALIDATION_ERROR", message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;

    chunks.push(
      BASE64_ALPHABET[(triplet >> 18) & 0x3f],
      BASE64_ALPHABET[(triplet >> 12) & 0x3f],
      hasB1 ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : "=",
      hasB2 ? BASE64_ALPHABET[triplet & 0x3f] : "="
    );
  }
  return chunks.join("");
}

export function base64ToBytes(base64: string): Uint8Array {
  if (
    typeof base64 !== "string" ||
    base64.length === 0 ||
    base64.length % 4 !== 0 ||
    !BASE64_REGEX.test(base64)
  ) {
    throw new Error("Invalid base64 payload");
  }

  let padding = 0;
  if (base64.endsWith("==")) {
    padding = 2;
  } else if (base64.endsWith("=")) {
    padding = 1;
  }

  const outputLength = (base64.length / 4) * 3 - padding;
  const output = new Uint8Array(outputLength);
  let outIndex = 0;

  for (let i = 0; i < base64.length; i += 4) {
    const c0 = BASE64_LOOKUP[base64.charCodeAt(i)];
    const c1 = BASE64_LOOKUP[base64.charCodeAt(i + 1)];
    const char2 = base64.charCodeAt(i + 2);
    const char3 = base64.charCodeAt(i + 3);
    const c2 = char2 === 61 ? 0 : BASE64_LOOKUP[char2];
    const c3 = char3 === 61 ? 0 : BASE64_LOOKUP[char3];

    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    output[outIndex] = (triplet >> 16) & 0xff;
    outIndex += 1;
    if (outIndex < outputLength) {
      output[outIndex] = (triplet >> 8) & 0xff;
      outIndex += 1;
    }
    if (outIndex < outputLength) {
      output[outIndex] = triplet & 0xff;
      outIndex += 1;
    }
  }

  return output;
}

function decodeExactLengthBase64(
  value: unknown,
  expectedLength: number,
  field: string
): Uint8Array {
  if (typeof value !== "string") {
    validationError(`Campo inválido no backup criptografado: ${field}.`);
  }
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(value);
  } catch {
    validationError(`Campo inválido no backup criptografado: ${field}.`);
  }
  if (bytes.length !== expectedLength) {
    validationError(`Tamanho inválido no backup criptografado: ${field}.`);
  }
  return bytes;
}

export async function encryptBackupJson(
  plaintextJson: string,
  password: string,
  iterations: number = BACKUP_PBKDF2_ITERATIONS
): Promise<EncryptedBackupEnvelopeV1> {
  if (
    typeof password !== "string" ||
    password.length < BACKUP_MIN_PASSWORD_LENGTH
  ) {
    validationError(
      `A senha deve ter pelo menos ${BACKUP_MIN_PASSWORD_LENGTH} caracteres.`
    );
  }
  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_BACKUP_PBKDF2_ITERATIONS ||
    iterations > MAX_BACKUP_PBKDF2_ITERATIONS
  ) {
    validationError("Parâmetro de derivação PBKDF2 inválido.");
  }

  const salt = Crypto.getRandomBytes(BACKUP_SALT_BYTES);
  const nonce = Crypto.getRandomBytes(BACKUP_NONCE_BYTES);
  const key = await pbkdf2Async(sha256, utf8ToBytes(password), salt, {
    dkLen: AES_KEY_BYTES,
    c: iterations,
    asyncTick: PBKDF2_ASYNC_TICK_MS,
  });

  try {
    const ciphertext = gcm(key, nonce).encrypt(utf8ToBytes(plaintextJson));
    return {
      format: ENCRYPTED_BACKUP_FORMAT,
      version: ENCRYPTED_BACKUP_VERSION,
      kdf: {
        name: ENCRYPTED_BACKUP_KDF,
        iterations,
        salt: bytesToBase64(salt),
      },
      cipher: {
        name: ENCRYPTED_BACKUP_CIPHER,
        nonce: bytesToBase64(nonce),
      },
      ciphertext: bytesToBase64(ciphertext),
    };
  } finally {
    key.fill(0);
  }
}

export function parseEncryptedBackupEnvelope(
  rawJson: string
): EncryptedBackupEnvelopeV1 | null {
  if (typeof rawJson !== "string" || rawJson.trim().length === 0) {
    validationError("O arquivo de backup está vazio.");
  }

  if (getUtf8ByteLength(rawJson) > MAX_BACKUP_FILE_SIZE_BYTES) {
    validationError(
      "O arquivo de backup excede o tamanho máximo permitido de 20 MB."
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    validationError("O arquivo de backup não contém um JSON válido.");
  }

  if (!isRecord(parsed)) {
    validationError("Estrutura de backup inválida.");
  }

  if (parsed.format !== ENCRYPTED_BACKUP_FORMAT) {
    return null;
  }

  if (parsed.version !== ENCRYPTED_BACKUP_VERSION) {
    validationError("Versão de arquivo de backup criptografado não suportada.");
  }

  if (!isRecord(parsed.kdf) || parsed.kdf.name !== ENCRYPTED_BACKUP_KDF) {
    validationError("Algoritmo KDF do backup criptografado não suportado.");
  }

  const iterations = parsed.kdf.iterations;
  if (
    typeof iterations !== "number" ||
    !Number.isInteger(iterations) ||
    iterations < MIN_BACKUP_PBKDF2_ITERATIONS ||
    iterations > MAX_BACKUP_PBKDF2_ITERATIONS
  ) {
    validationError("Número de iterações PBKDF2 inválido no backup.");
  }

  decodeExactLengthBase64(parsed.kdf.salt, BACKUP_SALT_BYTES, "kdf.salt");

  if (
    !isRecord(parsed.cipher) ||
    parsed.cipher.name !== ENCRYPTED_BACKUP_CIPHER
  ) {
    validationError("Cifra do backup criptografado não suportada.");
  }

  decodeExactLengthBase64(
    parsed.cipher.nonce,
    BACKUP_NONCE_BYTES,
    "cipher.nonce"
  );

  if (typeof parsed.ciphertext !== "string") {
    validationError("Dados criptografados ausentes ou inválidos.");
  }

  let cipherBytes: Uint8Array;
  try {
    cipherBytes = base64ToBytes(parsed.ciphertext);
  } catch {
    validationError("Dados criptografados inválidos.");
  }
  if (cipherBytes.length < GCM_TAG_BYTES) {
    validationError("Dados criptografados incompletos ou corrompidos.");
  }

  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    kdf: {
      name: ENCRYPTED_BACKUP_KDF,
      iterations,
      salt: parsed.kdf.salt as string,
    },
    cipher: {
      name: ENCRYPTED_BACKUP_CIPHER,
      nonce: parsed.cipher.nonce as string,
    },
    ciphertext: parsed.ciphertext,
  };
}

export async function decryptBackupPayload(
  envelope: EncryptedBackupEnvelopeV1,
  password: string,
  maxSupportedSchemaVersion?: number
): Promise<BackupPayloadV1> {
  if (typeof password !== "string" || password.length === 0) {
    validationError("Informe a senha do backup.");
  }

  const salt = base64ToBytes(envelope.kdf.salt);
  const nonce = base64ToBytes(envelope.cipher.nonce);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  const key = await pbkdf2Async(sha256, utf8ToBytes(password), salt, {
    dkLen: AES_KEY_BYTES,
    c: envelope.kdf.iterations,
    asyncTick: PBKDF2_ASYNC_TICK_MS,
  });

  let plaintextJson: string;
  try {
    const plaintextBytes = gcm(key, nonce).decrypt(ciphertext);
    plaintextJson = bytesToUtf8(plaintextBytes);
  } catch {
    validationError("Senha incorreta ou arquivo corrompido");
  } finally {
    key.fill(0);
  }

  return parseAndValidateBackup(plaintextJson, maxSupportedSchemaVersion);
}

export const SAFETY_BACKUP_FORMAT = "emdia-safety-backup-encrypted" as const;
export const SAFETY_BACKUP_VERSION = 1 as const;
export const SAFETY_BACKUP_KEY_BYTES = AES_KEY_BYTES;

const INVALID_SAFETY_BACKUP_MESSAGE =
  "Cópia de segurança inválida ou corrompida.";

export interface SafetyBackupEnvelopeV1 {
  format: typeof SAFETY_BACKUP_FORMAT;
  version: typeof SAFETY_BACKUP_VERSION;
  cipher: {
    name: typeof ENCRYPTED_BACKUP_CIPHER;
    nonce: string;
  };
  ciphertext: string;
}

export function encryptSafetyBackupJson(
  plaintextJson: string,
  key: Uint8Array
): SafetyBackupEnvelopeV1 {
  const nonce = Crypto.getRandomBytes(BACKUP_NONCE_BYTES);
  const ciphertext = gcm(key, nonce).encrypt(utf8ToBytes(plaintextJson));
  return {
    format: SAFETY_BACKUP_FORMAT,
    version: SAFETY_BACKUP_VERSION,
    cipher: {
      name: ENCRYPTED_BACKUP_CIPHER,
      nonce: bytesToBase64(nonce),
    },
    ciphertext: bytesToBase64(ciphertext),
  };
}

interface SafetyCipherFields {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

function invalidSafetyBackup(): never {
  validationError(INVALID_SAFETY_BACKUP_MESSAGE);
}

function decodeSafetyBase64(value: unknown): Uint8Array {
  if (typeof value !== "string") {
    invalidSafetyBackup();
  }
  try {
    return base64ToBytes(value);
  } catch {
    invalidSafetyBackup();
  }
}

function readSafetyCipherFields(rawJson: string): SafetyCipherFields {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    invalidSafetyBackup();
  }
  if (
    !isRecord(parsed) ||
    parsed.format !== SAFETY_BACKUP_FORMAT ||
    parsed.version !== SAFETY_BACKUP_VERSION ||
    !isRecord(parsed.cipher) ||
    parsed.cipher.name !== ENCRYPTED_BACKUP_CIPHER
  ) {
    invalidSafetyBackup();
  }
  const nonce = decodeSafetyBase64(parsed.cipher.nonce);
  if (nonce.length !== BACKUP_NONCE_BYTES) {
    invalidSafetyBackup();
  }
  return { nonce, ciphertext: decodeSafetyBase64(parsed.ciphertext) };
}

export function decryptSafetyBackupJson(
  rawJson: string,
  key: Uint8Array
): string {
  const fields = readSafetyCipherFields(rawJson);
  try {
    return bytesToUtf8(gcm(key, fields.nonce).decrypt(fields.ciphertext));
  } catch {
    invalidSafetyBackup();
  }
}
