import { moneyInput, validCashbookDay } from '../../../../packages/domain/src/cashbook';
export type PurchasePaymentDraft = {
  mode: '' | 'cash' | 'bank' | 'mixed' | 'later';
  cash: string;
  day: string;
};
export function purchasePaymentPayload(draft: PurchasePaymentDraft, total: number | null) {
  if (!draft.mode)
    throw Error('Indiquez comment le rachat est payé, ou choisissez « À renseigner ».');
  if (draft.mode === 'later') return undefined;
  if (total === null || !Number.isSafeInteger(total) || total < 0)
    throw Error('Corrigez le montant du rachat.');
  if (!validCashbookDay(draft.day)) throw Error('Choisissez une date de paiement valide.');
  const cashCents =
    draft.mode === 'cash' ? total : draft.mode === 'bank' ? 0 : moneyInput(draft.cash);
  if (cashCents > total) throw Error('Les espèces ne peuvent pas dépasser le montant du rachat.');
  return { day: draft.day, cashCents, bankCents: total - cashCents };
}
