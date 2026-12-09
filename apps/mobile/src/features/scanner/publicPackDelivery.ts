import { parsePackManifest, type PackDelivery } from './packs/core';
/** The small public pointer is mutable; its manifest and assets live under an immutable version directory. */
export async function publicPackDelivery(
  updateUri: string,
  transport: typeof fetch = fetch,
): Promise<PackDelivery> {
  const pointerUrl = new URL(updateUri);
  if (
    pointerUrl.protocol !== 'https:' ||
    pointerUrl.username ||
    pointerUrl.password ||
    pointerUrl.search ||
    pointerUrl.hash
  )
    throw new Error('L’adresse de mise à jour du scanner doit être une adresse HTTPS publique.');
  const read = async (uri: string) => {
    let response: Response;
    try {
      response = await transport(uri, {
        redirect: 'error',
        headers: { 'Cache-Control': 'no-cache' },
      });
    } catch {
      throw new Error(
        'Connexion au serveur de mises à jour impossible. Vérifiez votre accès Internet.',
      );
    }
    if (!response.ok)
      throw Object.assign(
        new Error(
          response.status === 404
            ? 'Aucun pack scanner publié pour le moment.'
            : 'Impossible de vérifier les mises à jour du scanner.',
        ),
        {
          code: response.status === 404 ? 'SCANNER_PACK_NOT_PUBLISHED' : 'SCANNER_PACK_UNAVAILABLE',
        },
      );
    return response.json();
  };
  const pointer = (await read(pointerUrl.href)) as {
    schemaVersion?: unknown;
    releaseId?: unknown;
    manifestSha256?: unknown;
    manifestUri?: unknown;
  };
  if (
    !pointer ||
    pointer.schemaVersion !== 1 ||
    typeof pointer.releaseId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(pointer.releaseId) ||
    typeof pointer.manifestSha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(pointer.manifestSha256) ||
    typeof pointer.manifestUri !== 'string'
  )
    throw new Error('La description de la mise à jour scanner est invalide.');
  const manifestUrl = new URL(pointer.manifestUri);
  if (
    manifestUrl.origin !== pointerUrl.origin ||
    manifestUrl.username ||
    manifestUrl.password ||
    manifestUrl.search ||
    manifestUrl.hash
  )
    throw new Error('Le manifeste scanner ne provient pas du serveur de mise à jour configuré.');
  const manifest = parsePackManifest(await read(manifestUrl.href));
  if (manifest.id !== pointer.releaseId)
    throw new Error('La version du manifeste scanner ne correspond pas à la mise à jour.');
  return {
    releaseId: pointer.releaseId,
    manifestUri: manifestUrl.href,
    manifestSha256: pointer.manifestSha256,
    assets: Object.fromEntries(
      manifest.assets.map((asset) => [asset.path, new URL(asset.path, manifestUrl).href]),
    ),
    expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
  };
}
