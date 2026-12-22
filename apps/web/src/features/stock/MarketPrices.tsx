import { useEffect, useRef, useState } from 'react';
import type {
  MarketMoney,
  MarketPriceMode,
  MarketPriceQuery,
  MarketPriceResult,
  MarketPriceSource,
} from '../../../../../packages/domain/src/marketPrices';
import type { Request } from '../settings/GradingCompanies';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { refreshStateLabels } from '../../../../../packages/domain/src/marketResearch';
import {
  cardmarketMappedProduct,
  cardmarketMappedVariantFlags,
  cardmarketMappedFinish,
  cardmarketMappingQuery,
  cardmarketProductUrl,
} from '../../../../../packages/domain/src/cardmarketLinks';

import {
  marketIdentityKey,
  marketQuery,
  buildMarketQuery,
  selectMarketProduct,
  type MarketIdentity,
  marketCondition,
  marketConditions,
} from '../../lib/marketPriceQuery';
import { marketAutoPriceRetryDelay } from '../../../../../packages/domain/src/marketAutoPrice';
const sources: { id: MarketPriceSource; label: string }[] = [
  { id: 'gcc', label: 'GCC · cartes gradées' },
  { id: 'ebay_fr', label: 'eBay.fr' },
  { id: 'ebay_us', label: 'eBay.com' },
  { id: 'cardmarket', label: 'Cardmarket' },
  { id: 'vinted', label: 'Vinted France' },
];
const money = (value: MarketMoney | null) =>
  value
    ? new Intl.NumberFormat('fr-BE', { style: 'currency', currency: value.currency }).format(
        value.amountMinor / 100,
      )
    : 'Non renseigné';
