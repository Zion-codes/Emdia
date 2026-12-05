interface NodeCryptoHash {
  update(data: string): NodeCryptoHash;
  digest(encoding: "hex"): string;
}

interface NodeCrypto {
  createHash(algorithm: "md5"): NodeCryptoHash;
}

const { createHash } = jest.requireActual<NodeCrypto>("crypto");

const mockKvStore = new Map<string, string>();
const mockSecureStore = new Map<string, string>();
const mockFileContents = new Map<string, string>();
const mockCreatedDirectories = new Set<string>();

function mockByteLength(content: string): number {
  return new TextEncoder().encode(content).length;
}

function joinMockUri(...parts: (string | { uri: string })[]): string {
  const segments = parts.map((part) =>
    typeof part === "string" ? part : part.uri
  );
  return segments
    .map((segment, index) => {
      if (index === 0) {
        return segment.replace(/\/+$/, "");
      }
      return segment.replace(/^\/+|\/+$/g, "");
    })
    .filter((segment) => segment.length > 0)
    .join("/");
}

class MockDirectory {
  uri: string;

  constructor(...uris: (string | { uri: string })[]) {
    this.uri = joinMockUri(...uris);
  }

  get exists(): boolean {
    return (
      mockCreatedDirectories.has(this.uri) ||
      [...mockFileContents.keys()].some((uri) => uri.startsWith(`${this.uri}/`))
    );
  }

  create = jest.fn((): void => {
    mockCreatedDirectories.add(this.uri);
  });

  delete(): void {
    const prefix = `${this.uri}/`;
    for (const uri of [...mockFileContents.keys()]) {
      if (uri.startsWith(prefix)) {
        mockFileContents.delete(uri);
      }
    }
    mockCreatedDirectories.delete(this.uri);
  }

  list = jest.fn((): MockFile[] => {
    const prefix = `${this.uri}/`;
    const files: MockFile[] = [];
    for (const uri of mockFileContents.keys()) {
      if (uri.startsWith(prefix)) {
        files.push(new MockFile(uri));
      }
    }
    return files;
  });
}

class MockFile {
  uri: string;

  constructor(...uris: (string | { uri: string })[]) {
    this.uri = joinMockUri(...uris);
  }

  get name(): string {
    return this.uri.split("/").pop() ?? "";
  }

  get size(): number {
    const content = mockFileContents.get(this.uri);
    return content ? mockByteLength(content) : 0;
  }

  get exists(): boolean {
    return mockFileContents.has(this.uri);
  }

  info(options?: { md5?: boolean }): {
    exists: boolean;
    size?: number;
    md5?: string;
  } {
    const content = mockFileContents.get(this.uri);
    if (content === undefined) {
      return { exists: false };
    }
    const md5 = options?.md5
      ? createHash("md5").update(content).digest("hex")
      : undefined;
    return { exists: true, size: mockByteLength(content), md5 };
  }

  create(): void {
    if (!mockFileContents.has(this.uri)) {
      mockFileContents.set(this.uri, "");
    }
  }

  write = jest.fn((content: string): void => {
    mockFileContents.set(this.uri, content);
  });

  text = jest.fn(async (): Promise<string> => {
    const content = mockFileContents.get(this.uri);
    if (content === undefined) {
      throw new Error(`File not found: ${this.uri}`);
    }
    return content;
  });

  delete(): void {
    mockFileContents.delete(this.uri);
  }

  copySync(destination: MockFile, options?: { overwrite?: boolean }): void {
    const content = mockFileContents.get(this.uri);
    if (content === undefined) throw new Error("Source not found");
    if (mockFileContents.has(destination.uri) && !options?.overwrite)
      throw new Error("Destination exists");
    mockFileContents.set(destination.uri, content);
  }

  moveSync(
    destination: MockFile | MockDirectory,
    options?: { overwrite?: boolean }
  ): void {
    const content = mockFileContents.get(this.uri);
    if (content === undefined) {
      throw new Error(`File not found: ${this.uri}`);
    }
    const targetUri =
      destination instanceof MockDirectory
        ? joinMockUri(destination.uri, this.name)
        : destination.uri;
    if (mockFileContents.has(targetUri) && !options?.overwrite) {
      throw new Error(`Destination already exists: ${targetUri}`);
    }
    mockFileContents.delete(this.uri);
    mockFileContents.set(targetUri, content);
    this.uri = targetUri;
  }
}

jest.mock("expo-file-system", () => ({
  Paths: {
    cache: new MockDirectory("file:///cache"),
    document: new MockDirectory("file:///documents"),
  },
  Directory: MockDirectory,
  File: MockFile,
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn(async () => true),
  shareAsync: jest.fn(async () => undefined),
}));

jest.mock("expo-crypto", () => ({
  randomUUID: jest.fn(() => globalThis.crypto.randomUUID()),
  getRandomBytes: jest.fn((byteCount: number) =>
    globalThis.crypto.getRandomValues(new Uint8Array(byteCount))
  ),
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(
    async (key: string) => mockSecureStore.get(key) ?? null
  ),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStore.delete(key);
  }),
}));

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: true,
    assets: null,
  })),
}));

jest.mock(
  "react-native-safe-area-context",
  () => jest.requireActual("react-native-safe-area-context/jest/mock").default
);

jest.mock("expo-sqlite", () => ({
  defaultDatabaseDirectory: "/documents/SQLite",
  openDatabaseAsync: jest.fn(async () => {
    throw new Error(
      "SQLite não configurado no teste: use createTestDatabase() ou configure um mock explícito de openDatabaseAsync"
    );
  }),
}));

jest.mock("expo-sqlite/kv-store", () => ({
  __esModule: true,
  default: {
    getItemAsync: jest.fn(async (key: string) => mockKvStore.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      mockKvStore.set(key, value);
    }),
    removeItemAsync: jest.fn(async (key: string) => mockKvStore.delete(key)),
    clearAsync: jest.fn(async () => {
      mockKvStore.clear();
      return true;
    }),
  },
}));

jest.mock("expo-local-authentication", () => ({
  AuthenticationType: {
    FINGERPRINT: 1,
    FACIAL_RECOGNITION: 2,
    IRIS: 3,
  },
  SecurityLevel: {
    NONE: 0,
    SECRET: 1,
    BIOMETRIC_WEAK: 2,
    BIOMETRIC_STRONG: 3,
  },
  getEnrolledLevelAsync: jest.fn(async () => 3),
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  authenticateAsync: jest.fn(async () => ({ success: true })),
  supportedAuthenticationTypesAsync: jest.fn(async () => [1]),
}));

jest.mock("expo-screen-capture", () => ({
  preventScreenCaptureAsync: jest.fn(async () => undefined),
  allowScreenCaptureAsync: jest.fn(async () => undefined),
}));

jest.mock("@react-native-community/datetimepicker", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    __esModule: true,
    default: function MockDateTimePicker(props: Record<string, unknown>) {
      return React.createElement(View, {
        testID: "native-date-time-picker",
        ...props,
      });
    },
  };
});

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true });
});

afterEach(() => {
  mockKvStore.clear();
  mockSecureStore.clear();
  mockFileContents.clear();
  mockCreatedDirectories.clear();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.clearAllMocks();
});
