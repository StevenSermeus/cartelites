import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { PublicCard } from '../../models';
import { API } from '../../realtime';
import { formatMoney } from '../../shopFormat';
import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';

/** A small, live selection: never substitute an unrelated card illustration. */
export function FeaturedCards() {
  const [cards, setCards] = useState<PublicCard[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${API}/catalogue?size=12&sort=recent`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const result = await response.json() as { page: PublicCard[] };
        if (!controller.signal.aborted) setCards(result.page.filter(card => card.catalogueImageUrl || card.hasPhoto).slice(0, 3));
      }).catch(() => {});
    return () => controller.abort();
  }, []);
  if (!cards.length) return null;
  return <section className="shop-featured" aria-label="À découvrir dans le catalogue">
    <p>Dans notre vitrine</p>
    <div>{cards.map(card => <FeaturedCard key={card.id} card={card} />)}</div>
    <Link className="shop-featured-link" to="/convention">Découvrir toutes les cartes →</Link>
  </section>;
}
function FeaturedCard({ card }: { card: PublicCard }) {
  const [failed, setFailed] = useState<string[]>([]);
  const sources = [...(card.hasPhoto ? [`${API}/catalogue/${encodeURIComponent(card.id)}/photo?size=thumbnail`] : []), ...catalogueImageSources(card.catalogueImageUrl)];
  const source = sources.find(url => !failed.includes(url));
  return <Link to={`/convention/${encodeURIComponent(card.id)}`} className="shop-featured-card">
    {source && <img src={source} alt={card.name} onError={() => setFailed(previous => [...previous, source])} />}
    <strong>{card.name}</strong>
    <span>{card.salePriceCents == null ? 'Prix sur demande' : formatMoney(card.salePriceCents)}</span>
  </Link>;
}
