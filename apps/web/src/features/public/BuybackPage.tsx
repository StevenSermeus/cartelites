import {
  ArrowRight,
  ChevronDown,
  FileText,
  Handshake,
  Mail,
  Phone,
  ScanSearch,
} from 'lucide-react';
import { type CSSProperties, useEffect } from 'react';
import { Link } from 'react-router';
import { shopConfig } from '../../../../../shop.config';
import { brand } from '../../brand';
import { Button } from '../../components/ui/button';
import { siteLogoSource } from '../../lib/labelLogo';
import { FeaturedCards, HeroMosaic, useFeaturedCards } from './FeaturedCards';
import { SocialLinks } from './SocialLinks';
import './public-information.css';

const legal = shopConfig.legal;
type PublicDestination = 'catalogue' | 'rachat' | 'depot' | 'boutique';
export function PublicNavigation({ active }: { active: PublicDestination }) {
  return (
    <nav className="public-navigation" aria-label="Navigation du site">
      {(
        [
          ['catalogue', '/convention', 'Le catalogue'],
          ['rachat', '/rachat', 'Rachat'],
          ['depot', '/depot-vente', 'Dépôt-vente'],
          ['boutique', '/boutique', 'La boutique'],
        ] as const
      ).map(([key, href, label]) => (
        <a key={key} href={href} aria-current={active === key ? 'page' : undefined}>
          {label}
        </a>
      ))}
      <SocialLinks />
    </nav>
  );
}
const journeys = {
  rachat: {
    title: 'Une nouvelle vie pour vos cartes.',
    description:
      'Une carte, un classeur ou une collection : préparez votre proposition, découvrez notre estimation et choisissez en connaissance de cause.',
    steps: [
      [
        'Préparer',
        'Présentez votre collection',
        'Préparez une vue d’ensemble et des photos nettes du recto et du verso. Précisez les séries, les numéros complets, les langues, les quantités et les éventuelles gradations. Une carte promo absente d’un catalogue peut être identifiée manuellement.',
      ],
      [
        'Estimer',
        'Une estimation expliquée',
        'L’édition, la langue, l’état et la gradation comptent. Nous examinons les cartes et comparons des références de marché pertinentes. Les photos permettent un premier échange ; l’offre se précise après vérification des cartes.',
      ],
      [
        'Confirmer',
        'Vous décidez de vendre',
        'Vous connaissez le montant proposé avant de vous engager. Pour les cartes, le rachat se situe entre 70 et 90 % de la cote retenue selon les articles, leur état et le marché. Ce taux indicatif ne constitue pas une offre pour votre collection.',
      ],
      [
        'Signer',
        'Relisez et conservez votre document',
        'Vérifiez l’inventaire, les montants et vos coordonnées sur le bordereau avant de signer avec le représentant de la boutique. Un exemplaire PDF est remis par téléchargement ou email. Les originaux signés sont conservés ; une correction donne lieu à une nouvelle version.',
      ],
    ],
  },
  depot: {
    title: 'Vos cartes. Notre vitrine.',
    description:
      'Confiez vos cartes ou vos produits scellés à la boutique, avec un inventaire et des conditions convenus ensemble.',
    steps: [
      [
        'Préparer',
        'Identifiez les articles confiés',
        'Préparez la liste des articles, leurs références et leur état, avec des photos et les certificats de gradation éventuels. Les produits scellés sont proposés en dépôt-vente ; cette formule est également possible pour les cartes.',
      ],
      [
        'Convenir',
        'Des conditions explicites',
        'Nous convenons du prix, de la commission, de la durée et des conditions de restitution avant le dépôt. La commission est fixée ensemble entre 15 et 30 % du prix de vente. Aucun pourcentage affiché ici ne constitue un contrat.',
      ],
      [
        'Signer',
        'Vérifiez le contrat et l’inventaire',
        'Relisez les conditions et la liste des articles avant de signer. Vous recevez votre exemplaire du document. Une modification des conditions crée une nouvelle version avec les signatures requises.',
      ],
      [
        'Suivre',
        'Ventes, reversements et restitutions',
        'La boutique suit les articles disponibles, vendus et restitués. Après vente, votre part correspond au prix vendu déduction faite de la commission convenue. Les reversements, y compris partiels, et les restitutions sont documentés selon les conditions de votre accord.',
      ],
    ],
  },
};
const faq = [
  [
    'Comment la cote est-elle évaluée ?',
    'Nous prenons en compte la version, la langue, l’état et la gradation. Cardmarket, GCC, eBay et Vinted peuvent fournir des références complémentaires lorsqu’elles sont disponibles. Une annonce isolée ne suffit pas à établir une valeur ; un prix affiché n’est pas nécessairement un prix de vente réalisé.',
  ],
  [
    'Peut-on acheter ou réserver en ligne ?',
    'Le catalogue présente le stock disponible. La consultation ne réserve pas un article et ce site ne propose pas de paiement en ligne. Contactez la boutique avec sa référence.',
  ],
  [
    'Comment conserver mon document ?',
    'Conservez l’exemplaire PDF remis après signature. Pour obtenir une copie ou corriger des informations, contactez la boutique en indiquant la référence du document.',
  ],
];
export default function BuybackPage({ kind = 'rachat' }: { kind?: 'rachat' | 'depot' }) {
  const journey = journeys[kind];
  const range = kind === 'rachat' ? [70, 90] : [15, 30];
  const proposal = `mailto:${legal.email}?${new URLSearchParams({ subject: `${kind === 'rachat' ? 'Rachat' : 'Dépôt-vente'} — ${brand.name}`, body: 'Bonjour,\n\nJe souhaite vous proposer :\n- Cartes / collection / produits scellés :\n- Séries, langues et quantité :\n- État général / gradations :\n- Ma localisation :\n\nJe joins des photos recto-verso.\n\nMerci !' }).toString().replace(/\+/g, '%20')}`;
  useEffect(() => {
    document.title = `${kind === 'rachat' ? 'Rachat' : 'Dépôt-vente'} | ${brand.name}`;
  }, [kind]);
  return (
    <div className="public-information-page" data-kind={kind}>
      <header className="public-hero">
        <div className="public-hero-copy">
          <p className="public-eyebrow">{kind === 'rachat' ? 'Rachat de cartes' : 'Dépôt-vente'}</p>
          <h1>{journey.title}</h1>
          <p className="public-lead">{journey.description}</p>
          <div className="public-hero-actions">
            <Button asChild size="lg">
              <a href={proposal}>
                <Mail aria-hidden="true" />
                {kind === 'rachat' ? 'Faire estimer ma collection' : 'Proposer un dépôt'}
              </a>
            </Button>
            <span>Un premier échange par e-mail, sans engagement.</span>
          </div>
        </div>
        <aside className="public-terms-summary public-card">
          <strong>
            <span className="public-figure-value">
              {range[0]} à {range[1]} %
            </span>{' '}
            <span className="public-figure-unit">
              {kind === 'rachat' ? 'de la cote retenue' : 'de commission'}
            </span>
          </strong>
          <div
            className="public-figure-range"
            aria-hidden="true"
            style={{ '--from': `${range[0]}%`, '--to': `${range[1]}%` } as CSSProperties}
          >
            <span />
            <small>0 %</small>
            <small>100 %</small>
          </div>
          <p>
            {kind === 'rachat'
              ? 'Une estimation selon les cartes et leur état, confirmée après vérification. Vous choisissez d’accepter ou non.'
              : 'Un prix et des conditions convenus ensemble avant le dépôt. Votre part est reversée après la vente.'}
          </p>
          <small>Fourchette indicative, précisée dans votre proposition.</small>
        </aside>
      </header>
      <section className="public-journey" aria-labelledby="journey-title">
        <div className="public-section-heading">
          <p className="public-eyebrow">Votre guide</p>
          <h2 id="journey-title">
            {kind === 'rachat' ? 'Les étapes du rachat' : 'Les étapes du dépôt'}
          </h2>
          <p>Un guide pour préparer votre échange par e-mail avec la boutique.</p>
        </div>
        <ol className="public-timeline">
          {journey.steps.map(([label, title, text], index) => (
            <li key={label}>
              <span className="public-timeline-marker" aria-hidden="true">
                {index + 1}
              </span>
              <div className="public-timeline-body public-card">
                <p className="public-timeline-label">
                  Étape {index + 1} sur {journey.steps.length} · {label}
                </p>
                <h3>{title}</h3>
                {index === 0 ? (
                  <ul className="public-preparation-list">
                    {text.split('. ').map((sentence, position, sentences) => (
                      <li key={sentence}>
                        {sentence}
                        {position < sentences.length - 1 ? '.' : ''}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{text}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="public-information-faq" aria-labelledby="faq-title">
        <h2 id="faq-title">Avant de nous contacter</h2>
        {faq.map(([question, answer]) => (
          <details key={question}>
            <summary>
              {question}
              <ChevronDown aria-hidden="true" />
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
      <div className="public-final-cta-bar public-card">
        <p>Un premier échange par e-mail, sans engagement.</p>
        <Button asChild size="lg">
          <a href={proposal}>
            <Mail aria-hidden="true" />
            Proposer ma collection
          </a>
        </Button>
      </div>
      <div className="public-information-links">
        <Link to="/boutique">Contacter la boutique</Link>
        <Link to={kind === 'rachat' ? '/depot-vente' : '/rachat'}>
          {kind === 'rachat' ? 'Découvrir le dépôt-vente' : 'Découvrir le rachat'}
        </Link>
        <Link to="/convention">Explorer les cartes</Link>
      </div>
    </div>
  );
}
const reassurance = [
  [
    ScanSearch,
    'Une estimation expliquée',
    'L’édition, la langue, l’état et la gradation comptent dans l’estimation.',
  ],
  [FileText, 'Un document signé', 'Un exemplaire PDF vous est remis après signature.'],
  [
    Handshake,
    'Sans engagement',
    'Un premier échange par e-mail : vous choisissez d’accepter ou non.',
  ],
] as const;
export function ShopPage() {
  const { cards, loading } = useFeaturedCards();
  useEffect(() => {
    document.title = `La boutique | ${brand.name}`;
  }, []);
  return (
    <div className="public-information-page">
      <header className="public-hero">
        <div className="public-hero-copy">
          <p className="public-eyebrow">La boutique</p>
          <h1>Parlons de votre collection.</h1>
          <p className="public-lead">
            Une question sur une carte, un rachat ou un dépôt ? Préparez la référence du produit
            pour faciliter l’échange.
          </p>
          <div className="public-hero-actions">
            <Button asChild size="lg">
              <a href={`mailto:${legal.email}`}>
                <Mail aria-hidden="true" />
                Écrire à la boutique
              </a>
            </Button>
            {legal.phone && (
              <Button asChild size="lg" variant="outline">
                <a href={`tel:${legal.phone.replace(/[^+\d]/g, '')}`}>
                  <Phone aria-hidden="true" />
                  Appeler / prendre rendez-vous
                </a>
              </Button>
            )}
            <Button asChild size="lg" variant="ghost">
              <Link to="/convention">
                Explorer le catalogue <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
        <div className="public-hero-visual">
          {loading ? (
            <div className="hero-mosaic" aria-hidden="true">
              {[0, 1, 2].map((index) => (
                <span key={index} className="hero-mosaic-card public-skeleton" />
              ))}
            </div>
          ) : cards.length ? (
            <HeroMosaic cards={cards} />
          ) : (
            <div className="hero-logo public-card">
              <img src={siteLogoSource()} alt="" width={360} height={240} />
            </div>
          )}
        </div>
      </header>
      <ul className="public-reassurance">
        {reassurance.map(([Icon, title, text]) => (
          <li key={title}>
            <Icon aria-hidden="true" />
            <div>
              <strong>{title}</strong>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="public-shop-grid">
        <Link to="/convention">
          <span>01 · Découvrir</span>
          <h2>Trouvez votre prochaine carte.</h2>
          <p>
            Consultez les articles et leur prix, puis contactez-nous avec la référence qui vous
            intéresse.
          </p>
          <span>
            Voir le catalogue <ArrowRight aria-hidden="true" />
          </span>
        </Link>
        <Link to="/rachat">
          <span>02 · Vendre</span>
          <h2>Faites estimer votre collection.</h2>
          <p>Préparez vos références et vos photos pour échanger sur une proposition de rachat.</p>
          <span>
            Préparer un rachat <ArrowRight aria-hidden="true" />
          </span>
        </Link>
        <Link to="/depot-vente">
          <span>03 · Confier</span>
          <h2>Offrez une vitrine à vos cartes.</h2>
          <p>Découvrez le dépôt-vente pour vos cartes et vos produits scellés.</p>
          <span>
            Découvrir le dépôt-vente <ArrowRight aria-hidden="true" />
          </span>
        </Link>
      </div>
      <FeaturedCards cards={cards} />
      <section className="public-shop-contact public-card" aria-labelledby="shop-contact">
        <div>
          <h2 id="shop-contact">{brand.name}</h2>
          <p>{legal.country}</p>
          <p>Pour une carte repérée, une collection à vendre ou un dépôt à préparer.</p>
          <p className="public-shop-contact-note">
            Confirmez les horaires et les modalités de rendez-vous directement auprès de la
            boutique.
          </p>
        </div>
        <div className="public-shop-contact-actions">
          <a href={`mailto:${legal.email}`}>
            <Mail aria-hidden="true" />
            {legal.email}
          </a>
          {legal.phone && (
            <a href={`tel:${legal.phone.replace(/[^+\d]/g, '')}`}>
              <Phone aria-hidden="true" />
              {legal.phone}
            </a>
          )}
          <SocialLinks />
        </div>
      </section>
    </div>
  );
}
