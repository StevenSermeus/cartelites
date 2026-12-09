import type { InstalledPack, PackDelivery, PackProgress } from './packs/core';
/** Signed download URLs are fetched again at installation time, never persisted or reused from a previous check. */
export function createScannerUpdates(dependencies: {
  latest(): Promise<PackDelivery>;
  active(): Promise<InstalledPack | null>;
  install(
    delivery: PackDelivery,
    onProgress?: (progress: PackProgress) => void,
  ): Promise<InstalledPack>;
}) {
  return {
    async check() {
      const [delivery, active] = await Promise.all([
        dependencies.latest(),
        dependencies.active().catch(() => null),
      ]);
      return {
        releaseId: delivery.releaseId,
        updateAvailable: active?.manifest.id !== delivery.releaseId,
      };
    },
    async install(onProgress?: (progress: PackProgress) => void) {
      const delivery = await dependencies.latest();
      return dependencies.install(delivery, onProgress);
    },
  };
}
export function scannerUpdateError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  if (
    code === 'SCANNER_PACK_NOT_PUBLISHED' ||
    code === 'SCANNER_PACK_NOT_CONFIGURED' ||
    code === 'SCANNER_PACK_UNAVAILABLE'
  )
    return 'Aucun pack scanner n’est disponible sur votre instance pour le moment.';
  return error instanceof Error
    ? error.message
    : 'La mise à jour est indisponible. Réessayez lorsque la connexion sera rétablie.';
}
