import { ArrowRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';
import type { PublicCard } from '../../models';
import { API } from '../../realtime';
import { formatMoney } from '../../shopFormat';

/** A small, live selection: never substitute an unrelated card illustration. */
export function useFeaturedCards() {
  const [state, setState] = useState<{ cards: PublicCard[]; loading: boolean }>({
    cards: [],
    loading: true,
  });
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${API}/catalogue?size=12&sort=recent`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return [];
        const result = (await response.json()) as { page: PublicCard[] };
        return result.page.filter((card) => card.catalogueImageUrl || card.hasPhoto);
      })
      .catch(() => [] as PublicCard[])
      .then((cards) => {
        if (!controller.signal.aborted) setState({ cards, loading: false });
      });
    return () => controller.abort();
  }, []);
  return state;
}

function useCardImage(card: PublicCard) {
  const [failed, setFailed] = useState<string[]>([]);
  const sources = [
    ...(card.hasPhoto
      ? [`${API}/catalogue/${encodeURIComponent(card.id)}/photo?size=thumbnail`]
      : []),
    ...catalogueImageSources(card.catalogueImageUrl),
  ];
  const source = sources.find((url) => !failed.includes(url));
  return { source, onError: () => source && setFailed((previous) => [...previous, source]) };
}

const price = (card: PublicCard) =>
  card.salePriceCents == null ? 'Prix sur demande' : formatMoney(card.salePriceCents);

function MosaicCard({ card }: { card: PublicCard }) {
  const { source, onError } = useCardImage(card);
  return (
    <Link to={`/convention/${encodeURIComponent(card.id)}`} className="hero-mosaic-card">
      {source && <img src={source} alt={card.name} onError={onError} />}
      <span>{price(card)}</span>
    </Link>
  );
}

/** Three real cards from the catalogue, tilted; renders nothing without images. */
export function HeroMosaic({ cards }: { cards: PublicCard[] }) {
  if (!cards.length) return null;
  return (
    <div className="hero-mosaic">
      {cards.slice(0, 3).map((card) => (
        <MosaicCard key={card.id} card={card} />
      ))}
    </div>
  );
}

function ShowcaseCard({ card }: { card: PublicCard }) {
  const { source, onError } = useCardImage(card);
  return (
    <li className="shop-featured-item">
      <Link to={`/convention/${encodeURIComponent(card.id)}`} className="shop-featured-card">
        <span className="shop-featured-media">
          {source && <img src={source} alt="" loading="lazy" onError={onError} />}
        </span>
        <strong>{card.name}</strong>
        <span className="shop-featured-price">{price(card)}</span>
      </Link>
    </li>
  );
}

export function FeaturedCards({ cards }: { cards: PublicCard[] }) {
  if (!cards.length) return null;
  const visible = cards.length > 5 ? cards.slice(3, 9) : cards.slice(0, 6);
  return (
    <section className="shop-featured" aria-labelledby="shop-featured-title">
      <div className="shop-featured-heading">
        <div>
          <p className="public-eyebrow">Dans notre vitrine</p>
          <h2 id="shop-featured-title">Nouveautés</h2>
        </div>
        <Link className="shop-featured-link" to="/convention">
          Découvrir toutes les cartes <ArrowRight aria-hidden="true" />
        </Link>
      </div>
      <ul>
        {visible.map((card) => (
          <ShowcaseCard key={card.id} card={card} />
        ))}
      </ul>
    </section>
  );
}
