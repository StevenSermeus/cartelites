import type { CatalogueReference } from './cardCatalogue';
import { recognitionLanguageLabels, type RecognitionLanguage } from './scannerLanguages';
/** Public, published catalog DTOs. No transport here can request upstream metadata. */
export type CatalogStatus = 'ok' | 'empty' | 'unsupported' | 'not_initialized' | 'unavailable';
export type CatalogRecord = {
  id: string;
  kind?: string;
  name: string;
  englishName?: string;
  speciesIds?: number[];
  gameId: string;
  language: string;
  region?: string;
  seriesId?: string;
  setId?: string;
  setName?: string;
  cardId?: string;
  printingId?: string;
  number?: string;
  code?: string;
  category?: string;
  releaseDate?: string;
  releaseDateInferred?: boolean;
  logoUrl?: string;
  variant?: string;
  finish?: string;
  edition?: string;
  imageStatus?: string;
  imageLanguage?: string;
  imageId?: string;
  imageTemplate?: string;
  imageSizes?: number[];
  attribution?: string;
  borrowedFromPrintingId?: string;
  checklistCount?: number;
  printingCount?: number;
};
export type CatalogSpeciesMatch = {
  id: number;
  name: string;
  input: string;
  matchType: 'exact' | 'prefix' | 'fuzzy' | 'selected';
};
export type CatalogSpeciesSuggestion = { id: number; name: string };
export type CatalogPage = {
  status: CatalogStatus;
  items: CatalogRecord[];
  nextCursor: string | null;
  version?: string;
  speciesMatch?: CatalogSpeciesMatch;
  suggestions?: CatalogSpeciesSuggestion[];
};
export type CatalogGame = {
  id: string;
  name: string;
  languages: string[];
  attribution?: string;
  version: string;
};
export type CatalogResolution = {
  reference?: { provider: string; externalId: string; language: string; targetKind: string; targetId: string };
  status: CatalogStatus | 'ambiguous';
  item?: CatalogRecord | null;
  version?: string;
};
export type CatalogDetail = CatalogPage & { item: CatalogRecord | null };
export type CatalogStock = {
  id: string;
  name: string;
  condition?: string;
  language?: string;
  quantity: number;
  priceCents?: number;
  gradingCompany?: string;
  gradingGrade?: string;
  imageUrl?: string;
};
export type CatalogStockPage = {
  status: CatalogStatus;
  items: CatalogStock[];
  nextCursor: string | null;
};
export type CatalogRequest = <T>(path: string) => Promise<T>;
const parameters = (values: Record<string, string | number | undefined>) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== '') query.set(key, String(value));
  return query.toString();
};
export function createLocalCatalog(request: CatalogRequest) {
  return {
    resolve: (args: { gameId: string; language: string; provider: string; externalId: string }) =>
      request<CatalogResolution>('/card-catalog/resolve?' + parameters(args)),
    stock: (args: { cardId: string; printingId?: string; cursor?: string; size?: number }) =>
      request<CatalogStockPage>('/card-catalog/stock?' + parameters(args)),
    games: () => request<{ status: CatalogStatus; items: CatalogGame[] }>('/card-catalog/games'),
    search: (args: {
      gameId: string;
      language: string;
      query?: string;
      speciesId?: number;
      setId?: string;
      category?: string;
      size?: number;
      cursor?: string;
    }) => request<CatalogPage>('/card-catalog/search?' + parameters(args)),
    browse: (
      kind: 'series' | 'sets',
      args: {
        gameId: string;
        language: string;
        seriesId?: string;
        category?: string;
        size?: number;
        cursor?: string;
      },
    ) => request<CatalogPage>(`/card-catalog/${kind}?` + parameters(args)),
    detail: (args: {
      gameId: string;
      language: string;
      kind: 'card' | 'printing' | 'set';
      id: string;
      size?: number;
      cursor?: string;
    }) => request<CatalogDetail>('/card-catalog/detail?' + parameters(args)),
  };
}
export function catalogMessage(status: CatalogStatus) {
  return {
    ok: '',
    empty: 'Aucun résultat. La saisie manuelle reste disponible.',
    unsupported:
      'Catalogue non publié pour ce jeu ou cette langue. Choisissez une autre langue ou la saisie manuelle.',
    unavailable: 'Catalogue momentanément indisponible. Réessayez ou utilisez la saisie manuelle.',
    not_initialized:
      'Le catalogue de ce jeu n’est pas encore initialisé. Les collections ne sont pas encore disponibles.',
  }[status];
}
/** Use only the imported index template and listed widths, never a card/set ID as an image ID. */
export function catalogImage(
  record: Pick<CatalogRecord, 'imageId' | 'imageTemplate' | 'imageSizes'>,
  width: 240 | 480 | 960 = 240,
): string | undefined {
  const { imageId, imageTemplate, imageSizes } = record;
  if (
    imageId &&
    imageTemplate === 'https://openrift.app/media/cards/{id}-400w.webp' &&
    /^[a-f0-9-]+$/.test(imageId)
  )
    return imageTemplate.replace('{id}', encodeURIComponent(imageId));
  if (
    !imageId ||
    !imageTemplate ||
    !imageSizes?.includes(width) ||
    !imageTemplate.includes('{id}') ||
    !imageTemplate.includes('{width}')
  )
    return;
  try {
    const image = new URL(
      imageTemplate
        .replaceAll('{id}', encodeURIComponent(imageId))
        .replaceAll('{width}', String(width)),
    );
    if (
      image.protocol !== 'https:' ||
      image.username ||
      image.password ||
      !image.pathname.endsWith('.avif') ||
      /[{}]/.test(image.href)
    )
      return;
    return image.href;
  } catch {
    return;
  }
}
/** Compact labels share normalization across web, mobile and purchase pickers. */
export function catalogVariantBadges(record: CatalogRecord) {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/[_-]+/g, ' ');
  return Array.from(new Set([record.variant, record.finish, record.edition]
    .filter((value): value is string => Boolean(value)).map(value => {
      const key = normalize(value);
      if (['reverse', 'reverse holo', 'reverse holographic'].includes(key)) return 'Reverse';
      if (['holo', 'holographic'].includes(key)) return 'Holo';
      if (['normal', 'non holo', 'non holographic'].includes(key)) return 'Standard';
      return value.replace(/[_-]+/g, ' ');
    }))).map(label => ({ label, symbol: label === 'Holo' ? '✦' : label === 'Reverse' ? '↗' : '' }));
}
export function catalogImageNotice(record: CatalogRecord) {
  if (record.imageStatus === 'missing') return 'Sans visuel';
  if (record.borrowedFromPrintingId) {
    if (record.imageLanguage && record.imageLanguage !== record.language)
      return `Visuel ${catalogLanguageName(record.imageLanguage).toLocaleLowerCase('fr')}`;
    return 'Visuel indicatif';
  }
  return '';
}
export function catalogImageLabel(record: CatalogRecord) {
  return [
    ...catalogVariantBadges(record).map(badge => [badge.symbol, badge.label].filter(Boolean).join(' ')),
    catalogImageNotice(record),
    record.attribution,
  ].filter(Boolean).join(' · ');
}
export function catalogLanguageName(language: string) {
  if (language === 'zh') return 'Chinois (écriture non précisée)';
  if (Object.prototype.hasOwnProperty.call(recognitionLanguageLabels, language))
    return recognitionLanguageLabels[language as RecognitionLanguage];
  try {
    return new Intl.DisplayNames(['fr'], { type: 'language' }).of(language) ?? language;
  } catch {
    return language;
  }
}

