import { Link } from 'react-router';
import type { Item } from '../../models';
import { API } from '../../realtime';
import { formatMoney } from '../../shopFormat';
import { conditionLabel, languageLabel } from '../../lib/cardLabels';
import { ItemThumbnail } from './ItemThumbnail';
import './stock-item-card.css';

export function StockItemCard({ item, search }: { item: Item; search: string }) {
  const characteristics = [
    languageLabel(item.language),
    conditionLabel(item.condition),
    [item.gradingCompany, item.gradingGrade?.replace('.', ',')].filter(Boolean).join(' '),
  ].filter(Boolean);
  const availability =
    item.origin === 'supplier'
      ? item.quantity == null
        ? 'Quantité non renseignée'
        : `${item.quantity} en stock`
      : ({ available: 'Disponible', sold: 'Vendu', cancelled: 'Annulé', pending: 'En attente' }[
          item.status
        ] ?? item.status);
  return (
    <Link
      className="product-card stock-item-card"
      to={`/admin/stock/${encodeURIComponent(item._id)}`}
      state={{ stockSearch: search }}
    >
      <div className="product-picture">
        <ItemThumbnail {...item} apiBase={API} />
      </div>
      <div>
        <h2>{item.name}</h2>
        <p>
          {[item.series, item.identifier].filter(Boolean).join(' · ') || 'Article de la boutique'}
        </p>
        {!!characteristics.length && (
          <p className="stock-item-characteristics">{characteristics.join(' · ')}</p>
        )}
        <div className="product-meta">
          <strong>
            {item.askingPriceCents == null ? 'Prix à définir' : formatMoney(item.askingPriceCents)}
          </strong>
          <span>{availability}</span>
        </div>
        <p className="stock-item-reference">Réf. {item.publicId || item._id.slice(-8)}</p>
      </div>
    </Link>
  );
}
