import { Link } from 'react-router';
import { pages, primaryPages, primaryFor, type PageId } from '@tcg-marge/navigation';
import { pageIcon } from '@/navigation/icons';
export function NavigationLinks({
  ids,
  current,
  onNavigate,
  bottom = false,
}: {
  ids: readonly PageId[];
  current?: PageId;
  onNavigate?: () => void;
  bottom?: boolean;
}) {
  return (
    <>
      {ids.map((id) => {
        const Icon = pageIcon(id);
        const active =
          current &&
          (bottom
            ? primaryFor(current) === id
            : current === id || ('parent' in pages[current] && pages[current].parent === id));
        return (
          <Link
            key={id}
            to={pages[id].path}
            onClick={onNavigate}
            className={`navigation-link${active ? ' selected' : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            <Icon size={20} aria-hidden />
            <span>{pages[id].title}</span>
          </Link>
        );
      })}
    </>
  );
}
export function BottomNavigation({ current }: { current?: PageId }) {
  return (
    <nav className="bottom-navigation" aria-label="Navigation principale mobile">
      <NavigationLinks ids={primaryPages} current={current} bottom />
    </nav>
  );
}
