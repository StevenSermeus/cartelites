import { type Page, pageFromPath, pages, primaryPages, shopPages } from '@tcg-marge/navigation';
import { Settings, ShoppingBag } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { brand } from '@/brand';
import { Button } from '@/components/ui/button';
import { BottomNavigation, NavigationLinks } from '@/components/workspace/NavigationLinks';
import { NavigationSearch } from '@/components/workspace/NavigationSearch';
import { ActivityBackLink } from '../components/workspace/ActivityBackLink';
import { restoredActivity } from '../lib/activityReturn';
import { useAuth } from '../providers/AuthProvider';
export function WorkspaceLayout() {
  const { request } = useAuth();
  const location = useLocation(),
    current = pageFromPath(location.pathname);
  const page: Page | undefined = current ? pages[current] : undefined;
  const main = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset the viewport on every route change, including pages with the same title.
  useEffect(() => {
    document.title = `${page?.title ?? 'Page introuvable'} · ${brand.name}`;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, restoredActivity(request, location)?.scrollY ?? 0);
  }, [location.pathname, page?.title, request]);
  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#workspace-main">
        Aller au contenu
      </a>
      <aside className="workspace-sidebar">
        <Link className="brand-link" to={pages.home.path}>
          <span className="brand-mark">C</span>
          {brand.name}
        </Link>
        <nav aria-label="Navigation principale">
          <NavigationLinks ids={primaryPages.filter((id) => id !== 'more')} current={current} />
        </nav>
        <p className="nav-section-label">Votre boutique</p>
        <nav aria-label="Gestion de la boutique">
          <NavigationLinks ids={shopPages} current={current} />
        </nav>
        <div className="sidebar-footer">
          <Link to="/boutique">Voir le site public ↗</Link>
          <span>Espace de gestion</span>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="workspace-toolbar">
          <Link className="compact-brand" to={pages.home.path} aria-label="Accueil">
            C
          </Link>
          <div className="breadcrumb">
            <span>Votre boutique</span>
            <span aria-hidden>/</span>
            {page?.parent ? (
              <Link to={pages[page.parent].path}>{pages[page.parent].title}</Link>
            ) : (
              <strong>{page?.title ?? 'Page introuvable'}</strong>
            )}
          </div>
          <div className="toolbar-actions">
            <NavigationSearch />
            <Button asChild variant="outline">
              <Link to={pages.cart.path}>
                <ShoppingBag size={18} />
                Panier
              </Link>
            </Button>
            <Button asChild variant="ghost" size="icon" aria-label="Réglages">
              <Link to={pages.settings.path}>
                <Settings />
              </Link>
            </Button>
          </div>
        </header>
        <main id="workspace-main" ref={main} tabIndex={-1} className="workspace-main">
          {!/^\/admin\/(purchases\/[^/]+|sales\/history\/[^/]+)$/.test(location.pathname) && (
            <ActivityBackLink />
          )}
          <Outlet />
        </main>
      </div>
      <BottomNavigation current={current} />
    </div>
  );
}
