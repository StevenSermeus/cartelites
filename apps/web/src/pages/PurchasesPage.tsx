import '../features/purchases/purchase-list.css';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router';
import { useAuth } from '../providers/AuthProvider';
import { useReadPage } from '../useReadPage';
import type { Purchase } from '../models';
import { usePurchaseDraft } from '../features/purchases/PurchaseDraftProvider';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { ReadPagination } from '../components/workspace/ReadPagination';
import { LoadState } from '../components/workspace/LoadState';
import { Button } from '../components/ui/button';
import { formatDate, formatMoney } from '../shopFormat';
export function PurchasesPage({ id = 'purchases' }: { id?: 'purchases' | 'purchaseHistory' }) {
  const { request } = useAuth(),
    [params, setParams] = useSearchParams(),
    navigate = useNavigate(),
    drafts = usePurchaseDraft();
  const location = useLocation();
  const savedDrafts = drafts.drafts.filter((draft) => draft.sellerId || draft.rows.length);
  const data = useReadPage<Purchase>(
    request,
    '/purchases',
    { search: params.get('q') ?? '', status: params.get('status') ?? 'all' },
    true,
  );
  return (
    <section className="purchases-page">
      <PageHeading
        title={id === 'purchaseHistory' ? 'Historique des rachats' : 'Rachats'}
        description={
          id === 'purchaseHistory'
            ? 'Retrouvez les dossiers enregistrés et leur état.'
            : 'Retrouvez vos dossiers et vos brouillons.'
        }
      >
        <Button
          onClick={() => {
            drafts.create();
            navigate('/admin/purchases/new/contact');
          }}
        >
          Nouveau rachat
        </Button>
      </PageHeading>
      <LoadState error={drafts.error} />
      {id !== 'purchaseHistory' && savedDrafts.length > 0 && (
        <details className="purchase-drafts">
          <summary>
            Brouillons sur cet appareil <span>{savedDrafts.length}</span>
          </summary>
          <div className="record-list">
            {savedDrafts.map((draft) => (
              <button
                type="button"
                className="record-row"
                key={draft.id}
                onClick={() => {
                  drafts.select(draft.id);
                  navigate(
                    draft.sellerId ? '/admin/purchases/new/cards' : '/admin/purchases/new/contact',
                  );
                }}
              >
                <span>
                  <strong>{draft.reference || 'Rachat en préparation'}</strong>
                  <small>
                    {draft.date.split('-').reverse().join('/')} · {draft.rows.length} article
                    {draft.rows.length > 1 ? 's' : ''}
                  </small>
                </span>
                <span>Reprendre →</span>
              </button>
            ))}
          </div>
        </details>
      )}
      <div className="sticky-search purchase-list-controls">
        <PageSearch label="Contact ou référence du rachat" placeholder="Contact ou référence" />
        <div className="filter-bar">
          <label>
            Statut
            <select
              value={params.get('status') ?? 'all'}
              onChange={(event) =>
                setParams(
                  (previous) => {
                    const next = new URLSearchParams(previous);
                    next.set('status', event.target.value);
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              <option value="all">Tous</option>
              <option value="pending">À terminer</option>
              <option value="active">Validés</option>
              <option value="cancelled">Annulés</option>
            </select>
          </label>
        </div>
      </div>
      <div className="purchase-list-caption">
        <span aria-live="polite">
          {data.busy
            ? 'Recherche…'
            : `${data.items.length} dossier${data.items.length > 1 ? 's' : ''} sur cette page`}
        </span>
        <span>Derniers dossiers créés en premier</span>
      </div>
      <div className="record-list purchase-records">
        {data.items.map((row) => (
          <Link
            className="record-row"
            key={row._id}
            to={`/admin/purchases/${encodeURIComponent(row._id)}`}
            state={{ purchaseListPath: location.pathname, purchaseListSearch: params.toString() }}
          >
            <span className="purchase-record-identity">
              <strong>{row.sellerName}</strong>
              <small>
                {row.reference} · Rachat du {formatDate(row.occurredAt)} ·{' '}
                <span style={{ whiteSpace: 'nowrap' }}>
                  {row.items?.length ?? 0}
                  {row.hasMoreItems ? '+' : ''} article{(row.items?.length ?? 0) > 1 ? 's' : ''}
                </span>
              </small>
            </span>
            <span className="purchase-record-amount">
              <strong>
                {row.hasMoreItems
                  ? 'Voir le détail'
                  : row.items?.every((item) => item.purchasePriceCents != null)
                    ? formatMoney(
                        row.items.reduce((total, item) => total + item.purchasePriceCents!, 0),
                      )
                    : 'Coût à compléter'}
              </strong>
              <small className="purchase-status" data-status={row.status}>
                {row.status === 'pending'
                  ? 'À terminer'
                  : row.status === 'active'
                    ? 'Validé'
                    : row.status === 'cancelled'
                      ? 'Annulé'
                      : row.status}
              </small>
            </span>
          </Link>
        ))}
      </div>
      <ReadPagination data={data} />
    </section>
  );
}
