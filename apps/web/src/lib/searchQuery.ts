/** Read at commit time: a delayed search must not restore filters from an older render. */
export function commitSearchQuery(
  query: string,
  current: () => URLSearchParams,
  write: (params: URLSearchParams) => void,
) {
  const next = new URLSearchParams(current());
  if (query) next.set('q', query);
  else next.delete('q');
  write(next);
}
