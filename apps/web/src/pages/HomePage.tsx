import { ChevronRight } from 'lucide-react';
import DashboardInsights from '../features/dashboard/DashboardInsights';
import { useNavigate } from 'react-router';
import type { ActivityHistoryPage } from '../../../../packages/domain/src/history';
import { Link } from 'react-router';
import { useResource } from '../hooks/useResource';
import { useAuth } from '../providers/AuthProvider';
import { useReadPage } from '../useReadPage';
import type { Purchase } from '../models';
import { formatMoney, formatDate } from '../shopFormat';
import { DestinationLink } from '../components/workspace/DestinationLink';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
type Summary = {
  salesCents: number;
  pendingCents: number;
  dueCents: number;
  net: number;
  unknownCostCount?: number;
  unknownGiftCostCount?: number;
};
export function HomePage() {
  const { request } = useAuth(),
    navigate = useNavigate();
  const summary = useResource<{ summary: Summary }>('/dashboard/summary');
  const pending = useReadPage<Purchase>(request, '/purchases', { status: 'pending' }, true);
  const recentSales = useResource<ActivityHistoryPage>('/activity/sales?size=5'),
    recentPurchases = useResource<ActivityHistoryPage>('/activity/purchases?size=5');
  const recent = [...(recentSales.data?.items ?? []), ...(recentPurchases.data?.items ?? [])]
    .sort((a, b) => b.recordedAt - a.recordedAt)
    .slice(0, 5);
  return (
    <>
      <PageHeading title="Aujourd’hui" description="Votre boutique, en un coup d’œil." />
      <div className="quick-actions home-quick-actions">
        <DestinationLink id="cashbook" />
        <DestinationLink id="sell" />
        <DestinationLink id="purchaseContact" />
        <DestinationLink id="newDeposit" />
      </div>

      <section className="home-status" aria-label="Suivi de la boutique">
        <p>Suivi de la boutique · tout l’historique</p>
        <LoadState error={summary.error} retry={summary.reload} />
        <div>
          <Link to="/admin/sales/history?paymentStatus=pending">
            <span className="home-metric-label">
              À encaisser
              <ChevronRight size={14} aria-hidden="true" />
            </span>
            <strong>{summary.data ? formatMoney(summary.data.summary.pendingCents) : '—'}</strong>
          </Link>
          <Link to="/admin/consignments/payouts">
            <span className="home-metric-label">
              À reverser
              <ChevronRight size={14} aria-hidden="true" />
            </span>
            <strong>{summary.data ? formatMoney(summary.data.summary.dueCents) : '—'}</strong>
          </Link>
          <Link to="/admin/sales/history">
            <span className="home-metric-label">
              Ventes encaissées
              <ChevronRight size={14} aria-hidden="true" />
            </span>
            <strong>{summary.data ? formatMoney(summary.data.summary.salesCents) : '—'}</strong>
          </Link>
        </div>
      </section>
      <div className="home-overview">
        <section className="page-section">
          <h2>Rachats à terminer</h2>
          <LoadState
            loading={pending.busy}
            error={pending.error}
            retry={pending.reload}
            empty={
              !pending.busy && !pending.items.length
                ? 'Aucun rachat en attente dans cette page.'
                : undefined
            }
          />
          <div className="record-list">
            {pending.items.slice(0, 3).map((row) => (
              <Link
                className="record-row"
                key={row._id}
                to={`/admin/purchases/${encodeURIComponent(row._id)}`}
              >
                <span>
                  <strong>{row.sellerName}</strong>
                  <small>
                    {row.reference} · {formatDate(row.occurredAt)}
                  </small>
                </span>
                <span>Reprendre →</span>
              </Link>
            ))}
          </div>
          <Link to="/admin/purchases">Tous les rachats →</Link>
        </section>
        <section className="page-section">
          <h2>Dernières ventes et rachats</h2>
          <LoadState
            loading={recentSales.loading || recentPurchases.loading}
            error={recentSales.error || recentPurchases.error}
            retry={() => {
              recentSales.reload();
              recentPurchases.reload();
            }}
            empty={
              !recentSales.loading && !recentPurchases.loading && !recent.length
                ? 'Aucune opération récente.'
                : undefined
            }
          />
          <div className="record-list">
            {recent.map((row) => (
              <Link
                className="record-row"
                key={`${row.source}:${row._id}`}
                to={
                  row.source === 'sales'
                    ? `/admin/sales/history/${encodeURIComponent(row._id)}`
                    : `/admin/purchases/${encodeURIComponent(row._id)}`
                }
              >
                <span>
                  <strong>{row.title}</strong>
                  <small>
                    {[
                      row.source === 'sales' ? 'Vente' : 'Rachat',
                      row.sellerName,
                      row.source === 'sales' ? `Réf. ${row._id.slice(-8)}` : row.reference && !row.title.includes(row.reference) ? row.reference : undefined,
                      formatDate(row.recordedAt),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    {row.status === 'cancelled'
                      ? ' · Annulé'
                      : row.status === 'pending'
                        ? ' · À terminer'
                        : ''}
                  </small>
                </span>
                <span>{row.amountCents === null ? 'Voir' : formatMoney(row.amountCents)}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>
      <details className="dashboard-details">
        <summary>Bilan de la boutique · cash et potentiel du stock</summary>
        <DashboardInsights
          request={request}
          onOpenConsignments={() => navigate('/admin/consignments/payouts')}
        />
      </details>
      <div className="destination-grid">
        <DestinationLink id="stock" />
        <DestinationLink id="activity" />
        <DestinationLink id="capital" />
      </div>
    </>
  );
}
