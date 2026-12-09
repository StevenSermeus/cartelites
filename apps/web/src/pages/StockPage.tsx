import { StockItemCard } from '../features/stock/StockItemCard';
import { BulkVisibility } from '../features/stock/BulkVisibility';
import { StockFilters } from '../features/stock/StockFilters';
import { stockFilterChoices, stockFilterText } from '../../../../packages/domain/src/stockFilters';
import { InventoryPage } from './InventoryPage';
import { LabelsPage } from './LabelsPage';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../providers/AuthProvider';
import { useReadPage } from '../useReadPage';
import type { Item } from '../models';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { LoadState } from '../components/workspace/LoadState';
import { Pagination } from '../components/workspace/Pagination';
import { Button } from '../components/ui/button';
export function StockPage({ id = 'stock' }: { id?: 'stock' | 'inventory' | 'labels' }) {
  if (id === 'inventory') return <InventoryPage />;
  if (id === 'labels') return <LabelsPage />;
  return <StockList />;
}
function StockList() {
  const { request } = useAuth(),
    [params, setParams] = useSearchParams();
  const filter = Object.fromEntries(
    [...stockFilterChoices, ...stockFilterText].map((field) => [
      field.key,
      params.get(field.key) ?? '',
    ]),
  );
  const data = useReadPage<Item>(
    request,
    '/stock',
    {
      ...Object.fromEntries(Object.entries(filter).filter(([, value]) => !!value)),
      search: params.get('q') ?? '',
    },
    true,
    0,
    true,
  );
  return (
    <div className="stock-workspace">
      <PageHeading title="Stock" description="Retrouvez vos articles et gérez leur présentation.">
        <Button asChild>
          <Link to="/admin/inventory-operations">Entrées et sorties</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/admin/stock/labels">Étiquettes</Link>
        </Button>
      </PageHeading>
      <div className="sticky-search">
        <PageSearch label="Nom, série ou numéro de carte" />
      </div>
      <div className="stock-tools">
        <StockFilters
          value={filter}
          onChange={(value) =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                for (const field of [...stockFilterChoices, ...stockFilterText]) {
                  if (value[field.key]) next.set(field.key, value[field.key]);
                  else next.delete(field.key);
                }
                return next;
              },
              { replace: true },
            )
          }
        />
        <BulkVisibility items={data.items} onSaved={data.reload} />
      </div>
      <LoadState
        loading={data.busy}
        error={data.error}
        retry={data.reload}
        empty={
          !data.busy && !data.items.length
            ? data.hasNext
              ? 'Aucun article sur cette page. Continuez avec Suivant.'
              : 'Aucun article affiché. Modifiez la recherche ou les filtres.'
            : undefined
        }
      />
      {!data.busy && !data.error && data.items.length > 0 && (
        <p className="muted-note" role="status">
          {data.items.length} article{data.items.length > 1 ? 's' : ''} affiché
          {data.items.length > 1 ? 's' : ''}
        </p>
      )}
      <div className="product-grid">
        {data.items.map((item) => (
          <StockItemCard key={item._id} item={item} search={params.toString()} />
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
    </div>
  );
}
