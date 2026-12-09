import { useState } from 'react';
import { Link } from 'react-router';
import { Search } from 'lucide-react';
import { pages, type PageId } from '@tcg-marge/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
export function NavigationSearch() {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState('');
  const normalize = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const matches = (Object.keys(pages) as PageId[]).filter((id) =>
    normalize(`${pages[id].title} ${pages[id].description}`).includes(normalize(query)),
  );
  return (
    <>
      <Button
        variant="outline"
        className="nav-search-trigger"
        aria-label="Aller à une rubrique"
        onClick={() => setOpen(true)}
      >
        <Search size={17} />
        <span>Aller à une rubrique</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Où souhaitez-vous aller ?</DialogTitle>
            <DialogDescription>Recherchez une rubrique de votre boutique.</DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Rechercher une rubrique"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rachats, contacts, documents…"
          />
          <nav className="search-destinations" aria-label="Résultats de navigation">
            {matches.map((id) => (
              <Link
                key={id}
                to={pages[id].path}
                onClick={() => {
                  setOpen(false);
                  setQuery('');
                }}
              >
                {pages[id].title}
              </Link>
            ))}
            {!matches.length && <p role="status">Aucune rubrique trouvée.</p>}
          </nav>
        </DialogContent>
      </Dialog>
    </>
  );
}
