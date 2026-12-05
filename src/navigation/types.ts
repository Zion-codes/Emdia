import { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import {
  CompositeScreenProps,
  NavigatorScreenParams,
} from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";

export type DashboardTransactions = {
  month: string;
  categoryId: string | null;
  ownerId?: string;
  installmentId?: string;
  request: number;
};

export type TabParamList = {
  Home: undefined;
  Transactions:
    { create?: boolean; dashboard?: DashboardTransactions } | undefined;
  Invoices: { create?: boolean } | undefined;
  Recurrences: undefined;
  Investments: undefined;
  Categories: { create?: boolean } | undefined;
  Create: undefined;
  Responsibles: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  PurchaseDetail: { transactionId: string };
  InvestmentDetail: { investmentId: string };
  Main: NavigatorScreenParams<TabParamList> | undefined;
};

export type RootStackScreenProps<T extends keyof RootStackParamList> =
  NativeStackScreenProps<RootStackParamList, T>;

export type TabScreenProps<T extends keyof TabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, T>,
  RootStackScreenProps<keyof RootStackParamList>
>;
