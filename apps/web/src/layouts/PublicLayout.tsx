import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { brand } from '@/brand';
import { SiteFooter } from '../features/public/LegalPages';
import '../features/public/public-information.css';
export function PublicLayout() {
  const location = useLocation();
  const authPage = ['/connexion', '/mot-de-passe-oublie', '/reinitialisation'].includes(
    location.pathname,
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset the viewport on every route change, including pages with the same title.
  useEffect(() => {
    const title = (
      {
        '/connexion': 'Connexion',
        '/mot-de-passe-oublie': 'Retrouver votre accès',
        '/reinitialisation': 'Réinitialiser le mot de passe',
      } as Record<string, string>
    )[location.pathname];
    document.title = title ? `${title} · ${brand.name}` : brand.name;
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return (
    <div className={`public-shell${authPage ? ' public-auth-shell' : ''}${['/sets', '/collections'].includes(location.pathname) ? ' catalog-public-shell' : ''}`}>
      <a className="skip-link" href="#public-main">
        Aller au contenu
      </a>
      <header>
        <Link className="brand-link" to="/boutique">
          <span className="brand-mark">C</span>
          {brand.name}
        </Link>
        {authPage ? (
          <Link to="/convention">Voir le catalogue</Link>
        ) : (
          <>
            <nav aria-label="Site public">
              <NavLink to="/convention">Boutique</NavLink>
              <NavLink to="/sets">Extensions</NavLink>
              <NavLink to="/rachat">Faire estimer</NavLink>
              <NavLink to="/depot-vente">Déposer des cartes</NavLink>
              <NavLink to="/boutique">La boutique</NavLink>
            </nav>
          </>
        )}
      </header>
      <main id="public-main">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
