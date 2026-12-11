import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { brand } from '@/brand';
import { SiteFooter } from '../features/public/LegalPages';
import { PublicHeader } from '../features/public/PublicHeader';
import '../features/public/public-shell.css';
import '../features/public/public-information.css';
export function PublicLayout() {
  const location = useLocation();
  const authPage = ['/connexion', '/mot-de-passe-oublie', '/reinitialisation'].includes(
    location.pathname,
  );
  const catalogPage = ['/sets', '/collections'].includes(location.pathname);
  const wide = catalogPage || location.pathname.startsWith('/convention');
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
    <div
      className={`public-shell${authPage ? ' public-auth-shell' : ''}${catalogPage ? ' catalog-public-shell' : ''}${wide ? ' public-shell--wide' : ''}`}
    >
      <a className="skip-link" href="#public-main">
        Aller au contenu
      </a>
      <PublicHeader minimal={authPage} />
      <main id="public-main" className="public-main">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}
