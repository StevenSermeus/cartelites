import { createContext, useContext, useState, type ReactNode } from 'react';
import * as Crypto from 'expo-crypto';
import { saleItemDetails, type SaleEntry } from '../../../../../packages/domain/src/saleEntry';
import type { Item } from '../../data/apiRepository';
import { emptyPaymentDraft, type PaymentDraft } from '../../data/salePayment';
import { shopDay } from '../../data/shopCalendar';
type Cart = {
  customerName?: string;
  id: string;
  rows: SaleEntry[];
  date: string;
  payment: PaymentDraft;
  confirmed?: string[];
};
const blank = (): Cart => ({
  id: Crypto.randomUUID(),
  rows: [],
  date: shopDay(),
  payment: emptyPaymentDraft(),
});
const Context = createContext<{
  cart: Cart;
  update: (changes: Partial<Cart>) => void;
  add: (item: Item) => void;
  reset: () => void;
} | null>(null);
export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState(blank);
  return (
    <Context.Provider
      value={{
        cart,
        update: (changes) => setCart((value) => ({ ...value, ...changes })),
        reset: () => setCart(blank()),
        add: (item) =>
          setCart((previous) => {
            if (previous.confirmed) return previous;
            const maximum =
              item.origin === 'supplier' ? (item.quantity ?? 0) : item.quantity === 0 ? 0 : 1;
            if (!Number.isSafeInteger(maximum) || maximum < 1) return previous;
            const row = previous.rows.find((value) => value.itemId === item._id);
            if (!row && previous.rows.length >= 100) return previous;
            return {
              ...previous,
              rows: row
                ? previous.rows.map((value) =>
                    value.itemId === item._id
                      ? {
                          ...value,
                          maximum,
                          quantity: String(Math.min(maximum, (Number(value.quantity) || 0) + 1)),
                        }
                      : value,
                  )
                : [
                    ...previous.rows,
                    {
                      itemId: item._id,
                      name: item.name,
                  details: saleItemDetails(item),
                      quantity: '1',
                      unitPrice:
                        item.askingPriceCents == null
                          ? ''
                          : (item.askingPriceCents / 100).toFixed(2),
                      maximum,
                    },
                  ],
            };
          }),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useCart() {
  const value = useContext(Context);
  if (!value) throw new Error('CartProvider missing');
  return value;
}
