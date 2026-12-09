import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { pages, pageLinks, type PageId, type Page } from '@tcg-marge/navigation';
import { PageHeading } from '@/components/workspace/PageHeading';
import { PageSearch } from '@/components/workspace/PageSearch';
import { DestinationLink } from '@/components/workspace/DestinationLink';
/** Shared page composition; feature pages can replace the content without changing navigation. */
export function SectionLayout({ id }: { id: PageId }) {
  const page: Page = pages[id],
    links = pageLinks[id] ?? [];
  return (
    <>
      {page.parent && (
        <Link className="back-link" to={pages[page.parent].path}>
          <ArrowLeft size={16} />
          {pages[page.parent].title}
        </Link>
      )}
      <PageHeading title={page.title} description={page.description} />
      {page.search && (
        <div className="sticky-search">
          <PageSearch label={page.search} />
        </div>
      )}
      {links.length > 0 && (
        <div className="destination-grid">
          {links.map((target) => (
            <DestinationLink key={target} id={target} />
          ))}
        </div>
      )}
    </>
  );
}
