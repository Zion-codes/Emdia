import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { type NavigationHelpers } from "@react-navigation/native";
import { type JSX } from "react";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { CategoriesScreen } from "../modules/categories/screens/CategoriesScreen";
import { HomeScreen } from "../modules/home/screens/HomeScreen";
import { InvoicesScreen } from "../modules/invoices/screens/InvoicesScreen";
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
import { spacing, typography } from "../theme/tokens";
import { ActionMenuButton } from "./ActionMenuButton";
import { type RootStackScreenProps, type TabParamList } from "./types";

const Tab = createBottomTabNavigator<TabParamList>();

const tabIcons: Partial<Record<keyof TabParamList, [IconName, IconName]>> = {
  Home: ["home-outline", "home"],
  Categories: ["grid-outline", "grid"],
  Responsibles: ["people-outline", "people"],
  Settings: ["options-outline", "options-outline"],
};

export default function MainTabs({
  navigation: stack,
}: RootStackScreenProps<"Main">): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const insets = useSafeAreaInsets();
  const wide = useIsWide();

  const renderActionMenu = (
    navigation: Pick<NavigationHelpers<TabParamList>, "navigate">
  ) => (
    <ActionMenuButton
      wide={wide}
      onSelect={(action) => {
        if (action === "invoices") navigation.navigate("Invoices");
        else if (action === "recurrences") navigation.navigate("Recurrences");
        else
          navigation.navigate("Transactions", {
            create: action === "create",
            dashboard: undefined,
          });
      }}
    />
  );

  return (
    <Tab.Navigator
      backBehavior="history"
      screenOptions={({ route }) => {
        const icons = tabIcons[route.name];
        return {
          headerShown: wide && route.name !== "Home",
          header: ({ navigation }) => (
            <SafeAreaView
              edges={["top", "right"]}
              style={styles.desktopActions}
            >
              {renderActionMenu(navigation)}
            </SafeAreaView>
          ),
          tabBarButtonTestID: `tab-${route.name.toLowerCase()}`,
          tabBarPosition: wide ? "left" : "bottom",
          tabBarHideOnKeyboard: !wide,
          tabBarLabelPosition: wide ? "beside-icon" : "below-icon",
          tabBarActiveTintColor: colors.accent,
          tabBarActiveBackgroundColor: wide ? colors.accentMuted : undefined,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarStyle: wide
            ? styles.sidebar
            : [styles.bottomBar, { bottom: insets.bottom }],
          tabBarLabelStyle: wide ? typography.tabLabel : styles.mobileLabel,
          tabBarItemStyle: wide
            ? undefined
            : {
                flex:
                  route.name === "Settings"
                    ? 1.4
                    : route.name === "Responsibles"
                      ? 1.38
                      : route.name === "Categories"
                        ? 1.08
                        : 0.67,
              },
          tabBarIcon: icons
            ? ({ focused, color, size }) => (
                <Icon name={icons[focused ? 1 : 0]} color={color} size={size} />
              )
            : undefined,
        };
      }}
    >
      <Tab.Screen name="Home" options={{ title: "Início" }}>
        {({ navigation }) => (
          <HomeScreen
            desktopAction={wide ? renderActionMenu(navigation) : undefined}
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
        name="Transactions"
        options={({ navigation }) => ({
          title: "Transações",
          tabBarItemStyle: wide
            ? { display: "none" }
            : { flexBasis: 56, minWidth: 56, maxWidth: 56 },
          tabBarButton: () => (wide ? null : renderActionMenu(navigation)),
        })}
      >
        {({ route, navigation }) => (
          <TransactionsScreen
            key={route.params?.dashboard?.request ?? "menu"}
            onOpenPurchase={(transactionId) =>
              stack.push("PurchaseDetail", { transactionId })
            }
            dashboard={route.params?.dashboard}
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
        options={{
          title: "Faturas",
          tabBarItemStyle: { display: "none" },
          tabBarButton: () => null,
        }}
      >
        {({ route, navigation }) => (
          <InvoicesScreen
            creating={route.params?.create}
            onCreateHandled={() => navigation.setParams({ create: false })}
          />
        )}
      </Tab.Screen>
      <Tab.Screen
        name="Recurrences"
        component={RecurrencesScreen}
        options={{
          title: "Recorrências",
          tabBarItemStyle: { display: "none" },
          tabBarButton: () => null,
        }}
      />
    </Tab.Navigator>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  desktopActions: {
    alignItems: "flex-end",
    backgroundColor: colors.background,
    paddingHorizontal: layout.screenPadding,
    paddingVertical: spacing.s6,
  },
  mobileLabel: {
    ...typography.tabLabel,
    fontSize: 11,
    paddingHorizontal: 0,
    marginHorizontal: 0,
  },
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
    minWidth: layout.sideBarWidth,
    backgroundColor: colors.surface,
    borderRightColor: colors.border,
    borderRightWidth: 1,
  },
}));
