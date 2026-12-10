import { createContext, useContext, useState, type ReactNode } from 'react';
import { useLocalPurchaseDrafts } from '../../data/useLocalPurchaseDrafts';
import { shopDay } from '../../data/shopCalendar';
import type { PurchaseDraft } from '../../data/apiRepository';
import type { PurchaseEntry } from '../../../../../packages/domain/src/purchaseEntry';
const empty = (): PurchaseDraft[] => [];
type CardsUi = {
  query: string;
  tcg: 'pokemon' | 'riftbound' | 'other';
  language: string;
  page: number;
  cursors: (string | undefined)[];
  editing: string;
};
const emptyCardsUi: CardsUi = {
  query: '',
  tcg: 'pokemon',
  language: 'fr',
  page: 1,
  cursors: [undefined],
  editing: '',
};
type Value = ReturnType<typeof useLocalPurchaseDrafts> & {
  cardsUi: CardsUi;
  updateCardsUi: (update: Partial<CardsUi> | ((previous: CardsUi) => Partial<CardsUi>)) => void;
};
const Context = createContext<Value | null>(null);
export function PurchaseDraftProvider({ children }: { children: ReactNode }) {
  const value = useLocalPurchaseDrafts(true, empty, shopDay);
  // Navigation state stays in memory and never changes the saved draft or row order.
  const [cards, setCards] = useState<Record<string, CardsUi>>({});
  const cardsUi = cards[value.active.id] ?? emptyCardsUi;
  const updateCardsUi: Value['updateCardsUi'] = (update) =>
    setCards((previous) => {
      const current = previous[value.active.id] ?? emptyCardsUi;
      return {
        ...previous,
        [value.active.id]: {
          ...current,
          ...(typeof update === 'function' ? update(current) : update),
        },
      };
    });
  return (
    <Context.Provider value={{ ...value, cardsUi, updateCardsUi }}>{children}</Context.Provider>
  );
}
export function usePurchaseDraft() {
  const value = useContext(Context);
  if (!value) throw new Error('PurchaseDraftProvider missing');
  return value;
}
export function purchaseEntry(row: PurchaseDraft): PurchaseEntry {
  return {
    ...row,
    tcg: row.tcg ?? 'pokemon',
    language: row.language ?? 'fr',
    condition: row.condition ?? 'NM',
  };
}
