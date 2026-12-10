import { validateCatalogGraph } from './validate';
import { catalogPlanDigest } from '../../../../convex/shared/catalogDigest';
import { stableId, type CatalogRecord } from './pokemon';
/** A counterpart must agree on all source fields that identify its physical appearance.
 * Names/rules/flavor and publicCode are localized; canonicalRank is source ordering only. */
function counterpartKey(p: any): string | undefined {
  if (!p.cardId || !p.setId || !p.shortCode || !p.artVariant || !p.finish ||
      typeof p.isSigned !== 'boolean' || typeof p.isOvernumbered !== 'boolean' ||
      !Array.isArray(p.markers) || !p.size) return;
  const canonical = (value: any): any => Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
      : value;
  return JSON.stringify(canonical([
    p.cardId, p.setId, p.shortCode, p.artVariant, p.finish, p.isSigned,
    p.isOvernumbered, p.markers.map(canonical).sort((a: any, b: any) => {
      const left = JSON.stringify(a), right = JSON.stringify(b);
      return left < right ? -1 : left > right ? 1 : 0;
    }),
    p.size, p.rarity ?? null, p.artist ?? null, p.printedYear ?? null,
    p.comment ?? null,
    [...(p.distributionChannels ?? [])].sort(),
  ]));
}
/** Adapter reads pinned bytes only. Unknown source language codes fail closed. */
export function riftboundPlan(raw: any, checksum: string, attribution: string) {
  if (
    !raw ||
    !Array.isArray(raw.sets) ||
    !raw.cards ||
    !raw.printings ||
    !/^[a-f0-9]{64}$/.test(checksum) ||
    !attribution.trim()
  )
    throw new Error('INVALID_RIFTBOUND_SNAPSHOT');
  const languageCodes: Record<string, string> = {
    EN: 'en',
    FR: 'fr',
    SC: 'zh-Hans',
    TC: 'zh-Hant',
    KR: 'ko',
  };
  const records = new Map<string, CatalogRecord>();
  const languages = new Set<string>();
  const sets = new Map<string, any>(raw.sets.map((s: any) => [s.id, s]));
  const id = (kind: string, ...parts: string[]) => stableId('riftbound', kind, ...parts);
  const add = (r: CatalogRecord) => {
    const clean = JSON.parse(JSON.stringify(r));
    const old = records.get(r.id);
    if (old && JSON.stringify(old) !== JSON.stringify(clean))
      throw new Error('RIFTBOUND_ID_CONFLICT');
    records.set(r.id, clean);
    return clean;
  };
  const englishImages = new Map<string, { printingId: string; image: string }[]>();
  for (const [printingId, p] of Object.entries(raw.printings) as [string, any][]) {
    const key = counterpartKey(p);
    if (p.language !== 'EN' || !p.images?.[0]?.imageId || !key) continue;
    englishImages.set(key, [...(englishImages.get(key) ?? []), { printingId, image: p.images[0].imageId }]);
  }
  let borrowedFrenchImages = 0;
  add({ kind: 'game', id: 'riftbound', gameId: 'riftbound', name: 'Riftbound', attribution });
  for (const [printingId, value] of Object.entries(raw.printings)) {
    const p = value as any;
    const language = languageCodes[p.language];
    if (!language) throw new Error('UNSUPPORTED_RIFTBOUND_LANGUAGE:' + p.language);
    languages.add(language);
    const sourceCard = raw.cards[p.cardId],
      set = sets.get(p.setId);
    if (!sourceCard || !set || typeof p.publicCode !== 'string')
      throw new Error('RIFTBOUND_REFERENCE_MISSING');
    const seriesId = id('series', language);
    add({ kind: 'series', id: seriesId, gameId: 'riftbound', language, name: 'Riftbound' });
    const setId = id('set', p.setId, language),
      cardId = id('card', p.setId, p.cardId, language, p.publicCode);
    add({
      kind: 'set',
      id: setId,
      gameId: 'riftbound',
      language,
      seriesId,
      sourceSetId: p.setId,
      name: set.name,
      code: set.slug,
      category: set.setType ?? 'unknown',
      releaseDate:
        set.releases?.[p.language]?.releasedAt?.slice(
          0,
          set.releases?.[p.language]?.precision === 'year'
            ? 4
            : set.releases?.[p.language]?.precision === 'month'
              ? 7
              : 10,
        ) ?? undefined,
    });
    add({
      kind: 'card',
      id: cardId,
      gameId: 'riftbound',
      language,
      setId,
      seriesId,
      category: set.setType ?? 'unknown',
      setName: set.name,
      sourceSetId: p.setId,
      sourceCardId: p.cardId,
      name: p.printedName || sourceCard.name,
      number: p.publicCode,
      code: set.slug,
    });
    const pid = id('printing', printingId);
    const key = counterpartKey(p);
    const donors = language === 'fr' && !p.images?.[0]?.imageId && key
      ? englishImages.get(key) ?? [] : [];
    const donor = donors.length === 1 ? donors[0] : undefined;
    const image = p.images?.[0]?.imageId ?? donor?.image;
    const borrowedFromPrintingId = donor ? id('printing', donor.printingId) : undefined;
    const imageStatus = donor ? 'borrowed' : image ? 'own' : 'missing';
    if (donor) borrowedFrenchImages++;
    const assetId = image ? id('asset', printingId) : undefined;
    add({
      kind: 'printing',
      id: pid,
      gameId: 'riftbound',
      language,
      setId,
      cardId,
      name: p.printedName || sourceCard.name,
      sourceVariantId: printingId,
      variant: [p.artVariant, p.isSigned ? 'signed' : ''].filter(Boolean).join(' '),
      finish: p.finish,
      assetId,
      imageStatus,
      borrowedFromPrintingId,
    });
    if (image) {
      if (typeof image !== 'string' || !/^[a-f0-9-]+$/.test(image))
        throw new Error('INVALID_RIFTBOUND_IMAGE');
      add({
        kind: 'asset',
        id: assetId!,
        gameId: 'riftbound',
        language,
        imageId: image,
        imageTemplate: 'https://openrift.app/media/cards/{id}-400w.webp',
        attribution,
        imageStatus,
        borrowedFromPrintingId,
      });
    }
    add({
      kind: 'externalRef',
      id: id('externalRef', printingId),
      gameId: 'riftbound',
      language,
      provider: 'openrift',
      externalId: printingId,
      targetKind: 'printing',
      targetId: pid,
      verified: true,
    });
  }
  const representatives = new Map<string, any>();
  for (const [printingId, p] of Object.entries(raw.printings) as [string, any][]) {
    const language = languageCodes[p.language],
      cardId = id('card', p.setId, p.cardId, language, p.publicCode),
      prior = representatives.get(cardId);
    if (
      !prior ||
      (p.canonicalRank ?? Infinity) < (prior.p.canonicalRank ?? Infinity) ||
      ((p.canonicalRank ?? Infinity) === (prior.p.canonicalRank ?? Infinity) &&
        printingId < prior.id)
    )
      representatives.set(cardId, { id: printingId, p });
  }
  for (const [cardId, { id: printingId }] of representatives) {
    const card = records.get(cardId)!,
      printing = records.get(id('printing', printingId))!;
    card.defaultPrintingId = printing.id;
    card.assetId = printing.assetId;
    card.imageStatus = printing.imageStatus;
    card.borrowedFromPrintingId = printing.borrowedFromPrintingId;
  }
  validateCatalogGraph(records);
  const sorted = [...records.values()]
    .map((r) => JSON.parse(JSON.stringify(r)))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const digest = catalogPlanDigest(sorted);
  return {
    gameId: 'riftbound',
    sourceId: 'riftbound',
    version: `${checksum}:adapter2:${digest.slice(0, 24)}`,
    checksum: digest,
    attribution,
    languages: [...languages].sort(),
    records: sorted,
    report: {
      borrowedFrenchImages,
      sourceCards: Object.keys(raw.cards).length,
      sourcePrintings: Object.keys(raw.printings).length,
      languages: [...languages].sort(),
      records: sorted.length,
      attribution,
      availability: 'source snapshot only; no completeness claim beyond returned printings',
    },
  };
}
