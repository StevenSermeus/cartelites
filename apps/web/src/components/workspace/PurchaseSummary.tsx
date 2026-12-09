import { Link } from 'react-router';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/card';
import { usePurchaseDraft } from '../../features/purchases/PurchaseDraftProvider';
import { purchaseEntriesTotal } from '../../../../../packages/domain/src/purchaseEntry';
import { formatMoney } from '../../shopFormat';
export function PurchaseSummary() {
  const { draft, error } = usePurchaseDraft(),
    total = purchaseEntriesTotal(draft.rows);
  const amount = total === null ? 'Prix à compléter' : formatMoney(total);
  const content = (
    <>
      <p>{draft.rows.length} carte(s) dans ce rachat.</p>
      <p className="line-total">
        À verser : <strong>{amount}</strong>
      </p>
      {draft.rows.length > 0 && (
        <Link className="back-link" to="/admin/purchases/new/review">
          Vérifier le rachat →
        </Link>
      )}
      <p className="muted-note">
        {error
          ? 'Sauvegarde locale indisponible : gardez cette page ouverte.'
          : 'Brouillon conservé sur cet appareil.'}
      </p>
    </>
  );
  return (
    <aside className="purchase-summary">
      <Card className="purchase-summary-desktop">
        <CardHeader>
          <CardTitle>Votre rachat</CardTitle>
        </CardHeader>
        <CardContent>{content}</CardContent>
      </Card>
      <details className="purchase-summary-compact">
        <summary>
          {amount}
          <span>{draft.rows.length} carte(s) · récapitulatif</span>
        </summary>
        <div>{content}</div>
      </details>
    </aside>
  );
}
