import { SaleStock } from '../features/sales/SaleStock';
import { CartReview } from '../features/sales/CartReview';
import { SalesHistory } from '../features/sales/SalesHistory';
import { Conflicts } from '../features/sales/Conflicts';
export function SalesPage({
  id = 'sell',
}: {
  id?: 'sell' | 'cart' | 'salesHistory' | 'conflicts';
}) {
  if (id === 'cart') return <CartReview />;
  if (id === 'salesHistory') return <SalesHistory />;
  if (id === 'conflicts') return <Conflicts />;
  return <SaleStock />;
}
