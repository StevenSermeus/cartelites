import { catalogueImageSources } from '../../../packages/domain/src/catalogueImages';

// Exact TCGDex editions. Names, numbers, sets and artwork always come from the same record.
export const demoCardIds = ['sv08-238', 'sv03.5-151', 'sv03.5-006', 'sv01-245',
  'swsh8-157', 'base1-58', 'swsh12-186', 'swsh7-218', 'sv08.5-161',
  'sv03.5-009', 'sv01-244', 'swsh7-180'] as const;

export async function loadDemoCatalogue(transport: typeof fetch = fetch) {
  return Promise.all(demoCardIds.map(async (id) => {
    const response = await transport(`https://api.tcgdex.net/v2/fr/cards/${id}`, {
      signal: AbortSignal.timeout(18000), credentials: 'omit',
    });
    if (!response.ok) throw new Error(`Carte TCGDex indisponible : ${id} (${response.status})`);
    const card = await response.json();
    if (card.id !== id || !card.name || !card.localId || !card.set?.id || !card.set?.name || !card.set?.cardCount?.official)
      throw new Error(`Métadonnées TCGDex incomplètes : ${id}`);
    // Missing artwork stays missing; another edition's picture is never substituted.
    if (card.image && new URL(card.image).hostname !== 'assets.tcgdex.net')
      throw new Error(`Origine du visuel TCGDex inattendue : ${id}`);
    return {
      name: String(card.name), tcg: 'pokemon', language: 'fr',
      series: String(card.set.name), identifier: `${card.localId}/${card.set.cardCount.official}`,
      catalogueCardId: id, catalogueSetId: String(card.set.id),
      catalogueImageUrl: catalogueImageSources(card.image, 'high')[0],
    };
  }));
}
