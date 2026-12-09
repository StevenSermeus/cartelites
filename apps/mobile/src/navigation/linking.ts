import type { LinkingOptions } from '@react-navigation/native';
import { pages, primaryPages, type PageId } from '@tcg-marge/navigation';
import type { RootStack } from './types';
const secondaryScreens = Object.fromEntries(
  (Object.keys(pages) as PageId[])
    .filter((id) => !(primaryPages as readonly string[]).includes(id))
    .map((id) => [id, pages[id].path.slice(1)]),
);
export const linking: LinkingOptions<RootStack> = {
  prefixes: ['cartelites://', 'cartelites-dev://'],
  config: {
    initialRouteName: 'Workspace',
    screens: {
      Workspace: {
        path: '',
        initialRouteName: 'home',
        screens: Object.fromEntries(primaryPages.map((id) => [id, pages[id].path.slice(1)])),
      },
      ...secondaryScreens,
      CardScanner: 'admin/scanner',
      DepositDetail: 'admin/consignments/:id',
      PurchaseDetail: 'admin/purchases/:id',
      SaleDetail: 'admin/sales/history/:id',
      StockDetail: 'admin/stock/:id',
      ContactDetail: 'admin/clients/:id',
      ContactEditor: 'admin/clients/:id/edit',
    },
  },
};
