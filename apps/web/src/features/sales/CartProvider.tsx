import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { saleItemDetails, type SaleEntry } from '../../../../../packages/domain/src/saleEntry';
import type { Item } from '../../models';
import { useAuth } from '../../providers/AuthProvider';
import { newPaymentDraft, type PaymentDraft } from './SalePaymentEditor';
import { shopDateInput } from '../../shopFormat';
type Cart = {
  customerName?: string;
  id: string;
  rows: SaleEntry[];
  date: string;
  payment: PaymentDraft;
  submitted?: object;
  confirmed?: string[];
};
const blank = (): Cart => ({
  id: crypto.randomUUID(),
  rows: [],
  date: shopDateInput(),
  payment: newPaymentDraft(),
});
type Value = {
  cart: Cart;
  error: string;
  update: (value: Partial<Cart>) => void;
  add: (item: Item) => void;
  reset: () => void;
};
const Context = createContext<Value | null>(null);
export function CartProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth(),
    key = `cartelite.cart.v1:${status!.accountId}`;
  const [state, setState] = useState<{ cart: Cart; error: string; unreadable?: boolean }>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return { cart: blank(), error: '' };
      const cart = JSON.parse(raw) as Cart;
      if (
        !cart ||
        typeof cart.id !== 'string' ||
        typeof cart.date !== 'string' ||
        !cart.payment ||
        !Array.isArray(cart.rows) ||
        !cart.rows.every(
          (row) =>
            typeof row.itemId === 'string' &&
            typeof row.name === 'string' &&
            typeof row.unitPrice === 'string' &&
            typeof row.quantity === 'string' &&
            Number.isSafeInteger(row.maximum),
        )
      )
        throw new Error();
      return { cart, error: '' };
    } catch {
      return {
        cart: blank(),
        unreadable: true,
        error:
          'Le panier sauvegardé ne peut pas être lu. Conservez une copie avant de commencer un nouveau panier.',
      };
    }
  });
  useEffect(() => {
    if (!state.error) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [state.error]);
  function write(cart: Cart) {
    if (state.unreadable) return;
    try {
      localStorage.setItem(key, JSON.stringify(cart));
      setState({ cart, error: '' });
    } catch {
      setState({
        cart,
        error:
          'Le panier reste en mémoire. La sauvegarde locale a échoué : gardez cette page ouverte.',
      });
    }
  }
  return (
    <Context.Provider
      value={{
        cart: state.cart,
        error: state.error,
        update: (value) => write({ ...state.cart, ...value }),
        reset: () => {
          if (state.unreadable) {
            try {
              const raw = localStorage.getItem(key);
              if (raw) localStorage.setItem(`${key}:backup:${Date.now()}`, raw);
              const cart = blank();
              localStorage.setItem(key, JSON.stringify(cart));
              setState({ cart, error: '' });
            } catch {
              return;
            }
          } else write(blank());
        },
        add: (item) => {
          if (state.cart.submitted || state.cart.confirmed) return;
          const maximum =
            item.origin === 'supplier' ? (item.quantity ?? 0) : item.quantity === 0 ? 0 : 1;
          if (!Number.isSafeInteger(maximum) || maximum < 1) return;
          const existing = state.cart.rows.find((row) => row.itemId === item._id);
          if (existing) {
            write({
              ...state.cart,
              rows: state.cart.rows.map((row) =>
                row.itemId === item._id
                  ? {
                      ...row,
                      maximum,
                      quantity: String(Math.min(maximum, (Number(row.quantity) || 0) + 1)),
                    }
                  : row,
              ),
            });
          } else if (state.cart.rows.length < 100)
            write({
              ...state.cart,
              rows: [
                ...state.cart.rows,
                {
                  itemId: item._id,
                  name: item.name,
                  details: saleItemDetails(item),
                  maximum,
                  quantity: '1',
                  unitPrice:
                    item.askingPriceCents == null ? '' : (item.askingPriceCents / 100).toFixed(2),
                },
              ],
            });
        },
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
