import { SaleStock } from '../features/sales/SaleStock';
import { CartReview } from '../features/sales/CartReview';
import { SalesHistory } from '../features/sales/SalesHistory';
import { Conflicts } from '../features/sales/Conflicts';
export function SalesPage({
  id = 'sell',
}: {
  id?: 'sell' | 'cart' | 'salesHistory' | 'conflicts';
}) {
  return id === 'cart' ? (
    <CartReview />
  ) : id === 'salesHistory' ? (
    <SalesHistory />
  ) : id === 'conflicts' ? (
    <Conflicts />
  ) : (
    <SaleStock />
  );
}
