/** Pack storage is immutable; only a small, renamed activation record makes a pack visible. */
export const SCANNER_ENGINE_VERSION = '1';
export const SCANNER_INDEX_VERSION = '2';
/** `platform` restricts an asset to one OS (e.g. Core ML models); absent means every device. */
export type PackAsset = { path: string; bytes: number; sha256: string; role: 'model' | 'index' | 'catalogue' | 'reference' | 'config' | 'license'; platform?: 'ios' | 'android' };
export type ScannerPackManifest = {
  schemaVersion: 1;
  id: string;
  engineVersion: string;
  indexVersion: string;
  catalogueVersion: string;
  languages: string[];
  referencesComplete: boolean;
  assets: PackAsset[];
};
export type InstalledPack = { rootUri: string; manifest: ScannerPackManifest };
export type PackDelivery = { releaseId: string; manifestUri: string; manifestSha256: string; assets: Record<string, string>; expiresAt: string };
export type PackProgress = { completed: number; total: number; path: string; phase: 'downloading' | 'verifying' | 'installing' };
export interface PackStorage {
  rootUri: string;
  /** Device OS; assets marked for another platform are neither downloaded nor verified. */
  platform?: string;
  mkdir(path: string): Promise<void>;
  list(path: string): Promise<string[]>;
  read(path: string): Promise<string>;
  write(path: string, value: string): Promise<void>;
  move(from: string, to: string, directory: boolean): Promise<void>;
  remove(path: string): Promise<void>;
  stat(path: string): Promise<{ bytes: number } | null>;
  sha256(path: string): Promise<string>;
  copyFrom(uri: string, path: string, onProgress?: (downloadedBytes: number) => void, expectedAsset?: PackAsset): Promise<void>;
  freeBytes(): Promise<number>;
  uniqueId(): string;
}
const roles = new Set(['model', 'index', 'catalogue', 'reference', 'config', 'license']);
const token = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;
export function safePackPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 500 && value.split('/').every(part => token.test(part) && part !== '.' && part !== '..');
}
export function parsePackManifest(value: unknown): ScannerPackManifest {
  const m = value as ScannerPackManifest;
  if (!m || m.schemaVersion !== 1 || typeof m.id !== 'string' || !token.test(m.id) ||
    m.engineVersion !== SCANNER_ENGINE_VERSION || m.indexVersion !== SCANNER_INDEX_VERSION ||
    typeof m.catalogueVersion !== 'string' || !m.catalogueVersion ||
    !Array.isArray(m.languages) || !m.languages.length || m.languages.some(x => typeof x !== 'string' || !token.test(x)) ||
    typeof m.referencesComplete !== 'boolean' || !Array.isArray(m.assets) || !m.assets.length || m.assets.length > 500000) {
    throw new Error('Pack scanner invalide ou incompatible avec cette version du moteur.');
  }
  const paths = new Set<string>();
  let bytes = 0;
  for (const asset of m.assets) {
    if (!asset || !safePackPath(asset.path) || asset.path === 'manifest.json' || paths.has(asset.path) ||
      !Number.isSafeInteger(asset.bytes) || asset.bytes < 0 || !/^[0-9a-f]{64}$/.test(asset.sha256) || !roles.has(asset.role) ||
      (asset.platform !== undefined && asset.platform !== 'ios' && asset.platform !== 'android')) {
      throw new Error('Fichier invalide dans le manifeste du pack scanner.');
    }
    paths.add(asset.path);
    bytes += asset.bytes;
  }
  for (const path of paths) {
    if (paths.has(`${path}.partial`) || paths.has(`${path}.chunk`)) throw new Error('Un fichier du pack utilise un chemin réservé au téléchargement.');
  }
  if (!Number.isSafeInteger(bytes) || !paths.has('runtime.json') || !m.assets.some(x => x.role === 'model') ||
    !m.assets.some(x => x.role === 'index') || !m.assets.some(x => x.role === 'catalogue')) {
    throw new Error('Le pack scanner ne contient pas tous les éléments nécessaires.');
  }
  return m;
}
/** An explicitly configured HTTPS endpoint supplies authenticity; SHA256 verifies asset integrity. */
export function packSourceUri(manifestUri: string, path?: string): string {
  const url = new URL(manifestUri);
  if (!['https:', 'file:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Choisissez un manifeste HTTPS ou un fichier local, sans paramètres ni identifiants.');
  }
  if (path && !safePackPath(path)) throw new Error('Chemin de pack invalide.');
  return path ? new URL(path, url).href : url.href;
}
function deliverySource(delivery: PackDelivery, path?: string): string {
  const uri = path ? delivery.assets[path] : delivery.manifestUri;
  if (typeof uri !== 'string') throw new Error('Lien de téléchargement manquant dans la livraison du pack.');
  const url = new URL(uri);
  const manifest = new URL(delivery.manifestUri);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.origin !== manifest.origin ||
    (path && url.pathname !== new URL(path, manifest).pathname)) {
    throw new Error('Lien de téléchargement du pack invalide.');
  }
  return url.href;
}
type Activation = { generation: number; active: string; previous: string | null };
export function createScannerPacks(storage: PackStorage) {
  let queue: Promise<unknown> = Promise.resolve();
  const leases = new Map<string, number>();
  const verified = new Set<string>();
  function serialized<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  }
  const uri = (path: string) => `${storage.rootUri.replace(/\/$/, '')}/${path}`;
  async function activation(): Promise<Activation | null> {
    await storage.mkdir('activations');
    const names = (await storage.list('activations')).filter(x => /^\d{12}\.json$/.test(x)).sort().reverse();
    for (const name of names) {
      try {
        const a = JSON.parse(await storage.read(`activations/${name}`)) as Activation;
        if (Number.isSafeInteger(a.generation) && a.generation > 0 && a.generation < 1e12 &&
          name === `${a.generation.toString().padStart(12, '0')}.json` &&
          typeof a.active === 'string' && token.test(a.active) &&
          (a.previous === null || (typeof a.previous === 'string' && token.test(a.previous)))) return a;
      } catch { /* An incomplete record can never hide the previous activation. */ }
    }
    return null;
  }
  async function load(id: string): Promise<InstalledPack> {
    return { rootUri: uri(`packs/${id}`), manifest: parsePackManifest(JSON.parse(await storage.read(`packs/${id}/manifest.json`))) };
  }
  const forDevice = (manifest: ScannerPackManifest) =>
    manifest.assets.filter(asset => !asset.platform || !storage.platform || asset.platform === storage.platform);
  const stampPath = (id: string) => `packs/${id}/verified.stamp`;
  const stampOf = (manifest: ScannerPackManifest) =>
    `${manifest.id}:${manifest.assets.length}:${manifest.assets.reduce((n, a) => n + a.bytes, 0)}`;
  async function verify(id: string, manifest: ScannerPackManifest) {
    for (const asset of forDevice(manifest)) {
      const path = `packs/${id}/${asset.path}`;
      if ((await storage.stat(path))?.bytes !== asset.bytes || await storage.sha256(path) !== asset.sha256) {
        throw new Error(`Le fichier ${asset.path} du pack est absent ou corrompu.`);
      }
    }
    await storage.write(stampPath(id), stampOf(manifest));
  }
  /** Rehashing 1 GB on every launch delays the first scan by seconds. A pack whose
   * hashes were verified on this device only needs its immutable sizes rechecked. */
  async function verifyAtLaunch(id: string, manifest: ScannerPackManifest) {
    const stamp = await storage.read(stampPath(id)).catch(() => null);
    if (stamp !== stampOf(manifest)) return verify(id, manifest);
    for (const asset of forDevice(manifest)) {
      if ((await storage.stat(`packs/${id}/${asset.path}`))?.bytes !== asset.bytes) {
        throw new Error(`Le fichier ${asset.path} du pack est absent ou corrompu.`);
      }
    }
  }
  async function commit(active: string, previous: string | null, generation: number) {
    // A malformed/incomplete committed filename may occupy the next sequence.
    // Never overwrite it or reuse its number when recovering the last valid record.
    const existing = (await storage.list('activations')).filter(x => /^\d{12}\.json$/.test(x));
    generation = Math.max(generation, ...existing.map(x => Number(x.slice(0, 12)) + 1));
    if (generation >= 1e12) throw new Error('Journal de versions du scanner invalide.');
    const name = generation.toString().padStart(12, '0');
    const temporary = `activations/${name}.${storage.uniqueId()}.tmp`;
    await storage.write(temporary, JSON.stringify({ generation, active, previous }));
    await storage.move(temporary, `activations/${name}.json`, false);
  }
  type Pending = { hash: string; packId: string };
  async function pendingInstalls(): Promise<Pending[]> {
    await storage.mkdir('pending');
    const result: Pending[] = [];
    for (const hash of await storage.list('pending')) {
      if (!/^[0-9a-f]{64}$/.test(hash)) continue;
      try {
        const state = JSON.parse(await storage.read(`pending/${hash}/state.json`)) as { packId?: unknown };
        if (typeof state.packId === 'string' && token.test(state.packId)) result.push({ hash, packId: state.packId });
      } catch { /* A crash before state publication cannot have moved its staged files. */ }
    }
    return result;
  }
  async function cleanup() {
    const a = await activation();
    const pending = await pendingInstalls();
    const keep = new Set([a?.active, a?.previous, ...leases.keys(), ...pending.map(p => p.packId)]);
    // Keep SHA-named staging even if killed while writing its tiny state marker.
    const staged = new Set((await storage.list('pending')).filter(name => /^[0-9a-f]{64}$/.test(name)));
    for (const folder of ['staging', 'packs']) {
      await storage.mkdir(folder);
      for (const name of await storage.list(folder)) {
        if (token.test(name) && !(folder === 'staging' ? staged.has(name) : keep.has(name))) {
          try {
            await storage.remove(`${folder}/${name}`);
            verified.delete(name);
          } catch { /* Retry cleanup later; an old unused directory cannot invalidate a committed pack. */ }
        }
      }
    }
  }
  async function preparePending(hash: string): Promise<Pending> {
    await storage.mkdir('pending');
    // Only the freshly verified manifest may own resumable bytes. A new release
    // deliberately discards the previous unfinished download, never an active pack.
    for (const name of await storage.list('pending')) {
      if (token.test(name) && name !== hash) await storage.remove(`pending/${name}`);
    }
    const existing = (await pendingInstalls()).find(p => p.hash === hash);
    if (existing) { await cleanup(); return existing; }
    const state = { hash, packId: storage.uniqueId() };
    await storage.mkdir(`pending/${hash}`);
    const temp = `pending/${hash}/${storage.uniqueId()}.tmp`;
    await storage.write(temp, JSON.stringify({ packId: state.packId }));
    await storage.remove(`pending/${hash}/state.json`);
    await storage.move(temp, `pending/${hash}/state.json`, false);
    await cleanup();
    return state;
  }
  async function pendingRoot(p: Pending) {
    return await storage.stat(`packs/${p.packId}/manifest.json`) ? `packs/${p.packId}` : `staging/${p.hash}`;
  }
  async function pendingStatus() {
    const pending = (await pendingInstalls())[0];
    if (!pending) return null;
    try {
      const root = await pendingRoot(pending);
      const manifest = parsePackManifest(JSON.parse(await storage.read(`${root}/manifest.json`)));
      let completed = 0;
      const total = manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0);
      for (const asset of manifest.assets) {
        const final = await storage.stat(`${root}/${asset.path}`);
        const partial = final ?? await storage.stat(`${root}/${asset.path}.partial`);
        completed += Math.min(asset.bytes, partial?.bytes ?? 0);
      }
      return completed ? { releaseId: manifest.id, completed, total } : null;
    } catch { return null; }
  }
  async function discardAsset(path: string) {
    for (const suffix of ['', '.partial', '.chunk']) await storage.remove(`${path}${suffix}`);
  }
  async function checkedActive(): Promise<{ id: string; pack: InstalledPack } | null> {
    const a = await activation();
    if (!a) return null;
    const pack = await load(a.active);
    if (!verified.has(a.active)) {
      await verifyAtLaunch(a.active, pack.manifest);
      verified.add(a.active);
    }
    return { id: a.active, pack };
  }
  async function getStatus() {
    const a = await activation();
    return { active: a ? await load(a.active) : null, previous: a?.previous ? await load(a.previous) : null, pending: await pendingStatus() };
  }
  return {
    status: () => serialized(async () => { await cleanup(); return getStatus(); }),
    getActive(): Promise<InstalledPack | null> {
      return serialized(async () => { await cleanup(); return (await checkedActive())?.pack ?? null; });
    },
    /** Pins the immutable release throughout inference, even across installs/rollbacks. */
    async withActive<T>(operation: (pack: InstalledPack) => Promise<T>): Promise<T> {
      const active = await serialized(async () => {
        await cleanup();
        const value = await checkedActive();
        if (!value) throw new Error('Aucun pack scanner installé.');
        leases.set(value.id, (leases.get(value.id) ?? 0) + 1);
        return value;
      });
      try { return await operation(active.pack); }
      finally {
        await serialized(async () => {
          const count = (leases.get(active.id) ?? 1) - 1;
          if (count) leases.set(active.id, count); else leases.delete(active.id);
          await cleanup();
        });
      }
    },
    /** Downloads into staging, verifies every file, then publishes one activation. Interrupted installs stay invisible. */
    install(sourceInput: string | PackDelivery, onProgress?: (progress: PackProgress) => void): Promise<InstalledPack> {
      return serialized(async () => {
        const delivery = typeof sourceInput === 'string' ? null : sourceInput;
        if (delivery && (!/^[0-9a-f]{64}$/.test(delivery.manifestSha256) ||
          typeof delivery.releaseId !== 'string' || !token.test(delivery.releaseId) ||
          !delivery.assets || !Number.isFinite(Date.parse(delivery.expiresAt)) || Date.parse(delivery.expiresAt) <= Date.now())) {
          throw new Error('La livraison du pack a expiré ou est invalide. Relancez la recherche de mise à jour.');
        }
        const source = delivery ? deliverySource(delivery) : packSourceUri(sourceInput as string);
        await cleanup();
        const probe = `staging/probe-${storage.uniqueId()}`;
        await storage.mkdir(probe);
        let pending: Pending | null = null;
        try {
          // Refresh expiring URLs and establish immutable content identity before
          // selecting any old download. A release id alone is insufficient.
          await storage.copyFrom(source, `${probe}/manifest.json`);
          const info = await storage.stat(`${probe}/manifest.json`);
          if (!info || info.bytes > 128 * 1024 * 1024) throw new Error('Manifeste trop volumineux.');
          const manifestHash = await storage.sha256(`${probe}/manifest.json`);
          if (delivery && manifestHash !== delivery.manifestSha256) throw new Error('Le manifeste reçu ne correspond pas à la version publiée.');
          const manifestText = await storage.read(`${probe}/manifest.json`);
          const manifest = parsePackManifest(JSON.parse(manifestText));
          if (delivery) {
            if (manifest.id !== delivery.releaseId) throw new Error('Identifiant de version du pack incorrect.');
            for (const asset of manifest.assets) deliverySource(delivery, asset.path);
          }
          pending = await preparePending(manifestHash);
          let working = await pendingRoot(pending);
          await storage.mkdir(working);
          // This is a small fresh manifest, never a large downloaded asset.
          await storage.write(`${working}/manifest.json`, manifestText);
          const assets = forDevice(manifest);
          const total = assets.reduce((n, a) => n + a.bytes, 0);
          // Unchanged files of the active release are copied locally instead of downloaded again.
          const current = await activation();
          const reusable = new Map<string, PackAsset>();
          if (current) {
            try {
              for (const asset of (await load(current.active)).manifest.assets) reusable.set(asset.path, asset);
            } catch { /* An unreadable active manifest only disables reuse. */ }
          }
          const complete = new Set<string>();
          const durable = new Map<string, number>();
          let retained = 0;
          for (const asset of assets) {
            const path = `${working}/${asset.path}`;
            const present = await storage.stat(path);
            if (present) {
              onProgress?.({ completed: retained, total, path: asset.path, phase: 'verifying' });
              if (present.bytes === asset.bytes && await storage.sha256(path) === asset.sha256) {
                complete.add(asset.path);
                durable.set(asset.path, asset.bytes);
                retained += asset.bytes;
                continue;
              }
              await discardAsset(path);
            }
            const partial = await storage.stat(`${path}.partial`);
            if (partial && partial.bytes > asset.bytes) await discardAsset(path);
            const bytes = partial && partial.bytes <= asset.bytes ? partial.bytes : 0;
            durable.set(asset.path, bytes);
            retained += bytes;
          }
          // Existing final/partial files already occupy disk; only their missing
          // bytes plus one download chunk need extra space. The old pack stays put.
          if (await storage.freeBytes() < total - retained + 8 * 1024 * 1024) throw new Error('Espace libre insuffisant pour reprendre ce pack en conservant la version actuelle.');
          let downloaded = retained;
          for (const asset of assets) {
            const path = `${working}/${asset.path}`;
            if (complete.has(asset.path)) {
              onProgress?.({ completed: downloaded, total, path: asset.path, phase: 'verifying' });
              continue;
            }
            await storage.mkdir(path.slice(0, path.lastIndexOf('/')));
            const prior = durable.get(asset.path) ?? 0;
            let received = prior;
            const downloading = () => onProgress?.({ completed: downloaded + received - prior, total, path: asset.path, phase: 'downloading' });
            downloading();
            const same = reusable.get(asset.path);
            if (current && prior === 0 && same?.sha256 === asset.sha256 && same.bytes === asset.bytes)
              await storage.copyFrom(uri(`packs/${current.active}/${asset.path}`), path);
            else await storage.copyFrom(delivery ? deliverySource(delivery, asset.path) : packSourceUri(source, asset.path), path, bytes => {
              if (!Number.isFinite(bytes)) return;
              received = Math.max(received, Math.min(asset.bytes, Math.max(0, bytes)));
              downloading();
            }, asset);
            onProgress?.({ completed: downloaded + asset.bytes - prior, total, path: asset.path, phase: 'verifying' });
            if ((await storage.stat(path))?.bytes !== asset.bytes || await storage.sha256(path) !== asset.sha256) {
              await discardAsset(path);
              throw new Error(`Échec de vérification du fichier ${asset.path}. La version précédente et les autres fichiers téléchargés sont conservés.`);
            }
            downloaded += asset.bytes - prior;
            onProgress?.({ completed: downloaded, total, path: asset.path, phase: 'verifying' });
          }
          onProgress?.({ completed: total, total, path: '', phase: 'installing' });
          const id = pending.packId;
          await storage.mkdir('packs');
          if (working !== `packs/${id}`) {
            await storage.move(working, `packs/${id}`, true);
            working = `packs/${id}`;
          }
          const old = await activation();
          // A kill immediately after commit may leave the pending marker behind.
          await storage.write(stampPath(id), stampOf(manifest));
          if (old?.active !== id) await commit(id, old?.active ?? null, (old?.generation ?? 0) + 1);
          verified.add(id);
          await storage.remove(`pending/${pending.hash}`);
          await cleanup();
          return { rootUri: uri(`packs/${id}`), manifest };
        } finally {
          // Keep the content-addressed staging/partial files on interruption. Only
          // this attempt's small manifest probe is expendable.
          await storage.remove(probe);
        }
      });
    },
    rollback(): Promise<InstalledPack> {
      return serialized(async () => {
        const a = await activation();
        if (!a?.previous) throw new Error('Aucune version précédente du pack scanner.');
        const previous = await load(a.previous);
        await verify(a.previous, previous.manifest);
        await commit(a.previous, a.active, a.generation + 1);
        verified.add(a.previous);
        await cleanup();
        return previous;
      });
    },
    /** Explicit integrity check; avoids rehashing hundreds of MB on every render. */
    verifyActive(): Promise<void> {
      return serialized(async () => {
        const a = await activation();
        if (!a) throw new Error('Aucun pack scanner installé.');
        await verify(a.active, (await load(a.active)).manifest);
      });
    },
  };
}
