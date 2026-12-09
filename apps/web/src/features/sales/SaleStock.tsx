import { conditionLabel, languageLabel } from '../../lib/cardLabels';
import { ScanLine } from 'lucide-react';
import './sales-workspace.css';
import { saleEntriesTotal } from '../../../../../packages/domain/src/saleEntry';
import { ItemThumbnail } from '../stock/ItemThumbnail';
import { API } from '../../realtime';
import { useState } from 'react';
import { StockFilters } from '../stock/StockFilters';
import { BasketScanner } from './BasketScanner';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../../providers/AuthProvider';
import { useReadPage } from '../../useReadPage';
import { useCart } from './CartProvider';
import type { Item } from '../../models';
import { PageHeading } from '../../components/workspace/PageHeading';
import { PageSearch } from '../../components/workspace/PageSearch';
import { LoadState } from '../../components/workspace/LoadState';
import { Pagination } from '../../components/workspace/Pagination';
import { Button } from '../../components/ui/button';
import { formatMoney } from '../../shopFormat';
export function SaleStock() {
  const [filters, setFilters] = useState<Record<string, string>>({}),
    [cameraRequest, setCameraRequest] = useState(0);
  const { request } = useAuth(),
    [params] = useSearchParams(),
    { cart, add, update, error } = useCart();
  const data = useReadPage<Item>(
    request,
    '/stock',
    { search: params.get('q') ?? '', ...filters },
    true,
  );
  const total = saleEntriesTotal(cart.rows);
  return (
    <div className="sale-workspace">
      <PageHeading
        title="Vendre"
        description="Recherchez un article, ajoutez-le au panier puis encaissez."
      >
        <Button asChild variant="outline">
          <Link to="/admin/sales/history">Historique</Link>
        </Button>
      </PageHeading>
      <div className="sale-tools">
        <div className="sale-search-scan">
          <PageSearch label="Rechercher dans le stock" />
          <Button
            size="icon"
            aria-label="Scanner une étiquette"
            title="Scanner une étiquette"
            disabled={!!cart.submitted || !!cart.confirmed}
            onClick={() => setCameraRequest((value) => value + 1)}
          >
            <ScanLine aria-hidden="true" size={24} />
          </Button>
        </div>
        <BasketScanner
          cameraRequest={cameraRequest}
          request={request}
          basketIds={cart.rows.map((row) => row.itemId)}
          disabled={!!cart.submitted || !!cart.confirmed}
          onAdd={(item: Item) => {
            if (!!cart.submitted || !!cart.confirmed || cart.rows.length >= 100) return 'blocked';
            add(item);
            return 'added';
          }}
        />
        <StockFilters value={filters} onChange={setFilters} />
        <div className="sale-cart-summary" aria-label="Résumé du panier">
          <span>
            <strong>
              {cart.rows.length} article{cart.rows.length > 1 ? 's' : ''}
            </strong>{' '}
            · {total === null ? 'Prix à compléter' : formatMoney(total)}
          </span>
          <Button asChild>
            <Link to="/admin/sales/cart">
              {cart.submitted ? 'Reprendre la vente' : 'Voir le panier'}
            </Link>
          </Button>
        </div>
      </div>
      <LoadState error={error} />
      <LoadState
        loading={data.busy}
        error={data.error}
        retry={data.reload}
        empty={!data.busy && !data.items.length ? 'Aucun article dans cette page.' : undefined}
      />
      {cart.submitted && (
        <p role="status">Une vente est en cours de confirmation. Reprenez-la depuis le panier.</p>
      )}
      <div className="record-list">
        {data.items.map((item) => {
          const selected = cart.rows.find((row) => row.itemId === item._id);
          const maximum =
            item.origin === 'supplier' ? (item.quantity ?? 0) : item.quantity === 0 ? 0 : 1;
          return (
            <article className="record-row sale-stock-row" key={item._id}>
              <div style={{ width: 64, flexShrink: 0 }}>
                <ItemThumbnail {...item} apiBase={API} />
              </div>
              <span>
                <Link to={`/admin/stock/${encodeURIComponent(item._id)}`}>
                  <strong>{item.name}</strong>
                </Link>
                <small>{[item.series, item.identifier].filter(Boolean).join(' · ')}</small>
                <small>
                  {[
                    languageLabel(item.language),
                    conditionLabel(item.condition),
                    [item.gradingCompany, item.gradingGrade].filter(Boolean).join(' '),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                <small>
                  Réf. {item.publicId || item._id.slice(-8)} · {maximum} disponible
                  {maximum > 1 ? 's' : ''}
                </small>
              </span>
              <strong>
                {item.askingPriceCents == null
                  ? 'Prix à définir'
                  : formatMoney(item.askingPriceCents)}
              </strong>
              {selected && (
                <Button
                  variant="outline"
                  aria-label={`Retirer une unité de ${item.name}`}
                  disabled={!!cart.submitted || !!cart.confirmed}
                  onClick={() =>
                    update({
                      rows: cart.rows.flatMap((row) =>
                        row.itemId !== item._id
                          ? [row]
                          : Number(row.quantity) > 1
                            ? [{ ...row, quantity: String(Number(row.quantity) - 1) }]
                            : [],
                      ),
                    })
                  }
                >
                  −
                </Button>
              )}
              <Button
                disabled={
                  !!cart.submitted ||
                  !!cart.confirmed ||
                  maximum < 1 ||
                  Number(selected?.quantity ?? 0) >= maximum ||
                  (!selected && cart.rows.length >= 100)
                }
                onClick={() => add(item)}
              >
                {selected ? `${selected.quantity} au panier` : 'Ajouter'}
              </Button>
            </article>
          );
        })}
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
