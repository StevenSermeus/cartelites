import { pages, pageLinks, type PageId, type Page } from '@tcg-marge/navigation';
import { ScreenLayout } from './ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { DestinationCard } from '../components/workspace/DestinationCard';
import type { ReactNode } from 'react';
export function SectionLayout({ id, children }: { id: PageId; children?: ReactNode }) {
  const page: Page = pages[id];
  return (
    <ScreenLayout search={page.search && <PageSearch id={id} label={page.search} />}>
      <PageHeading title={page.title} description={page.description} />
      {(pageLinks[id] ?? []).map((target) => (
        <DestinationCard key={target} id={target} />
      ))}
      {children}
    </ScreenLayout>
  );
}
