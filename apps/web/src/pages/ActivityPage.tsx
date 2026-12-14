import { RefreshCw } from 'lucide-react';
import '../features/history/activity.css';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import {
  type ActivityHistoryPage,
  type ActivityHistoryRow,
  type ActivityHistorySource,
  activityHistorySources,
} from '../../../../packages/domain/src/history';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { LoadState } from '../components/workspace/LoadState';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import {
  type ActivityResult,
  activityEntryKey,
  activityReturns,
  restoredActivity,
} from '../lib/activityReturn';
import { useAuth } from '../providers/AuthProvider';
import { formatDate, formatMoney, shopDateTimestamp } from '../shopFormat';
import { PurchasesPage } from './PurchasesPage';

const labels: Record<ActivityHistorySource, string> = {
  exchanges: 'Échanges',
  purchases: 'Rachats',
  sales: 'Ventes',
  consignments: 'Dépôts',
  payments: 'Reversements',
  events: 'Retours et accords',
  receipts: 'Réceptions fournisseur',
  gifts: 'Dons',
  openings: 'Ouvertures',
};
function destination(row: ActivityHistoryRow) {
  if (row.source === 'exchanges') return `/admin/exchanges?id=${encodeURIComponent(row._id)}`;
  if (row.source === 'purchases') return `/admin/purchases/${encodeURIComponent(row._id)}`;
  if (row.source === 'sales') return `/admin/sales/history/${encodeURIComponent(row._id)}`;
  if (row.source === 'consignments' || row.consignmentId)
    return `/admin/consignments/${encodeURIComponent(row.consignmentId ?? row._id)}`;
  if (row.source === 'payments') return '/admin/consignments/payouts';
  if (row.itemId) return `/admin/stock/${encodeURIComponent(row.itemId)}`;
  return '/admin/inventory-operations';
}
export function ActivityPage({ id = 'activity' }: { id?: 'activity' | 'purchaseHistory' }) {
  const { status, epoch } = useAuth();
  return id === 'purchaseHistory' ? (
    <PurchasesPage id="purchaseHistory" />
  ) : (
    <ActivityFeed key={`${status?.accountId}:${epoch}`} />
  );
}
function ActivityFeed() {
  const location = useLocation();
  const { request } = useAuth(),
    [params, setParams] = useSearchParams(),
    [revision, setRevision] = useState(0);
  const source = params.get('source') ?? 'all',
    query = params.get('q') ?? '',
    from = params.get('from') ?? '',
    to = params.get('to') ?? '',
    key = JSON.stringify([source, query, from, to]);
  const [restored] = useState(() => restoredActivity(request, location));
  const [result, setResult] = useState<ActivityResult>(
      restored?.result ?? { key: '', rows: [], pages: {} },
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(restored?.error ?? ''),
    [retained, setRetained] = useState(!!restored);
  const current = useRef(key);
  current.current = key;
  const generation = useRef(0),
    lock = useRef(false),
    latest = useRef(result);
  latest.current = result;
  const latestError = useRef(error);
  latestError.current = error;
  useLayoutEffect(() => {
    return () => {
      if (latest.current.key !== key) return;
      activityReturns.save(request, activityEntryKey(location), {
        href: location.pathname + location.search,
        result: latest.current,
        scrollY: window.scrollY,
        savedAt: Date.now(),
        error: latestError.current,
      });
    };
  }, [request, location, key]);
  const load = useCallback(
    async (reset = false) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      setError('');
      if (reset) setResult({ key, rows: [], pages: {} });
      const version = ++generation.current;
      try {
        const filters = new URLSearchParams({ size: '15', search: query });
        if (from) {
          const date = shopDateTimestamp(from);
          if (!Number.isFinite(date)) throw new Error('Date de début invalide.');
          filters.set('from', String(date));
        }
        if (to) {
          const date = shopDateTimestamp(to);
          if (!Number.isFinite(date) || (from && to < from))
            throw new Error('Vérifiez la période.');
          const next = new Date(`${to}T12:00:00Z`);
          next.setUTCDate(next.getUTCDate() + 1);
          filters.set('to', String(shopDateTimestamp(next.toISOString().slice(0, 10)) - 1));
        }
        const base =
          reset || latest.current.key !== key ? { key, rows: [], pages: {} } : latest.current;
        const sources = activityHistorySources.filter(
          (value) => (source === 'all' || value === source) && !base.pages[value]?.isDone,
        );
        const responses = await Promise.allSettled(
          sources.map(async (value) => {
            const args = new URLSearchParams(filters);
            const cursor = base.pages[value]?.nextCursor;
            if (cursor) args.set('cursor', cursor);
            return {
              source: value,
              page: await request<ActivityHistoryPage>(`/activity/${value}?${args}`),
            };
          }),
        );
        if (current.current !== key || generation.current !== version) return;
        const rows = new Map(base.rows.map((row) => [`${row.source}:${row._id}`, row])),
          pages = { ...base.pages },
          errors: string[] = [];
        responses.forEach((value, index) => {
          if (value.status === 'rejected') {
            errors.push(
              `${labels[sources[index]]} : ${value.reason instanceof Error ? value.reason.message : 'Chargement impossible'}`,
            );
            return;
          }
          const { source, page } = value.value;
          if (
            page.order !== 'recorded-desc' ||
            !Array.isArray(page.items) ||
            page.items.some((row) => row.source !== source) ||
            (!page.isDone && !page.nextCursor)
          ) {
            errors.push(`${labels[source]} : réponse invalide`);
            return;
          }
          pages[source] = page;
          for (const row of page.items) rows.set(`${source}:${row._id}`, row);
        });
        setResult({
          key,
          rows: [...rows.values()].sort((a, b) => b.recordedAt - a.recordedAt),
          pages,
        });
        setError(errors.join(' · '));
      } catch (reason) {
        if (current.current === key && generation.current === version)
          setError(reason instanceof Error ? reason.message : 'Chargement impossible.');
      } finally {
        if (generation.current === version) {
          lock.current = false;
          setBusy(false);
        }
      }
    },
    [query, from, to, key, source, request],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision explicitly refreshes the activity sources.
  useEffect(() => {
    generation.current++;
    lock.current = false;
    setBusy(false);
    if (revision === 0 && restored?.result === latest.current && restored.result.key === key)
      return;
    setRetained(false);
    setBusy(true);
    setResult({ key, rows: [], pages: {} });
    const timer = setTimeout(() => void load(true), 250);
    return () => {
      clearTimeout(timer);
      generation.current++;
      lock.current = false;
    };
  }, [load, revision]);
  const waiting = busy || result.key !== key;
  const activeFilters = [source !== 'all', !!from, !!to].filter(Boolean).length;
  const rows = result.key === key ? result.rows : [],
    more = activityHistorySources.some(
      (value) => (source === 'all' || source === value) && !result.pages[value]?.isDone,
    );
  function change(field: string, value: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set(field, value);
        return next;
      },
      { replace: true },
    );
  }
  return (
    <section className="activity-page">
      <PageHeading
        title="Activité"
        description="Les opérations de votre boutique, classées par date d’enregistrement."
      />
      <nav className="filter-bar activity-history-links" aria-label="Historiques et suivi">
        <Button asChild variant="outline">
          <Link to="/admin/sales/history">Ventes</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/admin/purchase-history">Rachats</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/admin/sales/conflicts">À régulariser</Link>
        </Button>
      </nav>
      <div className="sticky-search activity-search-tools">
        <PageSearch label="Contact, référence ou article" />
        <details className="activity-filter-panel">
          <summary>
            Filtrer les opérations
            {activeFilters ? ` · ${activeFilters} actif${activeFilters > 1 ? 's' : ''}` : ''}
          </summary>
          <div className="filter-bar">
            <label>
              Opération
              <select value={source} onChange={(event) => change('source', event.target.value)}>
                <option value="all">Toutes</option>
                {activityHistorySources.map((value) => (
                  <option key={value} value={value}>
                    {labels[value]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Du
              <Input
                type="date"
                value={from}
                onChange={(event) => change('from', event.target.value)}
              />
            </label>
            <label>
              Au
              <Input
                type="date"
                value={to}
                onChange={(event) => change('to', event.target.value)}
              />
            </label>
            <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>
              Actualiser
            </Button>
          </div>
        </details>
        {retained && (
          <div className="activity-retained-note" role="status">
            <div>
              <strong>Liste conservée</strong>
              <span>Montants et statuts à actualiser.</span>
            </div>
            <Button
              variant="outline"
              size="icon"
              aria-label="Actualiser la liste depuis le début"
              title="Actualiser la liste depuis le début"
              onClick={() => setRevision((value) => value + 1)}
            >
              <RefreshCw aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
      <LoadState
        loading={waiting}
        error={error}
        retry={() => void load()}
        empty={
          !waiting && !error && !rows.length
            ? more
              ? 'Aucune opération dans les résultats chargés. Chargez la suite pour poursuivre la recherche.'
              : 'Aucune opération ne correspond à cette recherche.'
            : undefined
        }
      />
      <div className="record-list">
        {rows.map((row) => (
          <Link
            className="record-row"
            key={`${row.source}:${row._id}`}
            to={destination(row)}
            state={{
              activityOriginKey: activityEntryKey(location),
              activityDestination: destination(row),
            }}
            onClick={() =>
              activityReturns.save(request, activityEntryKey(location), {
                href: location.pathname + location.search,
                result,
                scrollY: window.scrollY,
                savedAt: Date.now(),
                error,
              })
            }
          >
            <span>
              <strong>{row.title}</strong>
              <small>
                {[
                  labels[row.source],
                  row.sellerName,
                  row.reference
                    ? row.title.includes(row.reference)
                      ? undefined
                      : row.reference
                    : `Réf. ${row._id.slice(-8)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <small>
                Enregistré le {formatDate(row.recordedAt)}
                {row.occurredAt === null
                  ? ' · Date d’opération non renseignée'
                  : formatDate(row.occurredAt) !== formatDate(row.recordedAt)
                    ? ` · Opération du ${formatDate(row.occurredAt)}`
                    : ''}
              </small>
              {row.detailsIncomplete && <small>Historique partiellement renseigné</small>}
            </span>
            <span>
              {row.amountCents === null ? 'Voir le détail' : formatMoney(row.amountCents)}
              <small className="activity-status" data-status={row.status}>
                {(
                  {
                    active: 'Validé',
                    pending: 'En attente',
                    cancelled: 'Annulé',
                    available: 'Disponible',
                    sold: 'Vendu',
                    open: 'En cours',
                    closed: 'Clôturé',
                    completed: 'Terminé',
                    received: 'Encaissé',
                    unknown: 'À vérifier',
                    returned: 'Restitué',
                  } as Record<string, string>
                )[row.status ?? ''] ?? row.status}
              </small>
            </span>
          </Link>
        ))}
      </div>
      {more && (
        <>
          <p className="muted-note">
            Retrouvez les opérations plus anciennes en chargeant la suite.
          </p>
          <Button disabled={waiting} onClick={() => void load()}>
            Charger les opérations suivantes
          </Button>
        </>
      )}
    </section>
  );
}
