import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { PurchaseEntry } from '../../../../../packages/domain/src/purchaseEntry';
import { shopDateInput } from '../../shopFormat';
import { useAuth } from '../../providers/AuthProvider';
import type { PurchasePaymentDraft } from '../../../../../packages/domain/src/purchasePayment';
export type PurchaseDraft = {
  payment?: PurchasePaymentDraft;
  id: string;
  sellerId: string;
  date: string;
  reference: string;
  buyerNote: string;
  sellerNote: string;
  rows: PurchaseEntry[];
  submittedPayload?: object;
};
type Store = { version: 1; activeId: string; drafts: PurchaseDraft[] };
const blank = (): PurchaseDraft => ({
  id: crypto.randomUUID(),
  sellerId: '',
  date: shopDateInput(),
  reference: '',
  buyerNote: '',
  sellerNote: '',
  rows: [],
});
function initial(key: string): { store: Store; error: string; unreadable?: boolean } {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const value = JSON.parse(raw) as Store;
      if (
        value.version !== 1 ||
        !Array.isArray(value.drafts) ||
        !value.drafts.length ||
        !value.drafts.every(
          (row) =>
            typeof row.id === 'string' &&
            typeof row.date === 'string' &&
            typeof row.sellerId === 'string' &&
            Array.isArray(row.rows) &&
            row.rows.every(
              (line) =>
                typeof line.key === 'string' &&
                typeof line.name === 'string' &&
                typeof line.marketValue === 'string' &&
                typeof line.discountPercent === 'string',
            ),
        )
      )
        throw new Error('Format de brouillon inconnu.');
      if (!value.drafts.some((row) => row.id === value.activeId))
        throw new Error('Brouillon actif introuvable.');
      return { store: value, error: '' };
    }
  } catch {
    const draft = blank();
    return {
      store: { version: 1, activeId: draft.id, drafts: [draft] },
      unreadable: true,
      error: 'Les brouillons sauvegardés n’ont pas pu être lus. Ils n’ont pas été remplacés.',
    };
  }
  const draft = blank();
  return { store: { version: 1, activeId: draft.id, drafts: [draft] }, error: '' };
}
type ContextValue = {
  draft: PurchaseDraft;
  drafts: PurchaseDraft[];
  error: string;
  update: (changes: Partial<PurchaseDraft>) => void;
  select: (id: string) => void;
  create: () => void;
  remove: (id: string) => void;
  recover: () => void;
};
const Context = createContext<ContextValue | null>(null);
export function PurchaseDraftProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth(),
    key = `cartelite.purchase-drafts.v1:${status!.accountId}`;
  const [state, setState] = useState(() => initial(key)),
    draft = state.store.drafts.find((row) => row.id === state.store.activeId)!;
  useEffect(() => {
    if (!state.error) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state.error]);
  function write(store: Store) {
    if (state.unreadable) {
      setState({ ...state, store });
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(store));
      setState({ store, error: '' });
    } catch {
      setState({
        store,
        error:
          'Le brouillon reste en mémoire, mais sa sauvegarde locale a échoué. Gardez cette page ouverte.',
      });
    }
  }
  return (
    <Context.Provider
      value={{
        draft,
        drafts: state.store.drafts,
        error: state.error,
        recover: () => {
          try {
            const raw = localStorage.getItem(key);
            if (state.unreadable && raw) localStorage.setItem(`${key}:backup:${Date.now()}`, raw);
            localStorage.setItem(key, JSON.stringify(state.store));
            setState({ store: state.store, error: '' });
          } catch {
            setState({
              ...state,
              error: 'La sauvegarde reste indisponible. Gardez cette page ouverte.',
            });
          }
        },
        update: (changes) =>
          write({
            ...state.store,
            drafts: state.store.drafts.map((row) =>
              row.id === draft.id ? { ...row, ...changes } : row,
            ),
          }),
        select: (id) => {
          if (state.store.drafts.some((row) => row.id === id))
            write({ ...state.store, activeId: id });
        },
        create: () => {
          const next = blank();
          write({ ...state.store, activeId: next.id, drafts: [...state.store.drafts, next] });
        },
        remove: (id) => {
          let drafts = state.store.drafts.filter((row) => row.id !== id);
          if (!drafts.length) drafts = [blank()];
          write({
            ...state.store,
            drafts,
            activeId: state.store.activeId === id ? drafts[0].id : state.store.activeId,
          });
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function usePurchaseDraft() {
  const value = useContext(Context);
  if (!value) throw new Error('PurchaseDraftProvider missing');
  return value;
}
