import { CardScannerPage } from '../pages/CardScannerPage';
import { SaleDetailPage } from '../pages/SaleDetailPage';
import { PurchaseDetailPage } from '../pages/PurchaseDetailPage';
import { DepositDetailPage } from '../pages/DepositsPage';
import { StockDetailPage } from '../pages/StockDetailPage';
import { ContactDetailPage } from '../pages/ContactDetailPage';
import { ContactEditorPage } from '../pages/ContactEditorPage';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { pages, primaryPages, type PageId } from '@tcg-marge/navigation';
import type { RootStack, SecondaryPage } from './types';
import { linking } from './linking';
import { MainTabs } from './MainTabs';
import { WorkspacePage } from './WorkspacePage';
import { usePalette } from '../theme/usePalette';
const Stack = createNativeStackNavigator<RootStack>();
const secondaryPages = (Object.keys(pages) as PageId[]).filter(
  (id) => !(primaryPages as readonly string[]).includes(id),
) as SecondaryPage[];
export function RootNavigator() {
  const colors = usePalette(),
    base = colors.dark ? DarkTheme : DefaultTheme;
  return (
    <NavigationContainer
      linking={linking}
      theme={{
        ...base,
        colors: {
          ...base.colors,
          primary: colors.foreground,
          background: colors.background,
          card: colors.surface,
          text: colors.foreground,
          border: colors.border,
        },
      }}
    >
      <Stack.Navigator
        initialRouteName="Workspace"
        screenOptions={{
          headerShadowVisible: false,
          statusBarStyle: colors.dark ? 'light' : 'dark',
          headerBackTitle: 'Retour',
          headerStyle: { backgroundColor: colors.backdrop },
          headerTintColor: colors.primary,
          headerTitleStyle: { color: colors.foreground, fontWeight: '600' },
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen
          name="CardScanner"
          component={CardScannerPage}
          options={{ title: 'Scanner une carte' }}
        />
        <Stack.Screen name="Workspace" component={MainTabs} options={{ headerShown: false }} />
        <Stack.Screen
          name="DepositDetail"
          component={DepositDetailPage}
          options={{ title: 'Dépôt-vente' }}
        />
        <Stack.Screen
          name="PurchaseDetail"
          component={PurchaseDetailPage}
          options={{ title: 'Rachat' }}
        />
        <Stack.Screen name="SaleDetail" component={SaleDetailPage} options={{ title: 'Vente' }} />
        <Stack.Screen
          name="StockDetail"
          component={StockDetailPage}
          options={{ title: 'Article' }}
        />
        <Stack.Screen
          name="ContactDetail"
          component={ContactDetailPage}
          options={{ title: 'Contact' }}
        />
        <Stack.Screen
          name="ContactEditor"
          component={ContactEditorPage}
          options={{ title: 'Fiche contact' }}
        />
        {secondaryPages.map((id) => (
          <Stack.Screen key={id} name={id} options={{ title: pages[id].title }}>
            {() => <WorkspacePage id={id} />}
          </Stack.Screen>
        ))}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
