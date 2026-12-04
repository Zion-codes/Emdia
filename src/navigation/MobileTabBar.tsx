import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { type JSX, useEffect, useState } from "react";
import { Keyboard, Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../shared/theme";
import { layout } from "../theme/layout";
import { typography } from "../theme/tokens";
import { ActionMenuButton } from "./ActionMenuButton";
import { useSetTabBarHeight } from "./TabBarHeightContext";

const shortLabels: Record<string, string> = {
  Home: "Início",
  Categories: "Categorias",
  Responsibles: "Pessoas",
  Settings: "Ajustes",
  Create: "Novo lançamento",
};

const mobileRoutes = [
  "Home",
  "Create",
  "Categories",
  "Responsibles",
  "Settings",
];

export function MobileTabBar({
  state,
  descriptors,
  navigation,
}: BottomTabBarProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const setTabBarHeight = useSetTabBarHeight();
  const grid = fontScale > 1.3;
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSubscription = Keyboard.addListener("keyboardDidShow", () =>
      setKeyboardVisible(true)
    );
    const hideSubscription = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboardVisible(false)
    );
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  if (keyboardVisible) return <View />;

  function renderRoute(routeName: string): JSX.Element {
    const routeIndex = state.routes.findIndex(
      (route) => route.name === routeName
    );
    const route = state.routes[routeIndex]!;
    const options = descriptors[route.key].options;
    const focused = state.index === routeIndex;
    const label = shortLabels[route.name]!;
    const accessibilityLabel =
      options.tabBarAccessibilityLabel ?? options.title!;
    const color = focused ? colors.accent : colors.textMuted;

    if (route.name === "Create") {
      return (
        <View key={route.key} style={[styles.item, styles.createItem]}>
          <ActionMenuButton
            wide={false}
            onPress={() => {
              navigation.emit({
                type: "tabPress",
                target: route.key,
                canPreventDefault: true,
              });
            }}
          />
        </View>
      );
    }

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: focused }}
        testID={options.tabBarButtonTestID}
        onPress={() => {
          const event = navigation.emit({
            type: "tabPress",
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        }}
        style={[styles.item, grid ? styles.gridItem : undefined]}
      >
        {options.tabBarIcon!({ focused, color, size: 22 })}
        <View style={styles.labelWrap}>
          <Text
            style={[styles.labelText, { color }]}
            testID={`${String(options.tabBarButtonTestID)}-label`}
          >
            {label}
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <View
      style={[styles.background, { paddingBottom: insets.bottom }]}
      onLayout={(event) => setTabBarHeight(event.nativeEvent.layout.height)}
      testID="mobile-tab-bar-background"
    >
      <View style={styles.barOuter}>
        <View
          role="tablist"
          accessibilityRole="tablist"
          style={[styles.bar, grid ? styles.grid : undefined]}
          testID="mobile-tab-bar-items"
        >
          {mobileRoutes.map(renderRoute)}
        </View>
      </View>
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  background: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
  },
  barOuter: {
    width: "100%",
    paddingHorizontal: layout.tabBarSideMargin,
    alignSelf: "center",
  },
  bar: {
    minHeight: 72,
    maxWidth: layout.maxContentWidth,
    width: "100%",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "stretch",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    overflow: "visible",
  },
  grid: {
    flexWrap: "wrap",
  },
  item: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 2,
    paddingVertical: 4,
    justifyContent: "center",
    alignItems: "center",
    gap: 2,
  },
  gridItem: {
    flexBasis: "33.333%",
    flexGrow: 0,
    flexShrink: 0,
  },
  createItem: {
    padding: 0,
    overflow: "visible",
  },
  labelWrap: {
    alignItems: "center",
    flexShrink: 1,
  },
  labelText: {
    ...typography.tabLabel,
    color: colors.textMuted,
    textAlign: "center",
    flexShrink: 1,
  },
}));
