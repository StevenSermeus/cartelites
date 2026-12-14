import type { CatalogueReference } from './cardCatalogue';
import type { BusinessLanguage } from './scannerLanguages';
import { moneyInput, moneyDraft } from './cashbook';
export type ExchangeLine = {
  tcg?: 'pokemon' | 'riftbound' | 'other';
  language?: BusinessLanguage;
  catalogueReference?: CatalogueReference;
  catalogueImageUrl?: string;

  name: string;
  quantity: number;
  valueCents: number;
  itemId?: string;
  productType?: 'card' | 'sealed' | 'other';
  series?: string;
  identifier?: string;
  askingPriceCents?: number;
  estimatedValueCents?: number;
  discountPercent?: number;
  costCents?: number;
  sourceExchangeId?: string;
  vatRegime?: 'margin' | 'other';
  taxRateBps?: number;
};
export type ExchangeRepresentative = { name: string; capacity: string };
export type Exchange = {
  representative?: ExchangeRepresentative;
  signedReceiptId?: string;
  signedAt?: number;
  _id: string;
  reference: string;
  occurredAt: number;
  client: { name: string; email?: string; phone?: string; address?: string; vatNumber?: string };
  outgoing: ExchangeLine[];
  incoming: ExchangeLine[];
  direction: 'none' | 'received' | 'paid';
  cashCents: number;
  bankCents: number;
  outgoingCostCents: number;
  transferredCostCents: number;
  realizedGainCents: number;
};
function amount(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error('Montant invalide ou trop élevé.');
  return n;
}
export function exchangeTotals(
  outgoing: ExchangeLine[],
  incoming: ExchangeLine[],
  direction: Exchange['direction'],
  cashCents: number,
  bankCents: number,
) {
  const sum = (lines: ExchangeLine[]) => {
    if (!lines.length || lines.length > 100)
      throw Error('Ajoutez entre 1 et 100 articles de chaque côté.');
    let total = 0;
    for (const line of lines) {
      if (
        !line.name.trim() ||
        line.name.length > 300 ||
        !Number.isSafeInteger(line.quantity) ||
        line.quantity < 1 ||
        line.quantity > 100000
      )
        throw Error('Vérifiez les articles et quantités.');
      if (amount(line.valueCents) === 0)
        throw Error('La valeur de trade doit être supérieure à zéro.');
      if (
        line.taxRateBps !== undefined &&
        (!Number.isSafeInteger(line.taxRateBps) || line.taxRateBps < 0 || line.taxRateBps > 10000)
      )
        throw Error('Taux de TVA invalide.');
      if (line.askingPriceCents !== undefined) amount(line.askingPriceCents);
      if (line.estimatedValueCents !== undefined) {
        amount(line.estimatedValueCents);
        if (
          line.discountPercent === undefined ||
          discountedTradeValue(line.estimatedValueCents, line.discountPercent) !== line.valueCents
        )
          throw Error('La décote ne correspond pas à la valeur de trade.');
      } else if (line.discountPercent !== undefined)
        throw Error('Renseignez la valeur estimée avant la décote.');
      total = amount(total + line.valueCents);
    }
    return total;
  };
  const given = sum(outgoing),
    received = sum(incoming);
  const payment = amount(amount(cashCents) + amount(bankCents));
  if (
    !['none', 'received', 'paid'].includes(direction) ||
    (direction === 'none' ? payment !== 0 : payment === 0)
  )
    throw Error('Vérifiez le sens du complément.');
  if (
    amount(given + (direction === 'paid' ? payment : 0)) !==
    amount(received + (direction === 'received' ? payment : 0))
  )
    throw Error('Les valeurs de trade doivent être équilibrées avec le complément.');
  return { given, received, payment };
}
/** Largest remainder allocation, with stable input-order ties and no lost cents. */
export function allocateExchangeCost(
  outgoingCostCents: number,
  direction: Exchange['direction'],
  paymentCents: number,
  weights: number[],
) {
  amount(outgoingCostCents);
  amount(paymentCents);
  if (!weights.length || weights.some((n) => amount(n) === 0))
    throw Error('Valeurs de trade requises pour répartir le coût.');
  const adjusted =
    outgoingCostCents +
    (direction === 'paid' ? paymentCents : direction === 'received' ? -paymentCents : 0);
  if (!Number.isSafeInteger(adjusted)) throw Error('Montant trop élevé.');
  // Never create negative inventory cost: excess cash is tracked separately as realized gain.
  const transferredCostCents = Math.max(0, adjusted),
    realizedGainCents = Math.max(0, -adjusted);
  const total = weights.reduce((n, w) => n + BigInt(w), 0n);
  const parts = weights.map((w, index) => {
    const numerator = BigInt(transferredCostCents) * BigInt(w);
    return { index, cost: Number(numerator / total), remainder: numerator % total };
  });
  let remaining = transferredCostCents - parts.reduce((n, p) => n + p.cost, 0);
  for (const part of [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  )) {
    if (!remaining) break;
    part.cost++;
    remaining--;
  }
  return { costs: parts.map((p) => p.cost), transferredCostCents, realizedGainCents };
}
export function discountedTradeValue(estimate: number, discount: number) {
  amount(estimate);
  if (
    !Number.isFinite(discount) ||
    discount < 0 ||
    discount >= 100 ||
    Math.abs(Math.round(discount * 100) - discount * 100) > 0.000001
  )
    throw Error('La décote doit être comprise entre 0 et 99,99 %.');
  return Number((BigInt(estimate) * BigInt(10000 - Math.round(discount * 100)) + 5000n) / 10000n);
}
export type ExchangeDraftLine = {
  tcg?: 'pokemon' | 'riftbound' | 'other';
  language?: BusinessLanguage;
  catalogueReference?: CatalogueReference;
  catalogueImageUrl?: string;

  itemId?: string;
  name: string;
  quantity: string;
  value: string;
  asking: string;
  estimate: string;
  discount: string;
  vatRegime: 'margin' | 'other';
  taxRate: string;
  productType: 'card' | 'sealed' | 'other';
  series: string;
  identifier: string;
};
export const emptyExchangeLine = (): ExchangeDraftLine => ({
  name: '',
  quantity: '1',
  value: '',
  asking: '',
  estimate: '',
  discount: '0',
  vatRegime: 'margin',
  taxRate: '21',
  productType: 'card',
  series: '',
  identifier: '',
});
export function exchangeLinePayload(line: ExchangeDraftLine): ExchangeLine {
  const estimate = line.estimate.trim() ? moneyInput(line.estimate) : undefined;
  const discount = estimate === undefined ? undefined : Number(line.discount.replace(',', '.'));
  return {
    vatRegime: line.vatRegime,
    taxRateBps: line.vatRegime === 'margin' ? 0 : moneyInput(line.taxRate),
    itemId: line.itemId,
    name: line.name.trim(),
    quantity: Number(line.quantity),
    valueCents:
      estimate === undefined ? moneyInput(line.value) : discountedTradeValue(estimate, discount!),
    askingPriceCents: line.asking.trim() ? moneyInput(line.asking) : undefined,
    estimatedValueCents: estimate,
    discountPercent: discount,
    productType: line.productType,
    tcg: line.tcg,
    language: line.language,
    catalogueReference: line.catalogueReference,
    catalogueImageUrl: line.catalogueImageUrl,
    series: line.series.trim(),
    identifier: line.identifier.trim(),
  };
}
export function exchangeDraftLine(line: ExchangeLine): ExchangeDraftLine {
  return {
    ...emptyExchangeLine(),
    ...line,
    quantity: String(line.quantity),
    value: moneyDraft(line.valueCents),
    asking: line.askingPriceCents === undefined ? '' : moneyDraft(line.askingPriceCents),
    estimate: line.estimatedValueCents === undefined ? '' : moneyDraft(line.estimatedValueCents),
    discount: String(line.discountPercent ?? 0),
    taxRate: moneyDraft(line.taxRateBps ?? 2100),
    productType: line.productType ?? 'card',
    series: line.series ?? '',
    identifier: line.identifier ?? '',
  };
}
