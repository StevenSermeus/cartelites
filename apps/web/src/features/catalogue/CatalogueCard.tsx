import { conditionLabel, languageLabel } from '../../lib/cardLabels';
import { catalogueImageSources } from '../../../../../packages/domain/src/catalogueImages';
import { useState } from 'react';
import { Link } from 'react-router';
import { ImageIcon, ArrowUpRight } from 'lucide-react';
import type { PublicCard } from '../../models';
import { API } from '../../realtime';
import { formatMoney } from '../../shopFormat';
export function CatalogueCard({ card, query }: { card: PublicCard; query: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const photoSource = card.hasPhoto
    ? `${API}/catalogue/${encodeURIComponent(card.id)}/photo?size=thumbnail`
    : undefined;
  const sources = [
    ...(photoSource ? [photoSource] : []),
    ...catalogueImageSources(card.catalogueImageUrl),
  ];
  const source = sources.find((url) => !failed.includes(url));
  return (
    <Link className="catalogue-card" to={`/convention/${encodeURIComponent(card.id)}?${query}`}>
      <div className="catalogue-card__media">
        {source ? (
          <img
            src={source}
            alt={card.name}
            loading="lazy"
            onError={() => setFailed((previous) => [...previous, source])}
          />
        ) : (
          <div className="catalogue-card__placeholder">
            <ImageIcon size={28} />
            <span>Visuel à venir</span>
          </div>
        )}
        {source && source !== photoSource && (
          <span
            className="catalogue-card__reference"
            title="Illustration du catalogue : elle ne montre pas l’état de cet exemplaire."
          >
            Visuel de référence
          </span>
        )}
        {card.gradingCompany && (
          <span className="catalogue-card__grade">
            {card.gradingCompany} · {card.gradingGrade?.replace('.', ',') || 'Gradée'}
          </span>
        )}
      </div>
      <div className="catalogue-card__body">
        <p className="catalogue-card__series">
          {[card.series, card.identifier].filter(Boolean).join(' · ') || 'Carte de collection'}
        </p>
        <h2>{card.name}</h2>
        <p className="catalogue-card__condition">
          {[languageLabel(card.language), conditionLabel(card.condition)]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="catalogue-card__bottom">
          <strong>
            {card.salePriceCents == null ? 'Prix sur demande' : formatMoney(card.salePriceCents)}
          </strong>
          <ArrowUpRight className="catalogue-card__arrow" size={18} aria-hidden />
        </div>
      </div>
    </Link>
  );
}