export const manualCatalogLanguages = [
  'fr',
  'en',
  'ja',
  'zh',
  'zh-Hans',
  'zh-Hant',
  'ko',
  'th',
  'id',
  'de',
  'it',
  'es',
  'pt',
  'es-419',
  'nl',
  'ru',
  'pl',
] as const;

export const catalogCategories = [
  { value: '', label: 'Toutes les catégories' },
  { value: 'expansion', label: 'Extensions' },
  { value: 'promo', label: 'Promotions' },
  { value: 'deck', label: 'Decks' },
  { value: 'special_expansion', label: 'Extensions spéciales' },
  { value: 'box', label: 'Coffrets' },
  { value: 'prize', label: 'Récompenses' },
  { value: 'tie_in', label: 'Collaborations' },
  { value: 'energy', label: 'Énergies' },
  { value: 'main', label: 'Extensions principales' },
  { value: 'supplemental', label: 'Produits complémentaires' },
] as const;

export function catalogReleaseLabel(
  record: Pick<CatalogRecord, 'releaseDate' | 'releaseDateInferred'>,
) {
  return record.releaseDate
    ? record.releaseDate + (record.releaseDateInferred ? ' (estimation)' : '')
    : undefined;
}

export function catalogSpeciesMessage(page: Pick<CatalogPage, 'speciesMatch' | 'suggestions'>) {
  if (page.suggestions?.length) return 'Plusieurs Pokémon correspondent. Choisissez une espèce.';
  const match = page.speciesMatch;
  return match
    ? `Résultats pour ${match.name}${match.matchType === 'fuzzy' ? ' (orthographe corrigée)' : ''}`
    : '';
}

/** Selection keeps the printed language even when the search covered every language. */
export function catalogSelection(
  card: CatalogRecord,
  version?: string,
): { language: string; reference?: CatalogueReference } {
  return {
    language: card.language,
    reference:
      card.setId && version
        ? {
            provider: 'catalog',
            cardId: card.id,
            setId: card.setId,
            printedLanguage: card.language,
            catalogueVersion: version,
          }
        : undefined,
  };
}
