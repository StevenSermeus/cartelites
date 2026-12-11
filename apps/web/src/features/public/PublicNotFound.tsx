import { ArrowRight } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { brand } from '../../brand';
import { Button } from '../../components/ui/button';
import { siteLogoSource } from '../../lib/labelLogo';

export function PublicNotFound() {
  useEffect(() => {
    document.title = `Page introuvable · ${brand.name}`;
  }, []);
  return (
    <section className="public-not-found">
      <img src={siteLogoSource()} alt="" width={320} height={213} />
      <p className="public-eyebrow">Erreur 404</p>
      <h1>Page introuvable</h1>
      <p>Cette adresse ne correspond à aucune rubrique.</p>
      <div className="public-hero-actions">
        <Button asChild size="lg">
          <Link to="/boutique">Revenir à l’accueil</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link to="/convention">
            Voir le catalogue <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </section>
  );
}
