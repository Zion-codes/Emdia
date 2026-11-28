import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { type JSX } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CategoriesScreen } from "../modules/categories/screens/CategoriesScreen";
import { HomeScreen } from "../modules/home/screens/HomeScreen";
import { InvoicesScreen } from "../modules/invoices/screens/InvoicesScreen";
import { ResponsiblesScreen } from "../modules/responsibles/screens/ResponsiblesScreen";
import { SettingsScreen } from "../modules/settings/screens/SettingsScreen";
import { TransactionsScreen } from "../modules/transactions/screens/TransactionsScreen";
import { Icon, type IconName } from "../shared/components/Icon";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../shared/theme";
import { useIsWide } from "../theme/breakpoints";
import { layout } from "../theme/layout";
import { typography } from "../theme/tokens";
import { ActionMenuButton } from "./ActionMenuButton";
import { type TabParamList } from "./types";

const Tab = createBottomTabNavigator<TabParamList>();

const tabIcons: Partial<Record<keyof TabParamList, [IconName, IconName]>> = {
  Home: ["home-outline", "home"],
  Categories: ["grid-outline", "grid"],
  Responsibles: ["people-outline", "people"],
  Settings: ["options-outline", "options-outline"],
};

export default function MainTabs(): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const insets = useSafeAreaInsets();
  const wide = useIsWide();

  return (
    <Tab.Navigator
      backBehavior="history"
      screenOptions={({ route }) => {
        const icons = tabIcons[route.name];
        return {
          headerShown: false,
          tabBarPosition: wide ? "left" : "bottom",
          tabBarHideOnKeyboard: !wide,
          tabBarLabelPosition: wide ? "beside-icon" : "below-icon",
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarStyle: wide
            ? styles.sidebar
            : [styles.bottomBar, { bottom: insets.bottom }],
          tabBarLabelStyle: typography.tabLabel,
          tabBarIcon: icons
            ? ({ focused, color, size }) => (
                <Icon name={icons[focused ? 1 : 0]} color={color} size={size} />
              )
            : undefined,
        };
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ title: "Início" }}
      />
      <Tab.Screen
        name="Categories"
        component={CategoriesScreen}
        options={{ title: "Categorias" }}
      />
      <Tab.Screen
        name="Transactions"
        options={({ navigation }) => ({
          title: "Transações",
          tabBarButton: () => (
            <ActionMenuButton
              wide={wide}
              onSelect={(action) => {
                if (action === "invoices") {
                  navigation.navigate("Invoices");
                } else {
                  navigation.navigate("Transactions", {
                    create: action === "create",
                  });
                }
              }}
            />
          ),
        })}
      >
        {({ route, navigation }) => (
          <TransactionsScreen
            creatingFromMenu={route.params?.create}
            onCloseCreate={() => navigation.setParams({ create: false })}
          />
        )}
      </Tab.Screen>
      <Tab.Screen
        name="Responsibles"
        component={ResponsiblesScreen}
        options={{ title: "Responsáveis" }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: "Configurações" }}
      />
      <Tab.Screen
        name="Invoices"
        component={InvoicesScreen}
        options={{
          title: "Faturas",
          tabBarItemStyle: { display: "none" },
          tabBarButton: () => null,
        }}
      />
    </Tab.Navigator>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  bottomBar: {
    position: "absolute",
    left: layout.tabBarSideMargin,
    right: layout.tabBarSideMargin,
    maxWidth: layout.maxContentWidth,
    marginHorizontal: "auto",
    height: layout.tabBarHeight,
    paddingTop: 0,
    paddingBottom: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    elevation: 0,
  },
  sidebar: {
    width: layout.sideBarWidth,
    backgroundColor: colors.surface,
    borderRightColor: colors.border,
    borderRightWidth: 1,
  },
}));
