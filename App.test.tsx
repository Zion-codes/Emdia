import {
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

describe("App", () => {
  it("opens financial actions, categories and responsible people in dark mode", async () => {
    const spy = jest
      .spyOn(ReactNative, "useColorScheme")
      .mockReturnValue("dark");

    await render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId("home-screen")).toBeTruthy();
    });

    expect(screen.getAllByText("Início").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Transações")).toBeNull();
    expect(screen.queryByText("Faturas")).toBeNull();
    expect(screen.getByText("Categorias")).toBeTruthy();
    expect(screen.getByText("Responsáveis")).toBeTruthy();
    expect(screen.getByText("Configurações")).toBeTruthy();

    expect(screen.queryByTestId("desktop-actions")).toBeNull();
    const openMenu = () =>
      fireEvent.press(screen.getByLabelText("Abrir menu de ações"));
    await openMenu();
    await fireEvent.press(screen.getByRole("button", { name: "Transações" }));
    await waitFor(() => {
      expect(screen.getByTestId("transactions-screen")).toBeTruthy();
    });

    await openMenu();
    await fireEvent.press(
      within(screen.getByTestId("action-menu")).getByRole("button", {
        name: "Novo lançamento",
      })
    );
    expect(await screen.findByTestId("transaction-form-modal")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Fechar" }));
    await openMenu();
    await fireEvent.press(screen.getByRole("button", { name: "Faturas" }));
    await waitFor(() => {
      expect(screen.getByTestId("invoices-screen")).toBeTruthy();
    });

    await fireEvent.press(screen.getByText("Categorias"));
    expect(await screen.findByTestId("categories-screen")).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Nova categoria" })
    );
    expect(await screen.findByLabelText("Nome da categoria")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Cancelar" }));
    await fireEvent.press(screen.getByText("Responsáveis"));
    expect(await screen.findByText("Novo responsável")).toBeTruthy();

    spy.mockRestore();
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

    await fireEvent.press(screen.getAllByText("Início")[0]);
    await fireEvent.press(await screen.findByTestId("home-first-use-card"));
    expect(await screen.findByTestId("invoice-name-input")).toBeTruthy();
    await closeDatabase();
  });

  it.each(["light", "dark"] as const)(
    "keeps actions above the content with a left sidebar at 900 pixels in %s mode",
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

      await waitFor(() => {
        expect(screen.getByTestId("home-screen")).toBeTruthy();
      });

      let tabList = screen.getByText("Categorias").parent;
      while (tabList && tabList.props.role !== "tablist")
        tabList = tabList.parent;
      expect(
        ReactNative.StyleSheet.flatten(tabList?.props.style)
      ).toMatchObject({
        flexDirection: "column",
      });
      const activeLabel = within(tabList!).getByText("Início");
      expect(activeLabel).toHaveStyle({ color: palettes[theme].accent });
      let activeBackground = activeLabel.parent;
      while (
        activeBackground &&
        ReactNative.StyleSheet.flatten(activeBackground.props.style)
          ?.backgroundColor !== palettes[theme].accentMuted
      )
        activeBackground = activeBackground.parent;
      expect(activeBackground).toBeTruthy();
      const menuLabel = "Abrir menu de ações";
      expect(within(tabList!).queryByLabelText(menuLabel)).toBeNull();
      const desktopMenu = () =>
        within(screen.getByTestId("desktop-actions")).getByLabelText(menuLabel);
      await fireEvent.press(desktopMenu());
      await fireEvent.press(screen.getByRole("button", { name: "Faturas" }));
      expect(await screen.findByTestId("invoices-screen")).toBeTruthy();
      await fireEvent.press(desktopMenu());
      await fireEvent.press(
        screen.getByRole("button", { name: "Novo lançamento" })
      );
      expect(await screen.findByTestId("transaction-form-modal")).toBeTruthy();
      await fireEvent.press(screen.getByRole("button", { name: "Fechar" }));
      dimensions.mockRestore();
      spy.mockRestore();
    }
  );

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
