import { shopDateInput, shopDateTimestamp } from './shopFormat';
import { currencySymbol, shopCurrency, shopTimezone } from './shopFormat';
export type SalePayment = {
  cashCents: number;
  transferCents: number;
  receivedAt: number;
  reference?: string;
};
export type PaymentDraft = {
  mode: '' | 'cash' | 'transfer' | 'mixed' | 'pending';
  cash: string;
  date: string;
  reference: string;
};
export const newPaymentDraft = (): PaymentDraft => ({
  mode: '',
  cash: '',
  date: shopDateInput(),
  reference: '',
});
export const paymentStatusLabel = (sale: { paymentStatus?: string }) =>
  sale.paymentStatus === 'received'
    ? 'Reçu'
    : sale.paymentStatus === 'pending'
      ? 'À encaisser'
      : 'Non renseigné';
const money = (cents: number) =>
  new Intl.NumberFormat('fr-BE', { style: 'currency', currency: shopCurrency }).format(cents / 100);
const cents = (text: string) =>
  /^\d+(?:[.,]\d{1,2})?$/.test(text.trim())
    ? Math.round(Number(text.replace(',', '.')) * 100)
    : NaN;
export function paymentPayload(
  draft: PaymentDraft,
  totalCents: number,
): { paymentStatus: 'pending' | 'received'; payment?: SalePayment } {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0)
    throw new Error('Le total de la vente est invalide.');
  if (!draft.mode)
    throw new Error('Indiquez comment la vente a été encaissée, ou choisissez « À encaisser ».');
  if (draft.mode === 'pending') return { paymentStatus: 'pending' };
  const cashCents =
    draft.mode === 'cash' ? totalCents : draft.mode === 'transfer' ? 0 : cents(draft.cash);
  if (!Number.isSafeInteger(cashCents) || cashCents < 0 || cashCents > totalCents)
    throw new Error(
      'Le montant reçu en espèces doit être compris entre 0 € et le total, avec deux décimales maximum.'.replaceAll(
        '€',
        currencySymbol,
      ),
    );
  const receivedAt = shopDateTimestamp(draft.date);
  const calendarDate = shopDateInput(new Date(receivedAt));
  if (!Number.isFinite(receivedAt) || calendarDate !== draft.date)
    throw new Error('Indiquez une date de réception valide.');
  return {
    paymentStatus: 'received',
    payment: {
      cashCents,
      transferCents: totalCents - cashCents,
      receivedAt,
      reference: draft.reference.trim() || undefined,
    },
  };
}
export function paymentDetail(payment: SalePayment) {
  return `Espèces ${money(payment.cashCents)} · Virement ${money(payment.transferCents)} · Reçu le ${new Date(payment.receivedAt).toLocaleDateString('fr-BE', { timeZone: shopTimezone })}${payment.reference ? ` · ${payment.reference}` : ''}`;
}
