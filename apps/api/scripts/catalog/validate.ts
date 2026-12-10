import {catalogSearchTerms} from '../../../../convex/shared/catalog';
import type { CatalogRecord } from './pokemon';
/** Validate the entire normalized graph before the first database write. */
export function validateCatalogGraph(records: Map<string, CatalogRecord>) {
  for (const row of records.values()) {
    if(row.kind==='card')catalogSearchTerms(row as any);
    const ref = (key: string, kind: string, sameLanguage = true) => {
      const id = row[key];
      if (id === undefined) return;
      const value = typeof id === 'string' ? records.get(id) : undefined;
      if (
        !value ||
        value.kind !== kind ||
        value.gameId !== row.gameId ||
        (sameLanguage && row.language && value.language && row.language !== value.language)
      )
        throw new Error(`INVALID_PLAN_REFERENCE:${row.id}:${key}`);
      return value;
    };
    if (!row.id || row.id.length > 700 || !row.gameId) throw new Error('INVALID_PLAN_ID');
    for (const [key, value] of Object.entries(row))
      if (typeof value === 'string' && (value.length > 1500 || value.includes('\0')))
        throw new Error('INVALID_PLAN_TEXT:' + key);
    ref('gameId', 'game', false);
    if (row.speciesIds !== undefined) {
      if (row.kind !== 'card' || !Array.isArray(row.speciesIds) || row.speciesIds.length > 16 ||
        new Set(row.speciesIds).size !== row.speciesIds.length)
        throw new Error('INVALID_PLAN_SPECIES');
      for (const dex of row.speciesIds) {
        const target = records.get('pokemon:species:' + dex);
        if (!Number.isSafeInteger(dex) || !target || target.kind !== 'species' ||
          target.dexNumber !== dex || target.gameId !== row.gameId)
          throw new Error('INVALID_PLAN_SPECIES_REFERENCE');
      }
    }
    ref('seriesId', 'series');
    const set = ref('setId', 'set'),
      card = ref('cardId', 'card');
    ref('assetId', 'asset');
    const printing = ref('defaultPrintingId', 'printing');
    ref('borrowedFromPrintingId', 'printing', false);
    if ((card && set && card.setId !== set.id) || (printing && printing.cardId !== row.id))
      throw new Error('INVALID_PLAN_PARENT');
    if (row.kind === 'externalRef') {
      if (row.verified !== true || typeof row.targetKind !== 'string')
        throw new Error('UNVERIFIED_PLAN_MAPPING');
      ref('targetId', row.targetKind);
    }
    if (row.kind === 'relation') {
      if (row.verified !== true) throw new Error('UNVERIFIED_PLAN_RELATION');
      ref('fromId', 'card', false);
      ref('toId', 'card', false);
    }
    if (row.kind === 'asset' && row.imageStatus === 'borrowed' && !row.borrowedFromPrintingId)
      throw new Error('UNRESOLVED_IMAGE_OWNER');
  }
}
