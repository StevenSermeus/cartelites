import { load, type CheerioAPI } from 'cheerio';

export type WorkerTarget = {
  productUrl: string;
  cardName: string;
  language: string;
  finish: string;
  flags: string[];
  condition: string;
  countryPolicy: 'be_fr' | 'all';
};
export type WorkerOffer = {
  listingId: string;
  priceMinor: number;
  sellerName: string;
  sellerCountry: string | null;
  sellerSalesCount: number | null;
  sellerSalesDisplay: string | null;
  comment: string | null;
  commentTruncated: boolean;
  quantity: number | null;
};
const countries: Record<string, string> = {
  Austria: 'AT',
  Belgium: 'BE',
  Bulgaria: 'BG',
  Croatia: 'HR',
  Cyprus: 'CY',
  Czechia: 'CZ',
  'Czech Republic': 'CZ',
  Denmark: 'DK',
  Estonia: 'EE',
  Finland: 'FI',
  France: 'FR',
  Germany: 'DE',
  Greece: 'GR',
  Hungary: 'HU',
  Iceland: 'IS',
  Ireland: 'IE',
  Italy: 'IT',
  Latvia: 'LV',
  Liechtenstein: 'LI',
  Lithuania: 'LT',
  Luxembourg: 'LU',
  Malta: 'MT',
  Netherlands: 'NL',
  Norway: 'NO',
  Poland: 'PL',
  Portugal: 'PT',
  Romania: 'RO',
  Slovakia: 'SK',
  Slovenia: 'SI',
  Spain: 'ES',
  Sweden: 'SE',
  Switzerland: 'CH',
  'United Kingdom': 'GB',
  'Northern Ireland': 'GB',
  Japan: 'JP',
  'United States': 'US',
  Canada: 'CA',
  Australia: 'AU',
  Singapore: 'SG',
  'New Zealand': 'NZ',
};
const languages: Record<string, string> = {
  French: 'fr',
  English: 'en',
  German: 'de',
  Italian: 'it',
  Spanish: 'es',
  Japanese: 'ja',
  Portuguese: 'pt',
  Russian: 'ru',
  Korean: 'ko',
  'Simplified Chinese': 'zh-hans',
  'Chinese (Simplified)': 'zh-hans',
  'Traditional Chinese': 'zh-hant',
  'Chinese (Traditional)': 'zh-hant',
};
const conditions = new Set(['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO']);
// Text from a tooltip may still contain encoded entities. It is parsed as text, never executed.
const tooltipText = (value: string) =>
  load(`<span>${value}</span>`)('span')
    .text()
    .replace(/\u00a0/g, ' ');
const labels = ($: CheerioAPI, row: ReturnType<CheerioAPI>) =>
  row
    .find('[aria-label],[data-bs-original-title],[title]')
    .map((_, el) =>
      ['aria-label', 'data-bs-original-title', 'title']
        .map((name) => $(el).attr(name))
        .filter(Boolean)
        .map((value) => tooltipText(value!)),
    )
    .get();
function cents(text: string): number | null {
  const raw = text.replace(/[\s\u00a0\u202f]/g, '');
  if (!/^(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}€$/.test(raw) && !/^\d+(?:\.\d{2})?€$/.test(raw))
    return null;
  const value = raw.slice(0, -1),
    normalized = value.includes(',') ? value.replace(/\./g, '').replace(',', '.') : value;
  const [whole, fraction = '00'] = normalized.split('.');
  const amount = Number(whole) * 100 + Number(fraction);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}
