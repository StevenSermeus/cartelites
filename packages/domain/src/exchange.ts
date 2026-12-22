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
    const discounts = new Map<
      number,
      { percent: number; estimate: number; value: number; perLine: boolean }
    >();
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
        if (line.discountPercent === undefined)
          throw Error('La décote ne correspond pas à la valeur de trade.');
        const lineValue = discountedTradeValue(line.estimatedValueCents, line.discountPercent);
        const key = Math.round(line.discountPercent * 100);
        const group = discounts.get(key) ?? {
          percent: line.discountPercent,
          estimate: 0,
          value: 0,
          perLine: true,
        };
        group.estimate = amount(group.estimate + line.estimatedValueCents);
        group.value = amount(group.value + line.valueCents);
        group.perLine &&= lineValue === line.valueCents;
        discounts.set(key, group);
      } else if (line.discountPercent !== undefined)
        throw Error('Renseignez la valeur estimée avant la décote.');
      total = amount(total + line.valueCents);
    }
    // The discount applies to the lot total; per-line rounding is still accepted from older app builds.
    for (const group of discounts.values())
      if (!group.perLine && discountedTradeValue(group.estimate, group.percent) !== group.value)
        throw Error('La décote ne correspond pas à la valeur de trade.');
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
  const gap =
    amount(given + (direction === 'paid' ? payment : 0)) -
    amount(received + (direction === 'received' ? payment : 0));
  if (gap !== 0)
    throw Error(
      `Écart de ${euros(Math.abs(gap))} : les valeurs de trade doivent être équilibrées avec le complément.`,
    );
  return { given, received, payment };
}
const euros = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`;
/** Complement the shop must receive (positive) or pay (negative) to balance both baskets. */
export function exchangeComplement(givenCents: number, receivedCents: number) {
  const cents = givenCents - receivedCents;
  return {
    direction: (cents > 0 ? 'received' : cents < 0 ? 'paid' : 'none') as Exchange['direction'],
    cents: Math.abs(cents),
  };
}
/** Largest remainder split of `total` proportionally to positive weights, ties in input order. */
function allocateCents(total: number, weights: number[]) {
  const sum = weights.reduce((n, w) => n + BigInt(w), 0n);
  const parts = weights.map((w, index) => {
    const numerator = BigInt(total) * BigInt(w);
    return { index, cents: Number(numerator / sum), remainder: numerator % sum };
  });
  let remaining = total - parts.reduce((n, p) => n + p.cents, 0);
  for (const part of [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  )) {
    if (!remaining) break;
    part.cents++;
    remaining--;
  }
  return parts.map((p) => p.cents);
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
  return {
    costs: allocateCents(transferredCostCents, weights),
    transferredCostCents,
    realizedGainCents,
  };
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
  /** Stock unit price: the lot value follows the quantity until the value is edited by hand. */
  unitPriceCents?: number;
  valueEdited?: boolean;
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
/** Payloads for a whole basket: lines sharing a discount get the discount of their summed estimate. */
export function exchangeLinesPayload(lines: ExchangeDraftLine[]): ExchangeLine[] {
  const payload = lines.map(exchangeLinePayload);
  const groups = new Map<number, number[]>();
  payload.forEach((line, index) => {
    if (line.estimatedValueCents === undefined) return;
    const key = Math.round(line.discountPercent! * 100);
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });
  for (const indexes of groups.values()) {
    const estimates = indexes.map((i) => payload[i].estimatedValueCents!);
    if (indexes.length < 2 || estimates.some((n) => n === 0)) continue;
    const total = discountedTradeValue(
      amount(estimates.reduce((a, b) => a + b, 0)),
      payload[indexes[0]].discountPercent!,
    );
    allocateCents(total, estimates).forEach((valueCents, j) => {
      payload[indexes[j]] = { ...payload[indexes[j]], valueCents };
    });
  }
  return payload;
}
export function updateExchangeDraftLine<T extends ExchangeDraftLine>(
  line: T,
  field: keyof ExchangeDraftLine,
  value: string,
): T {
  if (field === 'value') return { ...line, value, valueEdited: true };
  if (field === 'quantity' && line.unitPriceCents !== undefined && !line.valueEdited) {
    const quantity = Number(value);
    if (/^\d+$/.test(value.trim()) && quantity >= 1) {
      const cents = quantity * line.unitPriceCents;
      if (Number.isSafeInteger(cents))
        return { ...line, quantity: value, value: moneyDraft(cents) };
    }
  }
  return { ...line, [field]: value };
}
export function exchangeDraftLine(line: ExchangeLine): ExchangeDraftLine {
  return {
    ...emptyExchangeLine(),
    ...line,
    valueEdited: true,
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