const basis = {
  asking: 'Prix demandé',
  current_bid: 'Enchère en cours',
  provider_sold: 'Prix de vente affiché',
  accepted_offer_unknown: 'Prix demandé · offre acceptée inconnue',
  unknown: 'Nature du prix non vérifiée',
};
export function MarketPrices({ request, item, autoPrice }: { request: Request; item: MarketIdentity; autoPrice?: { condition: string; onRequestStart?: (generation: number, condition: string, variantFlags: string[]) => void; onResult?: (result: MarketPriceResult, generation: number, condition: string, variantFlags: string[]) => void } }) {
  const [open, setOpen] = useState(false),
    [source, setSource] = useState<MarketPriceSource>(autoPrice ? 'cardmarket' : 'gcc'),
    [mode, setMode] = useState<MarketPriceMode>('sold'),
    [query, setQuery] = useState(() => marketQuery(item)),
    [productUrl, setProductUrl] = useState(''),
    [condition, setCondition] = useState(() => marketCondition(autoPrice?.condition ?? item.condition)),
    [finish, setFinish] = useState('regular'),
    [result, setResult] = useState<MarketPriceResult | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [pages, setPages] = useState<MarketPriceQuery[]>([]);
  const generation = useRef(0),
    committed = useRef<MarketPriceQuery | null>(null),
    autoStarted = useRef(''),
    autoPoll = useRef({ key: '', count: 0 });
  const identity = marketIdentityKey(item);
  useEffect(() => {
    generation.current++;
    setQuery(marketQuery(item));
    setProductUrl('');
    setCondition(marketCondition(item.condition));
    setFinish('regular');
    setResult(null);
    setPages([]);
    setError('');
    setBusy(false);
    committed.current = null;
  }, [identity]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const autoCondition = autoPrice?.condition;
  useEffect(() => {
    if (!autoPrice || !autoCondition) return;
    setSource('cardmarket');
    setMode('active');
    setCondition(marketCondition(autoCondition));
  }, [identity, autoCondition]);
  function invalidate(clearProduct = true) {
    if (clearProduct) setProductUrl('');
    generation.current++;
    setResult(null);
    setPages([]);
    setError('');
    setBusy(false);
    committed.current = null;
  }
  async function search(next?: MarketPriceQuery, history: MarketPriceQuery[] = []) {
    const current = ++generation.current;
    let input: MarketPriceQuery;
    try {
      input = next ?? buildMarketQuery(item, source, mode, query, productUrl);
      if (!next && source === 'cardmarket') {
        if (!condition) throw new Error('Choisissez l’état exact de la carte.');
        input.condition = condition;
        input.finish = finish;
        input.language = item.catalogueReference?.printedLanguage ?? item.language;
      }
    } catch (reason) {
      setBusy(false);
      setError(reason instanceof Error ? reason.message : 'URL de produit invalide.');
      return;
    }
    if (!input.query) return;
    setBusy(true);
    setError('');
    setPages(history);
    committed.current = input;
    let requestVariantFlags: string[] = input.variantFlags ?? [];
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(input))
      if (value !== undefined && value !== '') params.set(key, String(value));
    try {
      if (
        input.source === 'cardmarket' &&
        !input.productUrl &&
        (item.productType ?? 'card') === 'card' &&
        (item.tcg ?? 'pokemon') === 'pokemon'
      ) {
        const reference = item.catalogueReference;
        const mappingQuery = reference && cardmarketMappingQuery(reference);
        if (reference && mappingQuery) {
          const mapped = cardmarketMappedProduct(
            reference,
            await request(`/card-catalog/market-links?${mappingQuery}`),
          );
          if (current !== generation.current) return;
          if (mapped) {
            const mappedFinish = cardmarketMappedFinish(mapped);
            const mappedFlags = cardmarketMappedVariantFlags(mapped);
            if (!mappedFlags) {
              setError('La variante ou édition de cette version Cardmarket n’est pas identifiée.');
              setResult(null);
              return;
            }
            if (autoPrice && !mappedFinish) {
              setError('La finition de cette version Cardmarket n’est pas identifiée.');
              setResult(null);
              return;
            }
            requestVariantFlags = mappedFlags;
            input = {
              ...input,
              productUrl: cardmarketProductUrl(mapped.product),
              finish: mappedFinish ?? input.finish,
              variantFlags: requestVariantFlags,
            };
            committed.current = input;
            setProductUrl(input.productUrl ?? '');
            setFinish(input.finish ?? 'regular');
            params.set('productUrl', input.productUrl!);
            if (input.finish) params.set('finish', input.finish);
            if (requestVariantFlags.length)
              params.set('variantFlags', requestVariantFlags.join(','));
            else params.delete('variantFlags');
          }
        }
      }
      if (autoPrice && input.source === 'cardmarket' && !input.productUrl) {
        setError('Aucune fiche Cardmarket exacte n’est référencée pour cette version.');
        setResult(null);
        return;
      }
      if (autoPrice && input.source === 'cardmarket')
        autoPrice.onRequestStart?.(current, autoCondition ?? '', requestVariantFlags);
      const value = await request<MarketPriceResult>(`/market-prices?${params}`, {
        headers: { 'X-Market-Research': '1' },
      });
      if (current !== generation.current) return;
      setResult(value);
      setPages(history);
      if (autoPrice && input.source === 'cardmarket')
        autoPrice.onResult?.(value, current, autoCondition ?? '', requestVariantFlags);
    } catch (reason) {
      if (current === generation.current) {
        setError(
          reason instanceof Error && reason.message !== 'Failed to fetch'
            ? reason.message
            : 'La recherche ne peut pas joindre le serveur. Réessayez dans quelques instants.',
        );
        setResult(null);
      }
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    const expectedCondition = autoCondition ? marketCondition(autoCondition) : undefined;
    if (!autoPrice || !expectedCondition || condition !== expectedCondition || source !== 'cardmarket') return;
    const key = `${identity}:${condition}`;
    if (autoStarted.current === key) return;
    autoStarted.current = key;
    autoPoll.current = { key, count: 0 };
    void search();
  }, [identity, autoCondition, condition, source]);
  useEffect(() => {
    const key = `${identity}:${condition}`;
    if (!autoPrice || result?.status !== 'pending' || autoPoll.current.key !== key || autoPoll.current.count >= 5) return;
    autoPoll.current.count++;
    const delay = marketAutoPriceRetryDelay(result.retryAfterSeconds);
    const timer = setTimeout(() => void search(committed.current ?? undefined, pages), delay);
    return () => clearTimeout(timer);
  }, [identity, condition, result]);
  return (
    <section className="market-prices" aria-label="Annonces et prix du marché">
      <header>
        <div>
          <h3>Annonces et prix du marché</h3>
          <p>Comparez les versions et les montants affichés avant votre évaluation.</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Replier' : 'Consulter'}
        </Button>
      </header>
      {autoPrice && (
        <p role="status">
          {busy
            ? 'Prix Cardmarket NM : recherche…'
            : result?.status === 'ready' && !result.stale && result.firstPriceVerified === true && result.listings[0]?.price?.currency === 'EUR'
              ? `Prix Cardmarket ${autoCondition} : ${money(result.listings[0].price)} · annonces disponibles ci-dessous`
              : result?.status === 'pending'
                ? `Prix Cardmarket ${autoCondition} : collecte en cours…`
                : result
                  ? `Prix Cardmarket ${autoCondition} indisponible ou non confirmé`
                  : error || `Prix Cardmarket ${autoCondition} : recherche…`}
        </p>
      )}
      {open && (
        <>
          <div className="market-price-controls">
            <label>
              Recherche
              <Input
                value={query}
                maxLength={200}
                onChange={(e) => {
                  invalidate();
                  setQuery(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void search();
                  }
                }}
              />
            </label>
            <label>
              Source
              <select
                value={source}
                disabled={!!autoPrice}
                onChange={(e) => {
                  invalidate();
                  const next = e.target.value as MarketPriceSource;
                  setSource(next);
                  setMode(next === 'vinted' || next === 'cardmarket' ? 'active' : 'sold');
                }}
              >
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Type d’annonce
              <select
                value={mode}
                disabled={source === 'cardmarket'}
                onChange={(e) => {
                  invalidate(false);
                  setMode(e.target.value as MarketPriceMode);
                }}
              >
                <option value="sold">Ventes terminées</option>
                <option value="active">Annonces actives</option>
              </select>
            </label>
            {source === 'cardmarket' && (
              <>
                <label>
                  État exact
                  <select
                    value={condition ?? ''}
                    disabled={!!autoPrice}
                    onChange={(event) => {
                      invalidate(false);
                      setCondition(marketCondition(event.target.value));
                    }}
                  >
                    <option value="" disabled>
                      Choisir l’état
                    </option>
                    {marketConditions.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Finition
                  <select
                    value={finish}
                    disabled={!!autoPrice}
                    onChange={(event) => {
                      invalidate(false);
                      setFinish(event.target.value);
                    }}
                  >
                    <option value="regular">Standard</option>
                    <option value="holo">Holographique</option>
                    <option value="reverse">Reverse</option>
                  </select>
                </label>
                <label className="market-product-url">
                  URL exacte du produit Cardmarket
                  <Input
                    type="url"
                    disabled={!!autoPrice}
                    value={productUrl}
                    maxLength={2048}
                    placeholder="https://www.cardmarket.com/fr/Pokemon/Products/…"
                    onChange={(event) => {
                      invalidate(false);
                      setProductUrl(event.target.value);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void search();
                      }
                    }}
                  />
                  <small>
                    Le lien du catalogue est utilisé automatiquement quand il est disponible. Sinon,
                    collez la fiche de la version exacte.
                  </small>
                </label>
              </>
            )}
          </div>
          {source === 'cardmarket' && productUrl && (
            <div className="market-price-actions">
              <Button type="button" variant="link" onClick={() => invalidate()}>
                Effacer le produit choisi
              </Button>
            </div>
          )}
          <div className="market-price-actions">
            <Button type="button" disabled={busy || !query.trim()} onClick={() => void search()}>
              {busy ? 'Recherche…' : 'Rechercher les annonces'}
            </Button>
            {result && (
              <small>
                {result.cached ? 'Résultats en cache · ' : ''}Page {result.page} ·{' '}
                {new Date(result.fetchedAt).toLocaleString('fr-BE')}
              </small>
            )}
          </div>
          <div className="market-price-results" aria-busy={busy}>
            {busy && <p role="status">Recherche auprès de la source sélectionnée…</p>}
            {error && (
              <div role="alert">
                <p>{error}</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void search(committed.current ?? undefined, pages)}
                >
                  Réessayer
                </Button>
              </div>
            )}
            {result && !busy && (
              <>
                <div className="market-price-status" role="status">
                  {result.message}
                  {result.refreshState && <p>{refreshStateLabels[result.refreshState]}</p>}
                  {result.stale && <p>Prix anciens · une actualisation est demandée.</p>}
                  {result.coverage === 'partial' && (
                    <p>Offres partielles : la liste peut être incomplète.</p>
                  )}
                  {result.source === 'cardmarket' &&
                    result.firstPriceVerified !== true &&
                    result.listings.length > 0 && (
                      <p>Le prix le plus bas n’a pas pu être confirmé.</p>
                    )}
                  {result.status === 'pending' && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void search(committed.current ?? undefined, pages)}
                    >
                      Vérifier la recherche
                    </Button>
                  )}
                  {result.status === 'unavailable' && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void search(committed.current ?? undefined, pages)}
                    >
                      Réessayer
                    </Button>
                  )}
                </div>
                {source === 'cardmarket' && !!result.productCandidates?.length && (
                  <section
                    className="market-product-candidates"
                    aria-label="Choisir le produit Cardmarket"
                  >
                    <h4>Choisissez la version exacte</h4>
                    <p>
                      Ces fiches identifient des produits. Aucun prix minimum ne constitue une
                      annonce de vendeur.
                    </p>
                    <ul>
                      {result.productCandidates.map((candidate) => (
                        <li key={candidate.url}>
                          <Button
                            type="button"
                            variant="outline"
                            className="market-product-choice"
                            onClick={() => {
                              try {
                                const input = selectMarketProduct(
                                  committed.current ?? buildMarketQuery(item, source, mode, query),
                                  candidate.url,
                                );
                                setProductUrl(input.productUrl ?? '');
                                void search(input);
                              } catch (reason) {
                                setError(
                                  reason instanceof Error
                                    ? reason.message
                                    : 'Fiche produit invalide.',
                                );
                              }
                            }}
                          >
                            {candidate.imageUrl && (
                              <img src={candidate.imageUrl} alt="" loading="lazy" />
                            )}
                            <span>
                              {candidate.title}
                              <small>Rechercher les offres de ce produit →</small>
                            </span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <ul>
                  {result.listings.map((listing) => (
                    <li key={`${listing.source}-${listing.id}`} className="market-price-row">
                      {listing.imageUrl ? (
                        <img
                          className="market-price-image"
                          src={listing.imageUrl}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.visibility = 'hidden';
                          }}
                        />
                      ) : (
                        <span className="market-price-image" aria-label="Sans image" />
                      )}
                      <div>
                        <h4>
                          <a href={listing.url} target="_blank" rel="noopener noreferrer">
                            {listing.title} ↗
                          </a>
                        </h4>
                        <span className="market-price-badge">
                          {listing.state === 'sold'
                            ? 'Vendu'
                            : listing.state === 'active'
                              ? 'En vente'
                              : 'Statut inconnu'}{' '}
                          ·{' '}
                          {listing.matchConfidence === 'confirmed'
                            ? '5 caractéristiques concordantes'
                            : 'Correspondance à vérifier'}
                        </span>
                        <small>
                          {[
                            listing.gradingCompany,
                            listing.condition,
                            listing.grade,
                            listing.language,
                            listing.collectorNumber,
                            listing.setName,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Caractéristiques non renseignées'}
                        </small>
                        {listing.source === 'cardmarket' && (
                          <>
                            <small>
                              Vendeur : {listing.sellerName ?? 'Non renseigné'} · Localisation :{' '}
                              {listing.sellerCountry ?? 'Non renseignée'}
                              {' · '}
                              {listing.sellerSalesCount != null
                                ? `${listing.sellerSalesCount.toLocaleString('fr-BE')} ventes`
                                : listing.sellerSalesDisplay
                                  ? `${listing.sellerSalesDisplay} ventes (compteur abrégé)`
                                  : 'Nombre de ventes inconnu'}
                              {listing.sellerQuantity != null
                                ? ` · ${listing.sellerQuantity} disponible(s)`
                                : ''}
                            </small>
                            {listing.sellerComment && (
                              <p>
                                {listing.sellerComment}
                                {listing.commentTruncated ? '… (commentaire tronqué)' : ''}
                              </p>
                            )}
                          </>
                        )}
                        {listing.soldAt && (
                          <small>
                            Vente affichée : {new Date(listing.soldAt).toLocaleDateString('fr-BE')}
                          </small>
                        )}
                        <details>
                          <summary>Correspondance et limites</summary>
                          <ul>
                            {[...listing.matchReasons, ...listing.warnings].map((note, i) => (
                              <li key={i}>{note}</li>
                            ))}
                          </ul>
                        </details>
                      </div>
                      <div className="market-price-money">
                        {listing.priceRange
                          ? `${money(listing.priceRange.minimum)} – ${money(listing.priceRange.maximum)}`
                          : money(listing.price)}
                        <small>{basis[listing.priceBasis]}</small>
                        <small>Livraison : {money(listing.shipping)}</small>
                        {listing.buyerProtectionFee && (
                          <small>Protection acheteur : {money(listing.buyerProtectionFee)}</small>
                        )}
                        {listing.totalBeforeShipping && (
                          <small>Total hors livraison : {money(listing.totalBeforeShipping)}</small>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {result.limitations.map((note, index) => (
                  <p key={index}>{note}</p>
                ))}
                {(pages.length > 0 || result.nextPage) && (
                  <nav className="market-price-pages" aria-label="Pages des annonces">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!pages.length}
                      onClick={() => void search(pages[pages.length - 1], pages.slice(0, -1))}
                    >
                      Précédent
                    </Button>
                    <span>Page {result.page}</span>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!result.nextPage}
                      onClick={() => {
                        if (committed.current && result.nextPage)
                          void search(
                            {
                              ...committed.current,
                              page: result.nextPage,
                              cursor: result.nextCursor ?? undefined,
                            },
                            [...pages, committed.current],
                          );
                      }}
                    >
                      Suivant
                    </Button>
                  </nav>
                )}
              </>
            )}
          </div>
          <p className="market-price-warning">
            Les résultats ne modifient ni la valeur de rachat ni le prix de vente. Une offre
            acceptée, un port inconnu ou une version différente nécessite une vérification.
          </p>
        </>
      )}
    </section>
  );
}
