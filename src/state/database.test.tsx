import {
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as SQLite from "expo-sqlite";
import { type JSX } from "react";
import { Text } from "react-native";
import { openDatabase } from "../database";
import { consumeUnreadableDatabaseNotice } from "../database/client";
import { resetLocalData } from "../shared/resetLocalData";
import { DatabaseProvider, useDatabase } from "./database";

jest.mock("../database", () => ({
  openDatabase: jest.fn(),
}));
jest.mock("../database/client", () => ({
  consumeUnreadableDatabaseNotice: jest.fn(() => false),
}));
jest.mock("../shared/resetLocalData", () => ({
  resetLocalData: jest.fn(async () => undefined),
}));

const mockResetLocalData = jest.mocked(resetLocalData);

const mockOpenDatabase = jest.mocked(openDatabase);
const mockConsumeUnreadableNotice = jest.mocked(
  consumeUnreadableDatabaseNotice
);

function Consumer(): JSX.Element {
  const db = useDatabase();
  return <Text testID="db-ready">{typeof db.execAsync}</Text>;
}

describe("DatabaseProvider", () => {
  beforeEach(() => {
    mockConsumeUnreadableNotice.mockReturnValue(false);
  });

  it("renders null while loading and renders children when database is ready", async () => {
    let resolveDb!: (db: SQLite.SQLiteDatabase) => void;
    const pendingDb = new Promise<SQLite.SQLiteDatabase>((resolve) => {
      resolveDb = resolve;
    });

    mockOpenDatabase.mockReturnValueOnce(pendingDb);

    await render(
      <DatabaseProvider>
        <Consumer />
      </DatabaseProvider>
    );

    expect(screen.queryByTestId("db-ready")).toBeNull();

    resolveDb({
      execAsync: jest.fn(),
    } as unknown as SQLite.SQLiteDatabase);

    await waitFor(() => {
      expect(screen.getByTestId("db-ready").props.children).toBe("function");
    });
    expect(screen.queryByTestId("unreadable-db-modal")).toBeNull();
  });

  it("shows unreadable database recovery modal once and allows dismissing it", async () => {
    mockConsumeUnreadableNotice.mockReturnValueOnce(true);
    mockOpenDatabase.mockResolvedValueOnce({
      execAsync: jest.fn(),
    } as unknown as SQLite.SQLiteDatabase);

    await render(
      <DatabaseProvider>
        <Consumer />
      </DatabaseProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("unreadable-db-modal")).toBeTruthy();
      expect(screen.getByTestId("unreadable-db-message")).toHaveTextContent(
        "Não foi possível abrir os dados deste aparelho. Se você tem um backup exportado, restaure em Ajustes > Backup."
      );
    });

    await fireEvent.press(screen.getByTestId("unreadable-db-dismiss-button"));
    await waitFor(() => {
      expect(screen.queryByTestId("unreadable-db-modal")).toBeNull();
    });

    mockConsumeUnreadableNotice.mockReturnValueOnce(true);
    mockOpenDatabase.mockResolvedValueOnce({
      execAsync: jest.fn(),
    } as unknown as SQLite.SQLiteDatabase);

    await render(
      <DatabaseProvider>
        <Consumer />
      </DatabaseProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("unreadable-db-modal")).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId("modal-sheet-close"));
    await waitFor(() => {
      expect(screen.queryByTestId("unreadable-db-modal")).toBeNull();
    });
  });

  function fakeDb(): SQLite.SQLiteDatabase {
    return { execAsync: jest.fn() } as unknown as SQLite.SQLiteDatabase;
  }

  async function renderFailedProvider(): Promise<void> {
    mockOpenDatabase.mockRejectedValueOnce(new Error("init failed"));
    await render(
      <DatabaseProvider>
        <Consumer />
      </DatabaseProvider>
    );
    await screen.findByTestId("database-error-screen");
  }

  async function failRetryAndConfirmReset(
    reopenedDb?: SQLite.SQLiteDatabase
  ): Promise<void> {
    mockOpenDatabase.mockRejectedValueOnce(new Error("still failing"));
    if (reopenedDb) {
      mockOpenDatabase.mockResolvedValueOnce(reopenedDb);
    }
    await fireEvent.press(screen.getByTestId("database-error-retry-button"));
    await fireEvent.press(
      await screen.findByTestId("database-reset-start-button")
    );
    await fireEvent.press(screen.getByTestId("database-reset-continue-button"));
    await fireEvent.changeText(
      screen.getByTestId("database-reset-confirmation-input"),
      "APAGAR"
    );
    await fireEvent.press(screen.getByTestId("database-reset-confirm-button"));
  }

  it("renders the database error screen when initialization fails", async () => {
    await renderFailedProvider();

    expect(screen.getByRole("header")).toHaveTextContent(
      "Não foi possível abrir seus dados"
    );
    expect(screen.queryByTestId("db-ready")).toBeNull();
  });

  it("keeps the error screen visible while retrying and loads the app on success", async () => {
    await renderFailedProvider();
    let resolveDb!: (db: SQLite.SQLiteDatabase) => void;
    mockOpenDatabase.mockReturnValueOnce(
      new Promise<SQLite.SQLiteDatabase>((resolve) => {
        resolveDb = resolve;
      })
    );

    await fireEvent.press(screen.getByTestId("database-error-retry-button"));

    expect(screen.getByTestId("database-error-screen")).toBeTruthy();
    expect(screen.getByText("Abrindo dados…")).toBeTruthy();

    resolveDb(fakeDb());

    await waitFor(() => {
      expect(screen.getByTestId("db-ready").props.children).toBe("function");
    });
    expect(mockOpenDatabase).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("database-error-screen")).toBeNull();
    expect(screen.queryByTestId("unreadable-db-modal")).toBeNull();
    expect(screen.queryByTestId("reset-db-modal")).toBeNull();
  });

  it("shows the unreadable notice when a retry opens a recovered database", async () => {
    await renderFailedProvider();
    mockConsumeUnreadableNotice.mockReturnValueOnce(true);
    mockOpenDatabase.mockResolvedValueOnce(fakeDb());

    await fireEvent.press(screen.getByTestId("database-error-retry-button"));

    expect(await screen.findByTestId("unreadable-db-modal")).toBeTruthy();
  });

  it("shows the retry alert when opening fails again", async () => {
    await renderFailedProvider();
    mockOpenDatabase.mockRejectedValueOnce(new Error("still failing"));

    await fireEvent.press(screen.getByTestId("database-error-retry-button"));

    expect(
      await screen.findByText("Ainda não foi possível abrir os dados.")
    ).toBeTruthy();
    expect(screen.getByTestId("database-error-screen")).toBeTruthy();
  });

  it("resets local data, reopens the database and shows the reset notice once", async () => {
    await renderFailedProvider();
    await failRetryAndConfirmReset(fakeDb());

    await waitFor(() => {
      expect(screen.getByTestId("db-ready").props.children).toBe("function");
    });
    expect(mockResetLocalData).toHaveBeenCalledTimes(1);
    expect(mockOpenDatabase).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("reset-db-modal")).toBeTruthy();
    expect(screen.getByTestId("reset-db-message")).toHaveTextContent(
      "O Em dia começou do zero neste aparelho. Se você tem um backup exportado, restaure em Ajustes > Backup."
    );
    expect(screen.getByText("Dados locais redefinidos")).toBeTruthy();
    expect(screen.queryByTestId("unreadable-db-modal")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Entendi" }));

    await waitFor(() => {
      expect(screen.queryByTestId("reset-db-modal")).toBeNull();
    });
    expect(screen.getByTestId("db-ready")).toBeTruthy();
  });

  it("closes the reset notice from the sheet close button", async () => {
    await renderFailedProvider();
    await failRetryAndConfirmReset(fakeDb());
    await screen.findByTestId("reset-db-modal");

    await fireEvent.press(screen.getByTestId("modal-sheet-close"));

    await waitFor(() => {
      expect(screen.queryByTestId("reset-db-modal")).toBeNull();
    });
  });

  it("returns to the error step when reopening fails after a reset and shows the reset notice on a later successful retry", async () => {
    await renderFailedProvider();
    mockOpenDatabase.mockRejectedValueOnce(new Error("still failing"));

    await failRetryAndConfirmReset();

    expect(
      await screen.findByTestId("database-error-retry-alert")
    ).toHaveTextContent("Ainda não foi possível abrir os dados.");
    expect(screen.getByTestId("database-reset-section")).toBeTruthy();
    expect(
      screen.queryByText(
        "Não foi possível redefinir os dados locais. Feche o app e tente de novo."
      )
    ).toBeNull();
    expect(mockResetLocalData).toHaveBeenCalledTimes(1);

    mockOpenDatabase.mockResolvedValueOnce(fakeDb());
    await fireEvent.press(screen.getByTestId("database-error-retry-button"));

    expect(await screen.findByTestId("reset-db-modal")).toBeTruthy();
    expect(screen.getByTestId("db-ready")).toBeTruthy();
    expect(mockOpenDatabase).toHaveBeenCalledTimes(4);
  });

  it("shows the reset failure and keeps the error screen when the reset fails", async () => {
    await renderFailedProvider();
    mockResetLocalData.mockRejectedValueOnce(new Error("reset failed"));

    await failRetryAndConfirmReset();

    expect(
      await screen.findByText(
        "Não foi possível redefinir os dados locais. Feche o app e tente de novo."
      )
    ).toBeTruthy();
    expect(mockOpenDatabase).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("db-ready")).toBeNull();
  });

  it("ignores resolution and rejection after unmount", async () => {
    let resolveDb!: (db: SQLite.SQLiteDatabase) => void;
    const pendingResolve = new Promise<SQLite.SQLiteDatabase>((resolve) => {
      resolveDb = resolve;
    });

    mockOpenDatabase.mockReturnValueOnce(pendingResolve);

    const firstRender = await render(
      <DatabaseProvider>
        <Consumer />
      </DatabaseProvider>
    );

    await firstRender.unmount();

    resolveDb({
      execAsync: jest.fn(),
    } as unknown as SQLite.SQLiteDatabase);
    await pendingResolve;

    let rejectDb!: (error: Error) => void;
    const pendingReject = new Promise<SQLite.SQLiteDatabase>((_, reject) => {
      rejectDb = reject;
    });
    mockOpenDatabase.mockReturnValueOnce(pendingReject);

    const secondRender = await render(
      <DatabaseProvider>
        <Consumer />
      </DatabaseProvider>
    );

    await secondRender.unmount();

    rejectDb(new Error("late failure"));
    await pendingReject.catch(() => undefined);
  });

  describe("legacy safety backups", () => {
    function seedSafetyFile(name: string): File {
      const file = new File(
        new Directory(Paths.document, "safety-backups"),
        name
      );
      file.create();
      file.write("{}");
      return file;
    }

    it("deletes legacy plaintext safety backups after opening and keeps encrypted ones", async () => {
      const legacy = seedSafetyFile("emdia-safety-20240101-000000.json");
      const encrypted = seedSafetyFile("emdia-safety-20240101-000000.json.enc");
      mockOpenDatabase.mockResolvedValueOnce(fakeDb());

      await render(
        <DatabaseProvider>
          <Consumer />
        </DatabaseProvider>
      );

      await screen.findByTestId("db-ready");
      expect(legacy.exists).toBe(false);
      expect(encrypted.exists).toBe(true);
    });

    it("deletes legacy plaintext safety backups after a successful retry", async () => {
      await renderFailedProvider();
      const legacy = seedSafetyFile("emdia-safety-20240101-000000.json");
      mockOpenDatabase.mockResolvedValueOnce(fakeDb());

      await fireEvent.press(screen.getByTestId("database-error-retry-button"));

      await screen.findByTestId("db-ready");
      expect(legacy.exists).toBe(false);
    });

    it("keeps the legacy backups when opening fails", async () => {
      const legacy = seedSafetyFile("emdia-safety-20240101-000000.json");

      await renderFailedProvider();

      expect(legacy.exists).toBe(true);
    });

    it("opens the app when deleting legacy safety backups fails", async () => {
      const legacy = seedSafetyFile("emdia-safety-20240101-000000.json");
      const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      const existsSpy = jest
        .spyOn(Directory.prototype, "exists", "get")
        .mockImplementation(() => {
          throw new Error("io error");
        });
      mockOpenDatabase.mockResolvedValueOnce(fakeDb());

      await render(
        <DatabaseProvider>
          <Consumer />
        </DatabaseProvider>
      );

      await screen.findByTestId("db-ready");
      existsSpy.mockRestore();
      expect(legacy.exists).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });
  });

  it("throws when useDatabase is used outside DatabaseProvider", async () => {
    await expect(renderHook(() => useDatabase())).rejects.toThrow(
      "useDatabase precisa estar dentro de DatabaseProvider"
    );
  });
});
