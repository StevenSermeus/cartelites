import { cn } from 'cn';
import { Menu, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { brand } from '@/brand';
import { Button, buttonVariants } from '@/components/ui/button';
import { siteLogoSource } from '@/lib/labelLogo';

const links = [
  ['/convention', 'Catalogue'],
  ['/sets', 'Extensions'],
  ['/depot-vente', 'Dépôt-vente'],
  ['/boutique', 'La boutique'],
] as const;

export function PublicHeader({ minimal }: { minimal: boolean }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Close the compact menu after each navigation.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  return (
    <header className="public-header">
      <div className="public-header-inner">
        <Link className="public-brand" to="/boutique">
          <img src={siteLogoSource()} alt={brand.name} width={69} height={46} />
        </Link>
        {minimal ? (
          <div className="public-header-actions">
            <Button asChild variant="outline">
              <Link to="/convention">Voir le catalogue</Link>
            </Button>
          </div>
        ) : (
          <>
            <nav className="public-nav" aria-label="Site public">
              {links.map(([to, label]) => (
                <NavLink key={to} to={to}>
                  {label}
                </NavLink>
              ))}
            </nav>
            <div className="public-header-actions">
              <Button asChild>
                <NavLink to="/rachat">Faire estimer</NavLink>
              </Button>
              <button
                ref={toggle}
                type="button"
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'icon' }),
                  'public-menu-toggle',
                )}
                aria-expanded={open}
                aria-controls="public-menu"
                aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
                onClick={() => setOpen(!open)}
              >
                {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
              </button>
            </div>
          </>
        )}
      </div>
      {!minimal && (
        <div className="public-menu-panel" id="public-menu" data-open={open}>
          <nav aria-label="Menu du site public">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to}>
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      )}
    </header>
  );
}