function exactSales(tooltip: string): number | null {
  const match = tooltipText(tooltip).match(/(?:^|\|)\s*([\d.,\s]+)\s+Sales\b/i);
  if (!match) return null;
  const count = Number(match[1].replace(/[.,\s]/g, ''));
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}
function boundedComment(value: string) {
  const text = value.trim();
  let comment = '',
    size = 0;
  for (const char of text) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 2048) return { comment, commentTruncated: true };
    comment += char;
    size += bytes;
  }
  return { comment: comment || null, commentTruncated: false };
}
const productPath = (url: URL) => url.pathname.replace(/^\/[a-z]{2}\//, '/').replace(/\/$/, '');

/** Parse a rendered product page. Pagination and inaccessible rows never imply empty supply. */
export function parseCardmarketPage(
  html: string,
  target: WorkerTarget,
  finalUrl: string,
  now = Date.now(),
  evidence: {
    fromStart?: boolean;
    exhausted?: boolean;
    finishFilter?: 'regular' | 'holo' | 'reverse';
    priceOrderVerified?: boolean;
  } = {},
) {
  const $ = load(html),
    title = $('title').text();
  if (
    /just a moment|attention required|access denied/i.test(title) ||
    $('#challenge-form,#cf-challenge-running').length
  )
    throw new Error('challenge');
  const expected = new URL(target.productUrl),
    actual = new URL(finalUrl);
  if (
    actual.protocol !== 'https:' ||
    actual.hostname !== 'www.cardmarket.com' ||
    actual.port ||
    !/^\/[a-z]{2}\/Pokemon\/Products\/Singles\//.test(actual.pathname)
  )
    throw new Error('identity_mismatch');
  const ids = $('input[name="idProduct"]')
    .map((_, el) => $(el).attr('value'))
    .get();
  const expectedId = expected.searchParams.get('idProduct');
  if (ids.length && (!ids.every((id) => /^[1-9]\d*$/.test(id)) || new Set(ids).size !== 1))
    throw new Error('identity_mismatch');
  if (
    expectedId
      ? !ids.length || ids[0] !== expectedId
      : productPath(actual) !== productPath(expected)
  )
    throw new Error('identity_mismatch');
  const heading = $('h1').first().text().trim();
  if (!heading) throw new Error('unknown_dom');
  for (const raw of [
    $('link[rel="canonical"]').attr('href'),
    $('meta[property="og:url"]').attr('content'),
  ].filter(Boolean)) {
    const metadata = new URL(raw!, actual);
    if (metadata.hostname !== actual.hostname || productPath(metadata) !== productPath(actual))
      throw new Error('identity_mismatch');
  }
  const wantedCondition = target.condition === 'M' ? 'MT' : target.condition;
  if (evidence.finishFilter && evidence.finishFilter !== target.finish)
    throw new Error('filter_mismatch');
  if (
    !conditions.has(wantedCondition) ||
    !['regular', 'reverse', 'holo'].includes(target.finish) ||
    target.flags.some((flag) => !['signed', 'altered', 'firstEdition'].includes(flag))
  )
    throw new Error('unsupported_variant');
  const rows = $('#table .table-body .article-row');
  const fromStart = evidence.fromStart ?? Number($('#articlePage').val() ?? 1) === 1;
  const needsLogin = /log\s*in to see more offers|login to see more offers/i.test($('body').text());
  const hasMore =
    needsLogin ||
    $(
      '#loadMoreButton,.pagination a[rel="next"],a[aria-label="Next"],a[aria-label="Suivant"]',
    ).filter(
      (_, el) =>
        !$(el).is('[disabled],[aria-disabled="true"],.disabled,.d-none') &&
        !/display:\s*none/i.test($(el).attr('style') ?? ''),
    ).length > 0;
  const noOffers =
    /no articles available|no offers available|no articles found|aucun(?:e)? (?:article|offre)/i.test(
      $('#table,.alert').text(),
    );
  if (!rows.length && !noOffers) throw new Error(needsLogin ? 'login_needed' : 'unknown_dom');
  const offers: WorkerOffer[] = [];
  let uncertain = false,
    priceOrderConsistent = true,
    previousPrice = -1;
  const seen = new Map<string, WorkerOffer>();
  rows.each((_, el) => {
    const row = $(el),
      listingId = row.attr('id')?.match(/^articleRow(\d+)$/)?.[1];
    const price = cents(
      row
        .find('.col-offer .price-container .color-primary,.mobile-offer-container .color-primary')
        .first()
        .text(),
    );
    if (price === null) {
      uncertain = true;
      return;
    }
    if (price < previousPrice) priceOrderConsistent = false;
    previousPrice = price;
    const condition = row
      .find('.article-condition .badge')
      .first()
      .text()
      .trim()
      .toUpperCase()
      .replace(/^M$/, 'MT');
    if (!conditions.has(condition)) {
      uncertain = true;
      return;
    }
    if (condition !== wantedCondition) return;
    const attributes = labels($, row.find('.product-attributes'));
    const languageLabels = attributes.filter((value) => Object.hasOwn(languages, value));
    if (!languageLabels.length) {
      uncertain = true;
      return;
    }
    if (languages[languageLabels[0]] !== target.language.toLowerCase()) return;
    const location = labels($, row.find('.seller-info')).find((value) =>
      /^Item location:\s*/i.test(value),
    );
    const sellerCountry = location
      ? (countries[location.replace(/^Item location:\s*/i, '').trim()] ?? null)
      : null;
    if (target.countryPolicy === 'be_fr') {
      if (!sellerCountry) {
        uncertain = true;
        return;
      }
      if (!['BE', 'FR'].includes(sellerCountry)) return;
    }
    const reverse = attributes.some((value) =>
      /^(?:reverse holo|reverse foil|reverse-holo|reverse holographic)$/i.test(value),
    );
    const holo = attributes.some((value) => /^(?:foil|holo|holographic)$/i.test(value));
    const regular = attributes.some((value) => /^(?:regular|non-foil|non-holo)$/i.test(value));
    const rowFinish = reverse
      ? 'reverse'
      : holo
        ? 'holo'
        : regular
          ? 'regular'
          : evidence.finishFilter;
    if (!rowFinish) {
      uncertain = true;
      return;
    }
    if (rowFinish !== target.finish) return;
    const rowFlags = [
      ['signed', /^(?:signed|signature)$/i],
      ['altered', /^altered$/i],
      ['firstEdition', /^(?:first edition|1st edition)$/i],
    ] as const;
    if (
      rowFlags.some(
        ([flag, pattern]) =>
          attributes.some((value) => pattern.test(value)) !== target.flags.includes(flag),
      )
    )
      return;
    const sellerName = row.find('.seller-name a[href*="/Users/"]').first().text().trim();
    if (!listingId || !sellerName || sellerName.length > 160) {
      uncertain = true;
      return;
    }
    const badge = row.find('.sell-count').first();
    const sellerSalesCount = exactSales(
      badge.attr('data-bs-original-title') ?? badge.attr('title') ?? '',
    );
    const display = badge.text().trim();
    const amount = row
      .find('.col-offer .amount-container .item-count,.mobile-offer-container .item-count')
      .first()
      .text()
      .trim();
    const quantity =
      /^\d+$/.test(amount) && Number.isSafeInteger(Number(amount)) ? Number(amount) : null;
    const comment = row.find('.product-comments').first();
    const offer: WorkerOffer = {
      listingId,
      priceMinor: price,
      sellerName,
      sellerCountry,
      sellerSalesCount,
      sellerSalesDisplay:
        sellerSalesCount === null && /^[\d.,]+\s*[KM]?$/i.test(display) ? display : null,
      ...boundedComment(comment.text() || comment.find('[aria-label]').attr('aria-label') || ''),
      quantity: quantity && quantity > 0 ? quantity : null,
    };
    const duplicate = seen.get(listingId);
    if (duplicate) {
      if (JSON.stringify(duplicate) !== JSON.stringify(offer)) uncertain = true;
      return;
    }
    seen.set(listingId, offer);
    offers.push(offer);
  });
  const selected = offers
    .sort((a, b) => a.priceMinor - b.priceMinor || a.listingId.localeCompare(b.listingId))
    .slice(0, 20);
  const exhausted =
    !needsLogin && !hasMore && (evidence.exhausted ?? (rows.length < 50 || noOffers));
  // An ascending sample alone does not establish the order of unseen offers.
  // Exhausting the complete result set permits a local minimum without site ordering.
  const verified =
    fromStart &&
    !uncertain &&
    (exhausted || (evidence.priceOrderVerified === true && priceOrderConsistent));
  const coverage =
    verified && selected.length >= 20
      ? ('top_k_verified' as const)
      : verified && exhausted
        ? ('exhausted' as const)
        : ('partial' as const);
  return {
    observedAt: now,
    offers: selected,
    coverage,
    firstPriceVerified: verified && (selected.length > 0 || coverage === 'exhausted'),
    parserVersion: 'cm-node-3',
    limitation:
      coverage === 'partial'
        ? needsLogin
          ? 'Connexion requise pour poursuivre les offres.'
          : !evidence.priceOrderVerified && !exhausted
            ? 'Tri par prix non vérifié; minimum de cet échantillon uniquement.'
            : 'Pagination ou attributs incomplets; couverture partielle.'
        : null,
    hasMore,
    needsLogin,
    rowsSeen: rows.length,
    productId: ids[0] ?? null,
    productUrl: actual.origin + actual.pathname,
  };
}
