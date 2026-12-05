import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { type JSX } from "react";
import { useColorSchemeName } from "../shared/theme";
import { InvestmentDetailScreen } from "../modules/investments/screens/InvestmentDetailScreen";
import { PurchaseDetailScreen } from "../modules/transactions/screens/PurchaseDetailScreen";
import MainTabs from "./MainTabs";
import { navigationThemes } from "./theme";
import { RootStackParamList } from "./types";

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function RootNavigator(): JSX.Element {
  const scheme = useColorSchemeName();

  return (
    <NavigationContainer theme={navigationThemes[scheme]}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Main" component={MainTabs} />
        <Stack.Screen name="PurchaseDetail">
          {({ route, navigation }) => (
            <PurchaseDetailScreen
              transactionId={route.params.transactionId}
              onOpenShare={(transactionId) =>
                navigation.push("PurchaseDetail", { transactionId })
              }
              onBack={navigation.goBack}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="InvestmentDetail">
          {({ route, navigation }) => (
            <InvestmentDetailScreen
              investmentId={route.params.investmentId}
              onBack={navigation.goBack}
            />
          )}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
