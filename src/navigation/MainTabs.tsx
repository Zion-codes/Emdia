import {
  BottomTabBar,
  createBottomTabNavigator,
} from "@react-navigation/bottom-tabs";
import { type NavigationHelpers } from "@react-navigation/native";
import { type JSX } from "react";
import { View } from "react-native";
import { CategoriesScreen } from "../modules/categories/screens/CategoriesScreen";
import { HomeScreen } from "../modules/home/screens/HomeScreen";
import { InvoicesScreen } from "../modules/invoices/screens/InvoicesScreen";
import { InvestmentsScreen } from "../modules/investments/screens/InvestmentsScreen";
import { RecurrencesScreen } from "../modules/recurrences/screens/RecurrencesScreen";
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
import { MobileTabBar } from "./MobileTabBar";
import { TabBarHeightProvider } from "./TabBarHeightContext";
import { type RootStackScreenProps, type TabParamList } from "./types";

const Tab = createBottomTabNavigator<TabParamList>();

const tabIcons: Partial<Record<keyof TabParamList, [IconName, IconName]>> = {
  Home: ["home-outline", "home"],
  Transactions: ["receipt-outline", "receipt"],
  Invoices: ["card-outline", "card"],
  Recurrences: ["repeat", "repeat"],
  Investments: ["trending-up-outline", "trending-up"],
  Categories: ["grid-outline", "grid"],
  Responsibles: ["people-outline", "people"],
  Settings: ["options-outline", "options-outline"],
};

export default function MainTabs({
  navigation: stack,
}: RootStackScreenProps<"Main">): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const wide = useIsWide();

  const openCreate = (
    navigation: Pick<NavigationHelpers<TabParamList>, "navigate">
  ) => {
    navigation.navigate("Transactions", {
      create: true,
      dashboard: undefined,
    });
  };

  const renderDesktopAction = (
    navigation: Pick<NavigationHelpers<TabParamList>, "navigate">
  ) => <ActionMenuButton wide onPress={() => openCreate(navigation)} />;

  return (
    <TabBarHeightProvider>
      <Tab.Navigator
        backBehavior="history"
        tabBar={(props) =>
          wide ? <BottomTabBar {...props} /> : <MobileTabBar {...props} />
        }
        screenOptions={({ route }) => {
          const icons = tabIcons[route.name];
          return {
            headerShown: false,
            tabBarButtonTestID: `tab-${route.name.toLowerCase()}`,
            tabBarPosition: wide ? "left" : "bottom",
            tabBarHideOnKeyboard: !wide,
            tabBarLabelPosition: wide ? "beside-icon" : "below-icon",
            tabBarActiveTintColor: colors.accent,
            tabBarActiveBackgroundColor: wide ? colors.accentMuted : undefined,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle: wide ? styles.sidebar : undefined,
            tabBarLabelStyle: wide ? typography.tabLabel : undefined,
            tabBarIcon: icons
              ? ({ focused, color, size }) => (
                  <Icon
                    name={icons[focused ? 1 : 0]}
                    color={color}
                    size={size}
                  />
                )
              : undefined,
          };
        }}
      >
        <Tab.Screen name="Home" options={{ title: "Início" }}>
          {({ navigation }) => (
            <HomeScreen
              desktopAction={wide ? renderDesktopAction(navigation) : undefined}
            />
          )}
        </Tab.Screen>
        <Tab.Screen name="Transactions" options={{ title: "Transações" }}>
          {({ route, navigation }) => (
            <TransactionsScreen
              key={route.params?.dashboard?.request ?? "menu"}
              onOpenPurchase={(transactionId) =>
                stack.push("PurchaseDetail", { transactionId })
              }
              dashboard={route.params?.dashboard}
              creatingFromMenu={route.params?.create}
              onCloseCreate={() => navigation.setParams({ create: false })}
              onBack={!wide ? () => navigation.goBack() : undefined}
              showCreateButton={wide}
            />
          )}
        </Tab.Screen>
        <Tab.Screen name="Invoices" options={{ title: "Faturas" }}>
          {({ route, navigation }) => (
            <InvoicesScreen
              creating={route.params?.create}
              onCreateHandled={() => navigation.setParams({ create: false })}
              onBack={!wide ? () => navigation.goBack() : undefined}
            />
          )}
        </Tab.Screen>
        <Tab.Screen name="Recurrences" options={{ title: "Recorrências" }}>
          {({ navigation }) => (
            <RecurrencesScreen
              desktopAction={wide ? renderDesktopAction(navigation) : undefined}
              onBack={!wide ? () => navigation.goBack() : undefined}
            />
          )}
        </Tab.Screen>
        <Tab.Screen name="Investments" options={{ title: "Investimentos" }}>
          {({ navigation }) => (
            <InvestmentsScreen
              onBack={!wide ? () => navigation.goBack() : undefined}
              onOpenInvestment={(investmentId) =>
                stack.push("InvestmentDetail", { investmentId })
              }
            />
          )}
        </Tab.Screen>
        <Tab.Screen name="Categories" options={{ title: "Categorias" }}>
          {({ route, navigation }) => (
            <CategoriesScreen
              creating={route.params?.create}
              onCreateHandled={() => navigation.setParams({ create: false })}
            />
          )}
        </Tab.Screen>
        <Tab.Screen
          name="Create"
          component={View}
          listeners={({ navigation }) => ({
            tabPress: (e) => {
              e.preventDefault();
              openCreate(navigation);
            },
          })}
          options={{
            title: "Novo lançamento",
            tabBarItemStyle: wide ? { display: "none" } : undefined,
          }}
        />
        <Tab.Screen
          name="Responsibles"
          component={ResponsiblesScreen}
          options={{ title: "Responsáveis" }}
        />
        <Tab.Screen name="Settings" options={{ title: "Configurações" }}>
          {({ navigation }) => (
            <SettingsScreen
              desktopAction={wide ? renderDesktopAction(navigation) : undefined}
            />
          )}
        </Tab.Screen>
      </Tab.Navigator>
    </TabBarHeightProvider>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  sidebar: {
    width: layout.sideBarWidth,
    minWidth: layout.sideBarWidth,
    backgroundColor: colors.surface,
    borderRightColor: colors.border,
    borderRightWidth: 1,
  },
}));
