import { createContext, useContext, useState, type ReactNode } from 'react';
import type { PageId } from '@tcg-marge/navigation';
type SearchState = {
  queries: Partial<Record<PageId, string>>;
  update: (id: PageId, query: string) => void;
};
const Context = createContext<SearchState | null>(null);
export function SearchProvider({ children }: { children: ReactNode }) {
  const [queries, setQueries] = useState<SearchState['queries']>({});
  return (
    <Context.Provider
      value={{
        queries,
        update: (id, query) => setQueries((previous) => ({ ...previous, [id]: query })),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function usePageSearch(id: PageId) {
  const state = useContext(Context);
  if (!state) throw new Error('SearchProvider is missing');
  return { query: state.queries[id] ?? '', setQuery: (query: string) => state.update(id, query) };
}
