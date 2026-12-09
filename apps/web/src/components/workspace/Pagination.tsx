import { Button } from '../ui/button';
export function Pagination({
  page,
  previous,
  next,
  hasPrevious,
  hasNext,
  busy,
}: {
  page: number;
  previous: () => void;
  next: () => void;
  hasPrevious: boolean;
  hasNext: boolean;
  busy?: boolean;
}) {
  if (page === 1 && !hasPrevious && !hasNext) return null;
  return (
    <nav className="list-pagination" aria-label="Pagination">
      <Button variant="outline" onClick={previous} disabled={busy || !hasPrevious}>
        Précédent
      </Button>
      <span>Page {page}</span>
      <Button variant="outline" onClick={next} disabled={busy || !hasNext}>
        Suivant
      </Button>
    </nav>
  );
}
