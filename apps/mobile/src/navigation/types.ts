import type { NavigatorScreenParams } from '@react-navigation/native';
import type { PageId, PrimaryPage } from '@tcg-marge/navigation';
export type MainTabs = { [K in PrimaryPage]: { segment?: PageId } | undefined };
export type SecondaryPage = Exclude<PageId, PrimaryPage>;
export type RootStack = {
  CardScanner: { sessionId?: string; destination?: 'purchase' | 'deposit' | 'exchange' } | undefined;
  SaleDetail: { id: string };
  PurchaseDetail: { id: string };
  DepositDetail: { id: string };
  StockDetail: { id: string };
  ContactDetail: { id: string };
  ContactEditor: { id?: string; purchaseDraftId?: string };
  Workspace: NavigatorScreenParams<MainTabs> | undefined;
} & {
  [K in SecondaryPage]: K extends 'exchanges' ? { id?: string } | undefined : undefined;
};
