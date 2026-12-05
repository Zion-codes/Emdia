import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import * as ReactNative from "react-native";
import * as SQLite from "expo-sqlite";
import { closeDatabase } from "./src/database";
import { createTestDatabase } from "./tests/helpers/inMemorySqlite";
import App from "./App";
import { palettes } from "./src/theme/colors";
import { Icon } from "./src/shared/components/Icon";
import { Text } from "./src/shared/components/Text";

/** Explicit empty connection: these navigation tests need no stored data. */
function createEmptySqliteDb(): SQLite.SQLiteDatabase {
  const db = {
    execAsync: jest.fn().mockResolvedValue(undefined),
    getFirstAsync: jest.fn().mockResolvedValue(null),
    getAllAsync: jest.fn().mockResolvedValue([]),
    runAsync: jest.fn().mockResolvedValue({ changes: 0, lastInsertRowId: 0 }),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
      await task();
    }),
    withExclusiveTransactionAsync: jest.fn(
      async (task: (txn: unknown) => Promise<void>) => {
        await task(db);
      }
    ),
    closeAsync: jest.fn().mockResolvedValue(undefined),
  };
  return db as unknown as SQLite.SQLiteDatabase;
}

describe("App", () => {
  beforeEach(() => {
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockImplementation(async () => createEmptySqliteDb());
  });

  it("navigates via home shortcuts, back buttons, single create button, categories and responsibles in dark mode", async () => {
    const spy = jest
      .spyOn(ReactNative, "useColorScheme")
      .mockReturnValue("dark");
    const backListeners: Parameters<
      typeof ReactNative.BackHandler.addEventListener
    >[1][] = [];
    const backSpy = jest
      .spyOn(ReactNative.BackHandler, "addEventListener")
      .mockImplementation((_event, listener) => {
        backListeners.push(listener);
        return {
          remove: () => {
            const index = backListeners.indexOf(listener);
            if (index >= 0) backListeners.splice(index, 1);
          },
        };
      });

    await render(<App />);

    try {
      await waitFor(() => {
        expect(screen.getByTestId("home-screen")).toBeTruthy();
      });

      const tabList = () => {
        let node = screen.getByTestId("tab-home").parent;
        while (node && node.props.role !== "tablist") node = node.parent;
        return node!;
      };

      expect(screen.getAllByText("Início").length).toBeGreaterThanOrEqual(1);
      expect(within(tabList()).queryByText("Transações")).toBeNull();
      expect(within(tabList()).queryByText("Faturas")).toBeNull();
      expect(within(tabList()).queryByText("Recorrências")).toBeNull();
      expect(within(tabList()).getByText("Categorias")).toBeTruthy();
      expect(within(tabList()).getByText("Pessoas")).toBeTruthy();
      expect(within(tabList()).getByText("Ajustes")).toBeTruthy();
      expect(screen.getByRole("tab", { name: "Responsáveis" })).toBeTruthy();
      expect(screen.getByRole("tab", { name: "Configurações" })).toBeTruthy();
      expect(screen.queryByTestId("desktop-actions")).toBeNull();

      // Home mobile has only the central "+" create button (no duplicate header "+").
      expect(
        screen.getAllByRole("button", { name: "Novo lançamento" })
      ).toHaveLength(1);

      // Shortcut: Transações (title + Voltar, no active tab, no duplicate create button)
      await fireEvent.press(screen.getByTestId("home-shortcut-transactions"));
      await waitFor(() => {
        expect(screen.getByTestId("transactions-screen")).toBeTruthy();
      });
      expect(screen.getByRole("header", { name: "Transações" })).toBeTruthy();
      expect(screen.queryByTestId("add-transaction-button")).toBeNull();
      expect(screen.getAllByTestId("action-create-transaction")).toHaveLength(
        1
      );
      for (const tabId of [
        "tab-home",
        "tab-categories",
        "tab-responsibles",
        "tab-settings",
      ]) {
        expect(
          screen.getByTestId(tabId).props.accessibilityState?.selected
        ).not.toBe(true);
      }
      await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
      await waitFor(() => {
        expect(screen.getByTestId("home-screen")).toBeTruthy();
      });

      // Central "+" opens transaction form directly without a menu
      await fireEvent.press(screen.getByTestId("action-create-transaction"));
      expect(screen.queryByTestId("action-menu")).toBeNull();
      expect(await screen.findByTestId("transaction-form-modal")).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Fechar" }));
      await waitFor(() => {
        expect(screen.getByTestId("transactions-screen")).toBeTruthy();
      });
      // Physical Android back button returns to Home
      await act(async () => {
        for (let i = backListeners.length - 1; i >= 0; i--) {
          if (backListeners[i]({} as never)) break;
        }
      });
      await waitFor(() => {
        expect(screen.getByTestId("home-screen")).toBeTruthy();
      });

      // Shortcut: Faturas (title + Voltar + Novo cartão, no active tab)
      await fireEvent.press(screen.getByTestId("home-shortcut-invoices"));
      await waitFor(() => {
        expect(screen.getByTestId("invoices-screen")).toBeTruthy();
      });
      expect(screen.getByRole("header", { name: "Faturas" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Novo cartão" })).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
      await waitFor(() => {
        expect(screen.getByTestId("home-screen")).toBeTruthy();
      });

      // Shortcut: Recorrências (title + Voltar, no active tab)
      await fireEvent.press(screen.getByTestId("home-shortcut-recurrences"));
      await waitFor(() => {
        expect(screen.getByTestId("recurrences-screen")).toBeTruthy();
      });
      expect(screen.getByRole("header", { name: "Recorrências" })).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
      await waitFor(() => {
        expect(screen.getByTestId("home-screen")).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId("home-shortcut-investments"));
      expect(await screen.findByTestId("investments-screen")).toBeTruthy();
      expect(
        screen.getByRole("header", { name: "Investimentos" })
      ).toBeTruthy();
      expect(within(tabList()).queryByText("Investimentos")).toBeNull();
      await fireEvent.press(screen.getByTestId("investments-back-button"));
      await waitFor(() => {
        expect(screen.getByTestId("home-screen")).toBeTruthy();
      });

      await fireEvent.press(screen.getByTestId("tab-categories"));
      expect(await screen.findByTestId("categories-screen")).toBeTruthy();
      await fireEvent.press(
        screen.getByRole("button", { name: "Nova categoria" })
      );
      expect(await screen.findByLabelText("Nome da categoria")).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Cancelar" }));

      await fireEvent.press(screen.getByTestId("tab-responsibles"));
      expect(await screen.findByText("Novo responsável")).toBeTruthy();

      await fireEvent.press(screen.getByTestId("tab-settings"));
      expect(await screen.findByTestId("settings-screen")).toBeTruthy();
      expect(screen.queryByTestId("desktop-actions")).toBeNull();
    } finally {
      backSpy.mockRestore();
      spy.mockRestore();
    }
  });

  it("guides a first-time user from Início to creating a category and a card", async () => {
    await closeDatabase();
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValueOnce(await createTestDatabase());
    await render(<App />);
    expect(await screen.findByTestId("home-first-use")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("home-first-use-category"));
    expect(await screen.findByLabelText("Nome da categoria")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Cancelar" }));

    await fireEvent.press(screen.getByTestId("tab-home"));
    await fireEvent.press(await screen.findByTestId("home-first-use-card"));
    expect(await screen.findByTestId("invoice-name-input")).toBeTruthy();
    await closeDatabase();
  });

  it.each(["light", "dark"] as const)(
    "shows all 7 items in the left sidebar in order with single create button per screen at 900px in %s mode",
    async (theme) => {
      const dimensions = jest
        .spyOn(ReactNative.Dimensions, "get")
        .mockReturnValue({
          width: 900,
          height: 800,
          scale: 1,
          fontScale: 1,
        });
      const spy = jest
        .spyOn(ReactNative, "useColorScheme")
        .mockReturnValue(theme);

      await render(<App />);

      try {
        await waitFor(() => {
          expect(screen.getByTestId("home-screen")).toBeTruthy();
        });

        expect(screen.queryByTestId("home-shortcuts")).toBeNull();

        let tabList = screen.getByTestId("tab-categories").parent;
        while (tabList && tabList.props.role !== "tablist")
          tabList = tabList.parent;
        expect(
          ReactNative.StyleSheet.flatten(tabList?.props.style)
        ).toMatchObject({
          flexDirection: "column",
        });

        // Verify sidebar order: Início, Transações, Faturas, Recorrências, Categorias, Responsáveis, Configurações
        const expectedSidebar = [
          { testID: "tab-home", title: "Início" },
          { testID: "tab-transactions", title: "Transações" },
          { testID: "tab-invoices", title: "Faturas" },
          { testID: "tab-recurrences", title: "Recorrências" },
          { testID: "tab-investments", title: "Investimentos" },
          { testID: "tab-categories", title: "Categorias" },
          { testID: "tab-responsibles", title: "Responsáveis" },
          { testID: "tab-settings", title: "Configurações" },
        ];
        const sidebarTestIDs = tabList!.children
          .filter(
            (
              child
            ): child is Exclude<
              NonNullable<typeof tabList>["children"][number],
              string
            > =>
              typeof child !== "string" &&
              ReactNative.StyleSheet.flatten(child.props.style)?.display !==
                "none"
          )
          .map((child) => within(child).getByTestId(/^tab-/).props.testID);
        expect(sidebarTestIDs).toEqual(
          expectedSidebar.map((item) => item.testID)
        );
        for (const item of expectedSidebar) {
          expect(within(tabList!).getByText(item.title)).toBeTruthy();
        }
        expect(within(tabList!).queryByLabelText("Novo lançamento")).toBeNull();

        const expectActiveTab = (title: string) => {
          const activeLabel = within(tabList!).getByText(title);
          expect(activeLabel).toHaveStyle({ color: palettes[theme].accent });
          let activeBackground = activeLabel.parent;
          while (
            activeBackground &&
            ReactNative.StyleSheet.flatten(activeBackground.props.style)
              ?.backgroundColor !== palettes[theme].accentMuted
          )
            activeBackground = activeBackground.parent;
          expect(activeBackground).toBeTruthy();
        };

        // Home: single desktop create button
        expectActiveTab("Início");
        expect(
          screen.getAllByRole("button", { name: "Novo lançamento" })
        ).toHaveLength(1);

        // Sidebar -> Transações: active, no Voltar, single Novo lançamento header button
        await fireEvent.press(screen.getByTestId("tab-transactions"));
        expect(await screen.findByTestId("transactions-screen")).toBeTruthy();
        expectActiveTab("Transações");
        expect(screen.queryByLabelText("Voltar")).toBeNull();
        expect(screen.queryByTestId("desktop-actions")).toBeNull();
        expect(screen.getAllByTestId("add-transaction-button")).toHaveLength(1);

        // Sidebar -> Faturas: active, no Voltar, single Novo cartão button
        await fireEvent.press(screen.getByTestId("tab-invoices"));
        expect(await screen.findByTestId("invoices-screen")).toBeTruthy();
        expectActiveTab("Faturas");
        expect(screen.queryByLabelText("Voltar")).toBeNull();
        expect(screen.queryByTestId("desktop-actions")).toBeNull();
        expect(
          screen.getAllByRole("button", { name: "Novo cartão" })
        ).toHaveLength(1);
        expect(
          screen.queryByRole("button", { name: "Novo lançamento" })
        ).toBeNull();

        // Sidebar -> Recorrências: active, no Voltar, single Novo lançamento button
        await fireEvent.press(screen.getByTestId("tab-recurrences"));
        expect(await screen.findByTestId("recurrences-screen")).toBeTruthy();
        expectActiveTab("Recorrências");
        expect(screen.queryByLabelText("Voltar")).toBeNull();
        expect(
          within(screen.getByTestId("desktop-actions")).getByRole("button", {
            name: "Novo lançamento",
          })
        ).toBeTruthy();

        await fireEvent.press(screen.getByTestId("tab-investments"));
        expect(await screen.findByTestId("investments-screen")).toBeTruthy();
        expectActiveTab("Investimentos");
        expect(screen.queryByTestId("investments-back-button")).toBeNull();
        expect(screen.getByTestId("investments-add-button")).toBeTruthy();

        // Sidebar -> Categorias: single Nova categoria button
        await fireEvent.press(screen.getByTestId("tab-categories"));
        expect(await screen.findByTestId("categories-screen")).toBeTruthy();
        expectActiveTab("Categorias");
        expect(
          screen.getAllByRole("button", { name: "Nova categoria" })
        ).toHaveLength(1);
        expect(
          screen.queryByRole("button", { name: "Novo lançamento" })
        ).toBeNull();

        // Sidebar -> Responsáveis: single Novo responsável button
        await fireEvent.press(screen.getByTestId("tab-responsibles"));
        expect(await screen.findByText("Novo responsável")).toBeTruthy();
        expectActiveTab("Responsáveis");
        expect(
          screen.queryByRole("button", { name: "Novo lançamento" })
        ).toBeNull();

        // Settings has no contextual create action, so the desktop action remains available.
        await fireEvent.press(screen.getByTestId("tab-settings"));
        expect(await screen.findByTestId("settings-screen")).toBeTruthy();
        expectActiveTab("Configurações");
        expect(
          within(screen.getByTestId("desktop-actions")).getByRole("button", {
            name: "Novo lançamento",
          })
        ).toBeTruthy();

        // Back to Home and open create modal directly from desktop button
        await fireEvent.press(screen.getByTestId("tab-home"));
        await fireEvent.press(
          within(screen.getByTestId("desktop-actions")).getByRole("button", {
            name: "Novo lançamento",
          })
        );
        expect(
          await screen.findByTestId("transaction-form-modal")
        ).toBeTruthy();
        await fireEvent.press(screen.getByRole("button", { name: "Fechar" }));
      } finally {
        dimensions.mockRestore();
        spy.mockRestore();
      }
    }
  );

  it.each([
    [360, 1],
    [360, 2],
    [390, 1],
    [390, 2],
  ])(
    "reflows mobile tabs at %s dp and system font scale %s",
    async (width, fontScale) => {
      const dimensions = jest
        .spyOn(ReactNative.Dimensions, "get")
        .mockReturnValue({
          width,
          height: 844,
          scale: 1,
          fontScale,
        });

      await render(<App />);
      try {
        const tabBar = screen.getByTestId("mobile-tab-bar-items");
        const tabBarStyle = ReactNative.StyleSheet.flatten(tabBar.props.style);
        expect(tabBarStyle).toMatchObject({
          minHeight: 72,
          flexDirection: "row",
        });
        expect(tabBarStyle.flexWrap).toBe(fontScale > 1.3 ? "wrap" : undefined);
        expect(screen.getByText("Início")).toBeTruthy();
        expect(screen.getByText("Categorias")).toBeTruthy();
        expect(screen.getByText("Pessoas")).toBeTruthy();
        expect(screen.getByText("Ajustes")).toBeTruthy();
        expect(screen.getByTestId("tab-home").props.accessibilityState).toEqual(
          {
            selected: true,
          }
        );

        await fireEvent.press(screen.getByTestId("tab-categories"));
        expect(
          screen.getByTestId("tab-categories").props.accessibilityState
        ).toEqual({
          selected: true,
        });
        await fireEvent.press(screen.getByTestId("action-create-transaction"));
        expect(
          await screen.findByTestId("transaction-form-modal")
        ).toBeTruthy();
      } finally {
        dimensions.mockRestore();
      }
    }
  );

  it("measures the tab bar and hides it while the keyboard is open", async () => {
    const keyboardHandlers: Partial<
      Record<"keyboardDidShow" | "keyboardDidHide", () => void>
    > = {};
    const removeListener = jest.fn();
    const keyboard = jest
      .spyOn(ReactNative.Keyboard, "addListener")
      .mockImplementation((eventName, listener) => {
        if (
          eventName === "keyboardDidShow" ||
          eventName === "keyboardDidHide"
        ) {
          keyboardHandlers[eventName] = listener as () => void;
        }
        return { remove: removeListener } as never;
      });

    const app = await render(<App />);
    try {
      expect(keyboard).toHaveBeenCalledWith(
        "keyboardDidShow",
        expect.any(Function)
      );
      expect(keyboard).toHaveBeenCalledWith(
        "keyboardDidHide",
        expect.any(Function)
      );
      await fireEvent.layout(screen.getByTestId("mobile-tab-bar-background"), {
        x: 0,
        y: 0,
        width: 390,
        height: 100,
      });
      const content = screen.getByTestId("screen-container-kav").children[0];
      expect(
        typeof content === "string"
          ? undefined
          : ReactNative.StyleSheet.flatten(content.props.style)?.paddingBottom
      ).toBe(112);

      await act(async () => keyboardHandlers.keyboardDidShow?.());
      expect(screen.queryByTestId("mobile-tab-bar-background")).toBeNull();
      await act(async () => keyboardHandlers.keyboardDidHide?.());
      expect(screen.getByTestId("mobile-tab-bar-background")).toBeTruthy();
    } finally {
      app.unmount();
      keyboard.mockRestore();
    }
  });

  it("renders selectable Text and default Icon size", async () => {
    await render(
      <>
        <Text selectable>Copiável</Text>
        <Icon name="home" color="#000000" testID="default-icon" />
      </>
    );

    expect(screen.getByText("Copiável")).toBeTruthy();
    expect(
      screen.getByTestId("default-icon", { includeHiddenElements: true }).props
        .width
    ).toBe(24);
  });
});
