import { type CatalogueCard, CatalogueReferenceSchema } from '@tcg-marge/domain';
import {
  type CatalogStatus,
  catalogImage,
  type createLocalCatalog,
} from '../../../../../packages/domain/src/localCatalog';
import { finishLabel } from './resultChoices';
import type { ScanSelection } from './scanSelection';

type CatalogLookup = Pick<ReturnType<typeof createLocalCatalog>, 'resolve' | 'detail'>;
const unavailable =
  'Catalogue momentanément indisponible. Réessayez la confirmation ou revenez au dossier pour une saisie manuelle.';
function failure(status: CatalogStatus | 'ambiguous'): Error {
  return new Error(
    status === 'ambiguous'
      ? 'Plusieurs références correspondent à ce scan. Revenez au dossier pour sélectionner la carte manuellement.'
      : status === 'empty'
        ? 'Cette carte ou cette variante est absente du catalogue publié. Revenez au dossier pour une saisie manuelle.'
        : status === 'unsupported' || status === 'not_initialized'
          ? 'Le catalogue de cette langue n’est pas encore disponible. Revenez au dossier pour une saisie manuelle.'
          : unavailable,
  );
}
const mismatch = () =>
  new Error(
    'La référence du catalogue ne correspond pas à la carte reconnue. Réessayez ou sélectionnez la carte manuellement.',
  );

/** Resolve only the exact, language-confirmed scanner identity through our own API. */
export async function resolveScanSelection(
  selection: ScanSelection,
  catalog: CatalogLookup,
): Promise<ScanSelection> {
  const source = CatalogueReferenceSchema.parse(selection.recognition.card.reference);
  if (source.provider !== 'cardcorpus' || source.printedLanguage !== selection.recognition.language)
    throw mismatch();
  const externalId = JSON.stringify([
    source.setId,
    source.cardId,
    ...(source.variantId ? [source.variantId] : []),
  ]);
  let resolved: Awaited<ReturnType<CatalogLookup['resolve']>>;
  try {
    resolved = await catalog.resolve({
      gameId: 'pokemon',
      language: source.printedLanguage,
      provider: 'cardcorpus',
      externalId,
    });
  } catch {
    throw new Error(unavailable);
  }
  if (resolved.status !== 'ok') throw failure(resolved.status);
  const target = resolved.item,
    mapping = resolved.reference;
  const expectedKind = source.variantId ? 'printing' : 'card';
  if (
    !target ||
    !resolved.version ||
    target.kind !== expectedKind ||
    target.language !== source.printedLanguage ||
    target.gameId !== 'pokemon' ||
    !mapping ||
    mapping.provider !== 'cardcorpus' ||
    mapping.externalId !== externalId ||
    mapping.language !== source.printedLanguage ||
    mapping.targetId !== target.id ||
    mapping.targetKind !== expectedKind ||
    (source.variantId && target.variant !== source.variantId)
  )
    throw mismatch();
  let card = target;
  if (target.kind === 'printing') {
    if (!target.cardId || !target.setId) throw mismatch();
    let detail: Awaited<ReturnType<CatalogLookup['detail']>>;
    try {
      detail = await catalog.detail({
        gameId: 'pokemon',
        language: source.printedLanguage,
        kind: 'card',
        id: target.cardId,
        size: 1,
      });
    } catch {
      throw new Error(unavailable);
    }
    if (detail.status !== 'ok') throw failure(detail.status);
    if (detail.version !== resolved.version)
      throw new Error('Le catalogue a été mis à jour. Réessayez la confirmation.');
    if (
      !detail.item ||
      detail.item.id !== target.cardId ||
      detail.item.kind !== 'card' ||
      detail.item.setId !== target.setId ||
      detail.item.language !== source.printedLanguage ||
      detail.item.gameId !== 'pokemon'
    )
      throw mismatch();
    card = detail.item;
  }
  if (!card.setId) throw mismatch();
  const label = target.finish ? finishLabel(target.finish) : undefined;
  const name = target.name || card.name;
  const canonical: CatalogueCard = {
    name:
      label && !name.toLowerCase().endsWith(` — ${label}`.toLowerCase())
        ? `${name} — ${label}`
        : name,
    setName: card.setName ?? '',
    printedNumber: card.number ?? '',
    // Never borrow the parent visual implicitly when the exact printing has no image.
    image: catalogImage(target),
    reference: CatalogueReferenceSchema.parse({
      provider: 'catalog',
      cardId: card.id,
      setId: card.setId,
      printedLanguage: card.language,
      catalogueVersion: resolved.version,
      ...(target.kind === 'printing' ? { printingId: target.id } : {}),
    }),
  };
  return { recognition: { ...selection.recognition, card: canonical } };
}
