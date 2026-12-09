import './sale-detail.css';
import { HistoryFilters, salesFilters } from './HistoryFilters';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../../providers/AuthProvider';
import { useReadPage } from '../../useReadPage';
import type { Sale } from '../../models';
import { PageHeading } from '../../components/workspace/PageHeading';
import { PageSearch } from '../../components/workspace/PageSearch';
import { LoadState } from '../../components/workspace/LoadState';
import { Pagination } from '../../components/workspace/Pagination';
import { formatMoney, formatDate } from '../../shopFormat';
import { paymentStatusLabel } from './SalePaymentEditor';
export function SalesHistory() {
  const { request } = useAuth(),
    [params, setParams] = useSearchParams();
  const filter = params.get('paymentStatus') ?? 'all',
    history = salesFilters(params);
  const data = useReadPage<Sale>(
    request,
    '/sales',
    { search: params.get('q') ?? '', paymentStatus: filter, ...history.query },
    !history.error,
  );
  return (
    <>
      <PageHeading
        title="Historique des ventes"
        description="Retrouvez une vente, son ticket et les changements d’encaissement."
      />
      <div className="sticky-search">
        <PageSearch label="Article, client ou référence" />
      </div>
      <details className="detail-panel history-filter-panel">
        <summary>
          Filtres
          {['paymentStatus', 'status', 'origin', 'from', 'to'].filter(
            (key) => params.get(key) && params.get(key) !== 'all',
          ).length
            ? ' · actifs'
            : ''}
        </summary>
        <div className="filter-bar">
          <label>
            Encaissement
            <select
              value={filter}
              onChange={(event) =>
                setParams(
                  (previous) => {
                    const next = new URLSearchParams(previous);
                    next.set('paymentStatus', event.target.value);
                    return next;
                  },
                  { replace: true },
                )
              }
            >
              <option value="all">Tous</option>
              <option value="pending">À encaisser</option>
              <option value="received">Reçu</option>
              <option value="unknown">Non renseigné</option>
            </select>
          </label>
        </div>
        <HistoryFilters />
      </details>
      <p className="history-order">
        Derniers enregistrements d’abord · les dates ci-dessous sont celles des ventes.
      </p>
      <LoadState error={history.error} />
      <LoadState
        loading={data.busy}
        error={data.error}
        retry={data.reload}
        empty={!data.busy && !data.items.length ? 'Aucune vente dans cette page.' : undefined}
      />
      <div className="record-list sales-history-list">
        {data.items.map((sale) => (
          <Link
            className="record-row"
            key={sale._id}
            to={`/admin/sales/history/${encodeURIComponent(sale._id)}`}
            state={{ historySearch: params.toString() }}
          >
            <span>
              <strong>{sale.itemName}</strong>
              <small>
                {formatDate(sale.occurredAt)} · {sale.customerName || 'Client non renseigné'}
                <span className="sale-reference" title={sale._id}>Réf. {sale._id.slice(-8)}</span>
              </small>
            </span>
            <span className="sale-list-amount">
              <strong>{formatMoney(sale.salePriceCents)}</strong>
              <small className="sale-status-badge" data-status={sale.status === 'cancelled' ? 'cancelled' : sale.paymentStatus ?? 'unknown'}>{sale.status === 'cancelled' ? 'Annulée' : paymentStatusLabel(sale)}</small>
            </span>
          </Link>
        ))}
      </div>
      <Pagination
        page={data.number}
        previous={data.previous}
        next={data.next}
        hasPrevious={data.hasPrevious}
        hasNext={data.hasNext}
        busy={data.busy}
      />
    </>
  );
}
