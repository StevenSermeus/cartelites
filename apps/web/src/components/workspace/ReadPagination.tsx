import type { ReactNode } from 'react';
import type { useReadPage } from '../../useReadPage';
import { Pagination } from './Pagination';
import { LoadState } from './LoadState';
export function ReadPagination({
  data,
  emptyState,
}: {
  data: ReturnType<typeof useReadPage>;
  emptyState?: ReactNode;
}) {
  return (
    <>
      <LoadState loading={data.busy} error={data.error} retry={data.reload} />
      {!data.busy &&
        !data.error &&
        !data.items.length &&
        (emptyState ?? <p>Aucun résultat dans cette page.</p>)}
      <Pagination
        page={data.number}
        previous={data.previous}
        next={data.next}
        hasPrevious={data.hasPrevious}
        hasNext={data.hasNext}
        busy={data.busy}
      />
    </>
  );
}
