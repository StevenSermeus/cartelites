import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { pages, purchaseSteps } from '@tcg-marge/navigation';
import { PurchaseSummary } from '@/components/workspace/PurchaseSummary';
export function PurchaseLayout() {
  const { pathname } = useLocation();
  return (
    <section>
      <Link className="back-link" to={pages.purchases.path}>
        <ArrowLeft size={16} />
        Tous les rachats
      </Link>
      <nav className="purchase-steps" aria-label="Étapes du rachat">
        {purchaseSteps.map((id, index) => (
          <NavLink
            className={pathname === pages[id].path ? 'current' : ''}
            key={id}
            to={pages[id].path}
          >
            <span>{index + 1}</span>
            {['Contact', 'Cartes et estimation', 'Vérification'][index]}
          </NavLink>
        ))}
      </nav>
      <div className={pathname.endsWith('/cards') ? 'purchase-layout' : 'purchase-layout-single'}>
        <div>
          <Outlet />
        </div>
        {pathname.endsWith('/cards') && <PurchaseSummary />}
      </div>
    </section>
  );
}
