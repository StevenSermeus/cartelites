import { CardCatalogPage } from '../features/card-catalog/CardCatalogPage';
import { DepositsPage } from '../pages/DepositsPage';
import { CataloguePage } from '../pages/CataloguePage';
import BuybackPage, { ShopPage } from '../features/public/BuybackPage';
import { LegalPage, type LegalPath } from '../features/public/LegalPages';
import { PublicNotFound } from '../features/public/PublicNotFound';
import { SaleDetailPage } from '../pages/SaleDetailPage';
import { PurchaseDetailPage } from '../pages/PurchaseDetailPage';
import { SignaturePage } from '../pages/SignaturePage';
import { StockDetailPage } from '../pages/StockDetailPage';
import { ContactDetailPage } from '../pages/ContactDetailPage';
import { RequireSession } from '../providers/RequireSession';
import { PasswordResetPage } from '../pages/PasswordResetPage';
import { useSearchParams } from 'react-router';
import { Navigate, Route, Routes } from 'react-router';
import { pages, purchaseSteps, type PageId } from '@tcg-marge/navigation';
import { WorkspaceLayout } from '@/layouts/WorkspaceLayout';
import { PurchaseLayout } from '@/layouts/PurchaseLayout';
import { PublicLayout } from '@/layouts/PublicLayout';
import { HomePage } from '@/pages/HomePage';
import { WorkspacePage } from './WorkspacePage';
import { PurchaseStepPage } from '@/pages/PurchaseStepPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ConnectionPage } from '@/pages/ConnectionPage';
function EntryRoute() {
  const [params] = useSearchParams();
  const token = params.get('reset');
  return (
    <Navigate
      to={token ? `/reinitialisation?reset=${encodeURIComponent(token)}` : '/boutique'}
      replace
    />
  );
}
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<EntryRoute />} />
      <Route path="/login" element={<Navigate to="/connexion" replace />} />
      <Route element={<RequireSession />}>
        <Route element={<WorkspaceLayout />}>
          <Route path="/admin" element={<Navigate to={pages.home.path} replace />} />
          <Route path={pages.home.path} element={<HomePage />} />
          {(Object.keys(pages) as PageId[])
            .filter((id) => id !== 'home' && !purchaseSteps.includes(id))
            .map((id) => (
              <Route key={id} path={pages[id].path} element={<WorkspacePage id={id} />} />
            ))}
          <Route
            path="/admin/purchases/new"
            element={<Navigate to={pages.purchaseContact.path} replace />}
          />
          <Route element={<PurchaseLayout />}>
            {purchaseSteps.map((id) => (
              <Route key={id} path={pages[id].path} element={<PurchaseStepPage id={id} />} />
            ))}
          </Route>
          <Route path="/admin/consignments/:depositId" element={<DepositsPage />} />
          <Route path="/admin/sales/history/:id" element={<SaleDetailPage />} />
          <Route path="/admin/purchases/:id" element={<PurchaseDetailPage />} />
          <Route path="/admin/signature/:kind/:targetId" element={<SignaturePage />} />
          <Route path="/admin/stock/:id" element={<StockDetailPage />} />
          <Route path="/admin/clients/:id" element={<ContactDetailPage />} />
          <Route path="/admin/*" element={<NotFoundPage />} />
        </Route>
      </Route>
      <Route element={<PublicLayout />}>
        <Route path="/boutique" element={<ShopPage />} />
        <Route path="/collections" element={<CardCatalogPage />} />
        <Route path="/sets" element={<CardCatalogPage />} />
        <Route path="/convention" element={<CataloguePage />} />
        <Route path="/convention/:id" element={<CataloguePage />} />
        <Route path="/rachat" element={<BuybackPage />} />
        <Route path="/depot-vente" element={<BuybackPage kind="depot" />} />
        <Route path="/connexion" element={<ConnectionPage />} />
        <Route path="/mot-de-passe-oublie" element={<PasswordResetPage />} />
        <Route path="/reinitialisation" element={<PasswordResetPage />} />
        {['mentions-legales', 'confidentialite', 'cookies'].map((path) => (
          <Route
            key={path}
            path={`/${path}`}
            element={<LegalPage path={`/${path}` as LegalPath} />}
          />
        ))}
        <Route path="*" element={<PublicNotFound />} />
      </Route>
    </Routes>
  );
}
