export type GroupedPage<T> = { items: T[]; nextCursor: string | null; isDone: boolean };
/** Keep sparse raw pages live as one visible page. Never truncate a raw batch:
 * its continuation starts after the whole batch. A visible page can exceed target.
 * Live subscriptions are bounded. Empty windows are skipped automatically;
 * once results exist, nextCursor exposes any remaining data. */
export function subscribeGroupedPage<T>({
  subscribe,
  cursor,
  update,
  fail,
  loading,
  target = 25,
  maxPages = 8,
}: {
  subscribe: (
    cursor: string | undefined,
    update: (page: GroupedPage<T>) => void,
    fail: (error: Error) => void,
  ) => () => void;
  cursor?: string;
  update: (page: GroupedPage<T>) => void;
  fail: (error: Error) => void;
  loading: () => void;
  target?: number;
  maxPages?: number;
}) {
  type Node = { cursor?: string; page?: GroupedPage<T>; stop?: () => void; active: boolean };
  const nodes: Node[] = [];
  const skippedCursors = new Set<string | undefined>();
  let alive = true,
    queued = false;
  function prune(from: number) {
    for (const node of nodes.splice(from)) {
      node.active = false;
      node.stop?.();
    }
  }
  function error(reason: Error) {
    if (!alive) return;
    fail(reason);
  }
  function schedule() {
    if (!alive || queued) return;
    queued = true;
    void Promise.resolve().then(() => {
      queued = false;
      if (alive) {
        try {
          reconcile();
        } catch (reason) {
          error(reason instanceof Error ? reason : new Error('Recherche impossible.'));
        }
      }
    });
  }
  function append(next?: string) {
    const node: Node = { cursor: next, active: true };
    nodes.push(node);
    loading();
    try {
      node.stop = subscribe(
        next,
        (page) => {
          if (!alive || !node.active) return;
          node.page = page;
          schedule();
        },
        (reason) => {
          if (node.active) {
            node.page = undefined;
            error(reason);
          }
        },
      );
    } catch (reason) {
      error(reason instanceof Error ? reason : new Error('Recherche impossible.'));
    }
  }
  function reconcile() {
    const items: T[] = [],
      ids = new Set<string>();
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index],
        page = node.page;
      if (!page) return;
      if (
        !Array.isArray(page.items) ||
        typeof page.isDone !== 'boolean' ||
        !(page.nextCursor === null || typeof page.nextCursor === 'string')
      ) {
        throw new Error('Réponse de recherche invalide. Actualisez pour réessayer.');
      }
      for (const item of page.items) {
        const row = item as { _id?: unknown; id?: unknown } | null;
        const id = row && typeof row === 'object' ? (row._id ?? row.id) : undefined;
        if (typeof id === 'string') {
          if (ids.has(id)) continue;
          ids.add(id);
        }
        items.push(item);
      }
      if (
        !page.isDone &&
        (!page.nextCursor ||
          skippedCursors.has(page.nextCursor) ||
          nodes.slice(0, index + 1).some((n) => n.cursor === page.nextCursor))
      ) {
        prune(index + 1);
        error(new Error('La recherche ne peut pas avancer. Actualisez pour réessayer.'));
        return;
      }
      if (!page.isDone && !items.length && index + 1 >= maxPages) {
        // A window of non-matches is not a search result. Release its listeners
        // before continuing, so older stock stays searchable with bounded work
        // per subscription and without accumulating thousands of live queries.
        for (const previous of nodes.slice(0, index + 1)) skippedCursors.add(previous.cursor);
        prune(0);
        append(page.nextCursor!);
        return;
      }
      if (page.isDone || items.length >= target || index + 1 >= maxPages) {
        prune(index + 1);
        update({ items, nextCursor: page.isDone ? null : page.nextCursor, isDone: page.isDone });
        return;
      }
      if (nodes[index + 1]?.cursor !== page.nextCursor) {
        prune(index + 1);
        append(page.nextCursor!);
        return;
      }
    }
  }
  append(cursor);
  return () => {
    alive = false;
    prune(0);
  };
}
