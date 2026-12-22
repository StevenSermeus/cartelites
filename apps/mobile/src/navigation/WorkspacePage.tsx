import { Text } from 'react-native';
import { ExchangesPage } from '../pages/ExchangesPage';
import { CashbookPage } from '../pages/CashbookPage';
import { CapitalPage } from '../pages/CapitalPage';
import { SectionLayout } from '../layouts/SectionLayout';
import type { PageId } from '@tcg-marge/navigation';
import { HomePage } from '../pages/HomePage';
import { PurchaseStepPage } from '../pages/PurchaseStepPage';
import { SalesPage } from '../pages/SalesPage';
import { StockPage } from '../pages/StockPage';
import { ActivityPage } from '../pages/ActivityPage';
import { MorePage } from '../pages/MorePage';
import { PurchasesPage } from '../pages/PurchasesPage';
import { DepositsPage } from '../pages/DepositsPage';
import { ContactsPage } from '../pages/ContactsPage';
import { DocumentsPage } from '../pages/DocumentsPage';
import { ExportsPage } from '../pages/ExportsPage';
import { SettingsPage } from '../pages/SettingsPage';

export function WorkspacePage({ id }: { id: PageId }) {
  switch (id) {
    case 'exchanges': return <ExchangesPage />;
    case 'cashbook':
      return <CashbookPage />;
    case 'capital':
      return <CapitalPage />;
    case 'bilan':
      return <SectionLayout id={id} />;
    case 'home':
      return <HomePage />;
    case 'sell':
    case 'cart':
    case 'salesHistory':
    case 'conflicts':
      return <SalesPage id={id} />;
    case 'stock':
    case 'inventory':
    case 'labels':
      return <StockPage id={id} />;
    case 'activity':
    case 'purchaseHistory':
      return <ActivityPage id={id} />;
    case 'more':
      return <MorePage id={id} />;
    case 'purchases':
      return <PurchasesPage id={id} />;
    case 'deposits':
    case 'newDeposit':
    case 'payouts':
      return <DepositsPage id={id} />;
    case 'contacts':
      return <ContactsPage id={id} />;
    case 'documents':
      return <DocumentsPage id={id} />;
    case 'exports':
      return <ExportsPage id={id} />;
    case 'cardmarket':
      return <SectionLayout id={id}><Text>Les comptes et diagnostics Cardmarket se configurent depuis les réglages de l’application web.</Text></SectionLayout>;
    case 'settings':
    case 'account':
    case 'signature':
    case 'appearance':
    case 'grading':
    case 'finance':
      return <SettingsPage id={id} />;
    case 'purchaseContact':
    case 'purchaseCards':
    case 'purchaseReview':
      return <PurchaseStepPage id={id} />;
    default: {
      const unreachable: never = id;
      return unreachable;
    }
  }
}
