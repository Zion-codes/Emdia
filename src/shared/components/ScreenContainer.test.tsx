import { render, screen } from "@testing-library/react-native";
import { useEffect } from "react";
import * as ReactNative from "react-native";
import { Platform, StyleSheet, Text } from "react-native";
import { ScreenContainer } from "./ScreenContainer";
import {
  TabBarHeightProvider,
  useSetTabBarHeight,
} from "../../navigation/TabBarHeightContext";
import { SafeAreaProvider } from "react-native-safe-area-context";

describe("ScreenContainer", () => {
  const originalOs = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: originalOs,
    });
  });

  it("renders non-scrollable content on Android with tab bar space", async () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "android",
    });

    await render(
      <ScreenContainer testID="screen-container">
        <Text>Conteúdo</Text>
      </ScreenContainer>
    );

    expect(screen.getByTestId("screen-container")).toBeTruthy();
    expect(screen.getByText("Conteúdo")).toBeTruthy();
    expect(screen.getByTestId("screen-container-kav")).toBeTruthy();
  });

  it("renders scrollable content on iOS without tab bar space", async () => {
    Object.defineProperty(Platform, "OS", {
      configurable: true,
      value: "ios",
    });

    await render(
      <ScreenContainer
        scrollable
        includeTabBarSpace={false}
        keyboardVerticalOffset={24}
        edges={["top", "bottom"]}
      >
        <Text>Scroll</Text>
      </ScreenContainer>
    );

    expect(screen.getByText("Scroll")).toBeTruthy();
    expect(screen.getByTestId("screen-container-kav")).toBeTruthy();
    const scrollView = screen.getByTestId("screen-container-scroll");
    expect(scrollView.props.keyboardShouldPersistTaps).toBe("handled");
  });

  it.each([0, 34])(
    "uses the measured tab bar height including a %s dp safe inset only once",
    async (bottomInset) => {
      const SetMeasuredHeight = (): null => {
        const setHeight = useSetTabBarHeight();
        useEffect(() => setHeight(72 + bottomInset), [setHeight]);
        return null;
      };

      await render(
        <SafeAreaProvider
          initialMetrics={{
            frame: { x: 0, y: 0, width: 390, height: 844 },
            insets: { top: 0, left: 0, right: 0, bottom: bottomInset },
          }}
        >
          <TabBarHeightProvider>
            <SetMeasuredHeight />
            <ScreenContainer testID="measured-container">
              <Text>Measured</Text>
            </ScreenContainer>
          </TabBarHeightProvider>
        </SafeAreaProvider>
      );

      const containerContent = screen.getByTestId("screen-container-kav")
        .children[0];
      expect(
        typeof containerContent === "string"
          ? undefined
          : StyleSheet.flatten(containerContent.props.style)?.paddingBottom
      ).toBe(84 + bottomInset);
    }
  );

  it("does not reserve the mobile bar on wide layouts", async () => {
    const dimensions = jest
      .spyOn(ReactNative.Dimensions, "get")
      .mockReturnValue({ width: 900, height: 800, scale: 1, fontScale: 1 });
    try {
      await render(
        <ScreenContainer testID="wide-container">
          <Text>Wide</Text>
        </ScreenContainer>
      );
      const containerContent = screen.getByTestId("screen-container-kav")
        .children[0];
      expect(
        typeof containerContent === "string"
          ? undefined
          : StyleSheet.flatten(containerContent.props.style)?.paddingBottom
      ).toBe(20);
    } finally {
      dimensions.mockRestore();
    }
  });

  it("allows the tab bar height setter to be used outside navigation", async () => {
    const SetHeightWithoutProvider = (): null => {
      const setHeight = useSetTabBarHeight();
      useEffect(() => setHeight(72), [setHeight]);
      return null;
    };

    await render(<SetHeightWithoutProvider />);
    expect(screen.queryByTestId("screen-container-kav")).toBeNull();
  });
});
