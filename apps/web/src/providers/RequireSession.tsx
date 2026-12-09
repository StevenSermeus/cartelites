import { CartProvider } from '../features/sales/CartProvider';
import { PurchaseDraftProvider } from '../features/purchases/PurchaseDraftProvider';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';
import { LoadState } from '../components/workspace/LoadState';
export function RequireSession() {
  const auth = useAuth(),
    location = useLocation();
  if (auth.error || !auth.status)
    return (
      <main className="connection-layout">
        <LoadState loading={!auth.error} error={auth.error} retry={() => void auth.verify()} />
      </main>
    );
  if (!auth.status.authenticated)
    return (
      <Navigate
        to={`/connexion?next=${encodeURIComponent(location.pathname + location.search)}`}
        replace
      />
    );
  return (
    <PurchaseDraftProvider key={`${auth.status.accountId}:${auth.epoch}`}>
      <CartProvider>
        <Outlet />
      </CartProvider>
    </PurchaseDraftProvider>
  );
}
