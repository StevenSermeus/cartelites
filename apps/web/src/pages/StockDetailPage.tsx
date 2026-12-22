import { conditionLabel, languageLabel } from '../lib/cardLabels';
import { LabelStatusBadge, ShareCardDialog, LabelPrintDialog } from '../features/labels/CardLabels';
import { useState } from 'react';
import { Link, useParams, useNavigate, useLocation } from 'react-router';
import { useResource } from '../hooks/useResource';
import { useAuth } from '../providers/AuthProvider';
import { useItemUpload } from '../hooks/useItemUpload';
import { API } from '../realtime';
import type { Item } from '../models';
import { formatMoney, formatDate } from '../shopFormat';
import { Button } from '../components/ui/button';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { ManualCatalogLink } from '../features/stock/ManualCatalogLink';
import { ProductEditor } from '../features/stock/ProductEditor';
import { StockTraceability } from '../features/stock/StockTraceability';
import { ProductGallery } from '../features/stock/ProductGallery';
import { useCart } from '../features/sales/CartProvider';
import { MarketPrices } from '../features/stock/MarketPrices';
import { CardmarketLink } from '../features/stock/CardmarketLink';
export function StockDetailPage() {
  const { cart, add } = useCart(),
    navigate = useNavigate(),
    location = useLocation();
  const stockSearch =
    typeof location.state?.stockSearch === 'string'
      ? new URLSearchParams(location.state.stockSearch).toString()
      : '';
  const { id = '' } = useParams(),
    { request } = useAuth(),
    upload = useItemUpload();
  const product = useResource<{ item: Item; photos: { _id: string; filename: string }[] }>(
    `/stock/${encodeURIComponent(id)}/lots`,
  );
  const [mapping, setMapping] = useState(false);
  const [editing, setEditing] = useState(false),
    [sharing, setSharing] = useState(false),
    [printing, setPrinting] = useState(false),
    [notice, setNotice] = useState('');
  const item = product.data?.item;
  return (
    <>
      <Link className="back-link" to={`/admin/stock${stockSearch ? `?${stockSearch}` : ''}`}>
        ← Retour au stock
      </Link>
      <LoadState loading={product.loading} error={product.error} retry={product.reload} />
      {item && (
        <>
          <PageHeading
            title={item.name}
            description={[
              item.series,
              item.identifier,
              languageLabel(item.language),
              conditionLabel(item.condition),
              `Réf. ${item.publicId || item._id.slice(-8)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            <Button onClick={() => setEditing(true)}>Modifier l’article</Button>
            {(item.productType === 'card' || !item.productType) &&
              item.tcg !== 'other' &&
              item.status === 'available' && (
                <Button variant="outline" onClick={() => setMapping(true)}>
                  {item.catalogueReference || item.catalogueCardId
                    ? 'Modifier l’association'
                    : 'Associer au catalogue'}
                </Button>
              )}
          </PageHeading>
          <div className="detail-grid">
            <ProductGallery
              name={item.name}
              referenceImages={item.catalogueImageUrl ? [item.catalogueImageUrl] : []}
              images={[
                ...(product.data?.photos ?? []).map(
                  (photo) => `${API}/attachments/${encodeURIComponent(photo._id)}/download`,
                ),
                ...(item.catalogueImageUrl ? [item.catalogueImageUrl] : []),
              ]}
            />
            <section className="detail-panel">
              <h2>
                {item.askingPriceCents == null
                  ? 'Prix à définir'
                  : formatMoney(item.askingPriceCents)}
              </h2>
              <CardmarketLink item={item} request={request} />
              <p>{item.description || 'Aucune description renseignée.'}</p>
              <dl className="facts">
                <dt>Disponibilité</dt>
                <dd>
                  {(
                    {
                      available: 'Disponible',
                      sold: 'Vendu',
                      cancelled: 'Annulé',
                      pending: 'En attente',
                    } as Record<string, string>
                  )[item.status] ?? item.status}
                </dd>
                {item.quantity != null && (
                  <>
                    <dt>Quantité actuelle</dt>
                    <dd>{item.quantity}</dd>
                  </>
                )}
                <dt>Origine</dt>
                <dd>
                  {item.exchangeId ? 'Échange' : (
                    {
                      supplier: 'Fournisseur',
                      consignment: 'Dépôt-vente',
                      purchase: 'Rachat',
                    } as Record<string, string>
                  )[item.origin ?? 'purchase'] ?? 'Rachat'}
                </dd>
                {item.exchangeId && <><dt>Échange d’origine</dt><dd><Link to={`/admin/exchanges?id=${item.exchangeId}`}>Voir le bordereau et le coût transmis</Link></dd><dt>Valeur de trade du lot reçu</dt><dd>{formatMoney(item.tradeValueCents ?? 0)}</dd></>}
                <dt>Valorisation du stock</dt>
                <dd>{item.excludedFromStockValuation ? 'Collection personnelle' : 'Inclus dans le bilan'}</dd>
                <dt>Coût d’acquisition</dt>
                <dd>
                  {item.origin === 'supplier' ? 'Selon les lots d’entrée ci-dessous' : item.purchasePriceCents == null
                    ? 'Non renseigné'
                    : formatMoney(item.purchasePriceCents)}
                </dd>
                <dt>Acquisition</dt>
                <dd>
                  {item.purchaseOccurredAt ? formatDate(item.purchaseOccurredAt) : 'Non renseignée'}
                </dd>
                <dt>Catalogue</dt>
                <dd>{item.hiddenFromCatalogue ? 'Masqué' : 'Visible'}</dd>
                <dt>Gradation</dt>
                <dd>
                  {[item.gradingCompany, item.gradingGrade, item.gradingCertificate]
                    .filter(Boolean)
                    .join(' · ') || 'Non gradé'}
                </dd>
              </dl>
              <Button
                variant="outline"
                disabled={
                  item.status !== 'available' ||
                  !!cart.submitted ||
                  !!cart.confirmed ||
                  (cart.rows.length >= 100 && !cart.rows.some((row) => row.itemId === item._id))
                }
                onClick={() => {
                  add(item);
                  navigate('/admin/sales/cart');
                }}
              >
                Ajouter cet article au panier
              </Button>
            </section>
          </div>
          <div className="filter-bar">
            <LabelStatusBadge item={item} />
            <Button variant="outline" onClick={() => setSharing(true)}>
              Partager le lien et le QR code
            </Button>
            <Button
              variant="outline"
              disabled={item.status !== 'available'}
              onClick={() => setPrinting(true)}
            >
              Imprimer / réimprimer l’étiquette
            </Button>
          </div>
          <p role="status">{notice}</p>
          {sharing && (
            <ShareCardDialog item={item} request={request} onClose={() => setSharing(false)} />
          )}
          {printing && (
            <LabelPrintDialog
              print={{ mode: 'items', itemIds: [id] }}
              request={request}
              onClose={() => setPrinting(false)}
              onRecorded={(message) => {
                setNotice(message);
                product.reload();
              }}
            />
          )}
          <section className="feature-surface">
            <StockTraceability itemId={id} request={request} />
            <MarketPrices item={item} request={request} />
          </section>
          {mapping && (
            <ManualCatalogLink
              item={item}
              request={request}
              onClose={() => setMapping(false)}
              onChanged={(message) => {
                product.reload();
                setNotice(message ?? '');
              }}
            />
          )}
          {editing && (
            <div className="feature-surface">
              <ProductEditor
                itemId={id}
                request={request}
                apiBase={API}
                upload={upload}
                onChanged={async () => {
                  product.reload();
                }}
                onClose={() => setEditing(false)}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}
