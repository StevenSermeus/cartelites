import { catalogueKey } from '@tcg-marge/domain';
import type { ScanCandidate } from '../../../modules/cardcorpus-runtime/recognitionEngine';

export function finishLabel(finish?: string): string {
  if (!finish) return 'Finition non renseignée';
  const key = finish.toLowerCase().replace(/[_-]+/g, ' ').trim();
  return (
    (
      {
        normal: 'Non-holo',
        regular: 'Non-holo',
        'non holo': 'Non-holo',
        holo: 'Holo',
        holographic: 'Holo',
        'reverse holo': 'Reverse holo',
        reverse: 'Reverse holo',
        'reverse holographic': 'Reverse holo',
      } as Record<string, string>
    )[key] ?? finish
  );
}

/** Group only the same printed card: language and expansion remain separate choices. */
export function resultChoices(candidates: ScanCandidate[]) {
  const groups = new Map<string, ScanCandidate[]>();
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const ref = candidate.card.reference;
    const identity = catalogueKey(ref);
    if (seen.has(identity)) continue;
    seen.add(identity);
    const key = JSON.stringify([ref.provider, ref.setId, ref.cardId, ref.printedLanguage]);
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }
  return [...groups.values()];
}

// Initial UI heuristic, not a calibrated probability. Keep the engine's ranking intact.
export const probableMatchThreshold = { minimumSimilarity: 0.8, maximumScoreGap: 0.06 } as const;
export function probableGroupIndices(groups: ScanCandidate[][]): number[] {
  const valid = groups
    .flat()
    .filter(
      (candidate) => Number.isFinite(candidate.similarity) && Number.isFinite(candidate.score),
    );
  if (!valid.length) return [];
  const bestScore = Math.max(...valid.map((candidate) => candidate.score));
  return groups.flatMap((group, index) =>
    group.some(
      (candidate) =>
        Number.isFinite(candidate.similarity) &&
        Number.isFinite(candidate.score) &&
        candidate.similarity >= probableMatchThreshold.minimumSimilarity &&
        bestScore - candidate.score <= probableMatchThreshold.maximumScoreGap + 1e-9,
    )
      ? [index]
      : [],
  );
}

/** Keep an explicitly selected lower-score card visible when the gallery is collapsed. */
export function collapsedGroupIndices(
  probable: number[],
  chosenGroupIndex: number | null,
): number[] {
  return [...new Set([...probable, ...(chosenGroupIndex === null ? [] : [chosenGroupIndex])])];
}
