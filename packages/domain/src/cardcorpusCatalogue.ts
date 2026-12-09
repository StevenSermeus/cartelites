import { z } from 'zod';
import type {
  CatalogueCard,
  CatalogueSearchAdapter,
  CatalogueSearchInput,
  CatalogueSearchResult,
} from './cardCatalogue';
import { CatalogueReferenceSchema, type CatalogueReference } from './cardCatalogue';
import { isRecognitionLanguage, recognitionCatalogs } from './scannerLanguages';
const text = z.string().min(1);
const cardSchema = z.object({
  id: text,
  set: text,
  name: text,
  language: text,
  number: z.object({ printed: text.optional(), short: text }).optional(),
  picture: z.object({ front: z.object({ image: text }).optional() }).optional(),
});
const setsSchema = z.object({ catalog: text, sets: z.array(z.object({ id: text, name: text })) });
const cardsSchema = z.object({ catalog: text, cards: z.array(cardSchema) });
const normalized = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const numberKey = (s: string) =>
  normalized(s)
    .replace(/\s/g, '')
    .replace(/\d+/g, (n) => String(Number(n)));
export type CardCorpusOptions = {
  /** Immutable commit, release or manifest digest, NOT the API schema version. */
  snapshotVersion: string;
  /** May read a verified local snapshot. No automatic network fallback. */
  loadJson: (relativePath: string) => Promise<unknown>;
};
/** Read-only pilot. A bounded cache holds one catalog, not all sixteen. */
export function createCardCorpusCatalogue(options: CardCorpusOptions): CatalogueSearchAdapter & {
  resolve(reference: CatalogueReference): Promise<CatalogueCard>;
  clear(): void;
} {
  if (!options.snapshotVersion.trim()) throw new Error('Version du catalogue requise.');
  let cache: { catalog: string; value: Promise<CatalogueCard[]> } | undefined;
  async function load(catalog: string): Promise<CatalogueCard[]> {
    if (cache?.catalog === catalog) return cache.value;
    const value = (async () => {
      const [rawCards, rawSets, rawIndex] = await Promise.all([
        options.loadJson(`cards/${catalog}.json`),
        options.loadJson(`sets/${catalog}.json`),
        options.loadJson('index.json'),
      ]);
      const cards = cardsSchema.parse(rawCards),
        sets = setsSchema.parse(rawSets);
      if (cards.catalog !== catalog || sets.catalog !== catalog)
        throw new Error('Catalogue incohérent.');
      const index = z
        .object({ pictures: z.object({ sized: text, widths: z.array(z.number()) }) })
        .parse(rawIndex);
      if (
        !index.pictures.widths.includes(480) ||
        !index.pictures.sized.includes('{id}') ||
        !index.pictures.sized.includes('{width}')
      )
        throw new Error('Format d’image non pris en charge.');
      const names = new Map(sets.sets.map((set) => [set.id, set.name]));
      const seen = new Set<string>();
      return cards.cards.map((card) => {
        const setName = names.get(card.set);
        if (!setName) throw new Error('Extension manquante.');
        const key = JSON.stringify([card.set, card.id]);
        if (seen.has(key)) throw new Error('Identité de carte dupliquée.');
        seen.add(key);
        const picture = card.picture?.front?.image;
        let image: string | undefined;
        if (picture) {
          image = index.pictures.sized
            .replace('{width}', '480')
            .replace('{id}', encodeURIComponent(picture));
          if (new URL(image).protocol !== 'https:') throw new Error('URL d’image invalide.');
        }
        return {
          reference: {
            provider: 'cardcorpus' as const,
            cardId: card.id,
            setId: card.set,
            printedLanguage: card.language,
            catalogueVersion: options.snapshotVersion,
          },
          name: card.name,
          setName,
          printedNumber: card.number?.printed ?? card.number?.short ?? '',
          image,
        };
      });
    })();
    const current = { catalog, value };
    cache = current;
    try {
      return await value;
    } catch (error) {
      if (cache === current) cache = undefined;
      throw error;
    }
  }
  return {
    clear() {
      cache = undefined;
    },
    async search(input: CatalogueSearchInput): Promise<CatalogueSearchResult> {
      const page = Math.max(1, Math.floor(input.page ?? 1) || 1);
      const pageSize = Math.min(100, Math.max(1, Math.floor(input.pageSize ?? 24) || 24));
      const result = (
        status: CatalogueSearchResult['status'],
        message: string,
        cards: CatalogueCard[] = [],
        hasMore = false,
      ) => ({ status, message, cards, hasMore, page });
      if (!isRecognitionLanguage(input.language))
        return result('unsupported', 'Langue de catalogue non prise en charge.');
      if (!input.query.trim()) return result('empty', 'Saisissez un nom ou un numéro.');
      try {
        const all = await load(recognitionCatalogs[input.language]);
        const query = normalized(input.query);
        const number = query.match(/(?:^|\s)([a-z]*\d+[a-z]*(?:\s*\/\s*[a-z\d-]+)?)(?=$|\s)/i);
        const name = number ? query.replace(number[0], ' ').trim() : query;
        const matched = all.filter((card) => {
          if (card.reference.printedLanguage !== input.language) return false;
          if (name && !normalized(`${card.name} ${card.setName}`).includes(name)) return false;
          if (!number) return true;
          const wanted = numberKey(number[1]);
          return (
            numberKey(card.printedNumber) === wanted ||
            (!wanted.includes('/') && numberKey(card.printedNumber.split('/')[0]) === wanted)
          );
        });
        const start = (page - 1) * pageSize,
          cards = matched.slice(start, start + pageSize);
        return result(
          cards.length ? 'ok' : 'empty',
          'Données CardCorpus · CC BY 4.0 · https://www.cardcorpus.com',
          cards,
          start + pageSize < matched.length,
        );
      } catch {
        return result(
          'unavailable',
          'Catalogue CardCorpus indisponible ou invalide. Aucun remplacement automatique par TCGdex.',
        );
      }
    },
    async resolve(input) {
      const reference = CatalogueReferenceSchema.parse(input);
      if (reference.provider !== 'cardcorpus') throw new Error('Fournisseur incompatible.');
      if (reference.catalogueVersion !== options.snapshotVersion)
        throw new Error('Version de catalogue incompatible.');
      if (reference.variantId)
        throw new Error('Résolution de variante non disponible dans ce pilote.');
      // Set ids carry their catalog; this also handles multilingual special sets.
      const catalog = reference.setId.split('/')[0];
      if (!(Object.values(recognitionCatalogs) as string[]).includes(catalog))
        throw new Error('Catalogue inconnu.');
      const card = (await load(catalog)).find(
        (card) =>
          card.reference.setId === reference.setId &&
          card.reference.cardId === reference.cardId &&
          card.reference.printedLanguage === reference.printedLanguage,
      );
      if (!card) throw new Error('Référence de carte introuvable.');
      return card;
    },
  };
}
