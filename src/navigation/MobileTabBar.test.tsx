import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { MobileTabBar } from "./MobileTabBar";

const routeNames = [
  "Home",
  "Create",
  "Categories",
  "Responsibles",
  "Settings",
] as const;

async function renderMobileTabBar(defaultPrevented = false) {
  const routes = routeNames.map((name) => ({ key: `${name}-key`, name }));
  const descriptors = Object.fromEntries(
    routes.map((route) => [
      route.key,
      {
        options: {
          title: route.name,
          tabBarAccessibilityLabel:
            route.name === "Settings" ? "Configurações completas" : undefined,
          tabBarButtonTestID: `tab-${route.name.toLowerCase()}`,
          tabBarIcon: () => null,
        },
      },
    ])
  );
  const navigation = {
    emit: jest.fn(() => ({ defaultPrevented })),
    navigate: jest.fn(),
  };
  const props = {
    state: { index: 0, routes },
    descriptors,
    navigation,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  } as unknown as BottomTabBarProps;

  const rendered = await render(<MobileTabBar {...props} />);
  return { ...rendered, navigation };
}

describe("MobileTabBar", () => {
  it("uses concise labels and complete accessible names", async () => {
    await renderMobileTabBar();

    expect(screen.getByText("Pessoas")).toBeTruthy();
    expect(screen.getByText("Ajustes")).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: "Configurações completas" })
    ).toBeTruthy();
  });

  it("navigates only when the tab press was not prevented", async () => {
    const first = await renderMobileTabBar();

    await fireEvent.press(screen.getByTestId("tab-categories"));
    expect(first.navigation.emit).toHaveBeenCalledWith({
      type: "tabPress",
      target: "Categories-key",
      canPreventDefault: true,
    });
    expect(first.navigation.navigate).toHaveBeenCalledWith(
      "Categories",
      undefined
    );
    await first.unmount();

    const prevented = await renderMobileTabBar(true);
    await fireEvent.press(screen.getByTestId("tab-categories"));
    expect(prevented.navigation.navigate).not.toHaveBeenCalled();
  });

  it("does not navigate again when the current tab is pressed", async () => {
    const { navigation } = await renderMobileTabBar();

    await fireEvent.press(screen.getByTestId("tab-home"));

    expect(navigation.emit).toHaveBeenCalledWith({
      type: "tabPress",
      target: "Home-key",
      canPreventDefault: true,
    });
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});
