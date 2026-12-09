import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { pages, type PageId } from '@tcg-marge/navigation';
import { pageIcon } from '@/navigation/icons';
export function DestinationLink({ id }: { id: PageId }) {
  const page = pages[id],
    Icon = pageIcon(id);
  return (
    <Link className="destination-card" to={page.path}>
      <span className="destination-icon">
        <Icon size={22} aria-hidden />
      </span>
      <span>
        <strong>{page.title}</strong>
        <small>{page.description}</small>
      </span>
      <ChevronRight size={18} aria-hidden />
    </Link>
  );
}
