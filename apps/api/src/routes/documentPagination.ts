export type DocumentPage = { items: unknown[]; nextCursor: string | null; isDone: boolean };

// Each query remains bounded; sparse filters may still need a user continuation.
export const MAX_DOCUMENT_PAGE_READS = 8;

export async function skipEmptyDocumentPages<T extends DocumentPage>(
  read: (cursor: string | undefined) => Promise<T>,
  cursor?: string,
  signal?: AbortSignal,
): Promise<T> {
  const visited = new Set<string>();
  if (cursor !== undefined) visited.add(cursor);
  for (let count = 0; count < MAX_DOCUMENT_PAGE_READS; count++) {
    signal?.throwIfAborted();
    const page = await read(cursor);
    signal?.throwIfAborted();
    if (page.items.length || page.isDone || !page.nextCursor) return page;
    if (visited.has(page.nextCursor)) throw new Error('REPEATED_DOCUMENT_CURSOR');
    visited.add(page.nextCursor);
    if (count === MAX_DOCUMENT_PAGE_READS - 1) return page;
    cursor = page.nextCursor;
  }
  throw new Error('DOCUMENT_PAGE_LIMIT');
}
