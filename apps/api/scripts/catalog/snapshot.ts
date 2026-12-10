import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
export const sha256 = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
export type Manifest = {
  revision: string;
  source: string;
  attribution: string;
  files: Record<string, string>;
  complete: boolean;
  catalogs: string[];
};
export function safePath(path: string) {
  if (
    !/^[a-zA-Z0-9_./-]+$/.test(path) ||
    path.startsWith('/') ||
    path.split('/').some((x) => !x || x === '.' || x === '..')
  )
    throw new Error('UNSAFE_SNAPSHOT_PATH');
  return path;
}
export async function readSnapshot(directory: string) {
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')) as Manifest;
  if (
    !manifest.complete ||
    !manifest.revision ||
    !manifest.attribution ||
    !Object.keys(manifest.files).length
  )
    throw new Error('INCOMPLETE_SNAPSHOT');
  return {
    manifest,
    async load(path: string): Promise<any> {
      safePath(path);
      const expected = manifest.files[path];
      if (!/^[a-f0-9]{64}$/.test(expected ?? '')) throw new Error('UNPINNED_FILE:' + path);
      const bytes = await readFile(join(directory, path));
      if (sha256(bytes) !== expected) throw new Error('CHECKSUM_MISMATCH:' + path);
      return JSON.parse(bytes.toString('utf8'));
    },
  };
}
/** Downloads metadata only from an immutable commit. Resume verifies every cached file. */
export async function fetchPokemonSnapshot(
  directory: string,
  revision: string,
  catalogs?: string[],
  progress?: (event: {files:number;complete:boolean;phase:string;records:number;total?:number})=>void,
) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('PIN_FULL_COMMIT_REQUIRED');
  const base = `https://raw.githubusercontent.com/cardcorpus/pokemon-card-dataset/${revision}/`;
  await mkdir(directory, { recursive: true });
  let manifest: Manifest = {
    revision,
    source: base,
    attribution: 'CardCorpus · CC BY 4.0 · https://www.cardcorpus.com',
    files: {},
    complete: false,
    catalogs: catalogs ?? [],
  };
  try {
    const prior = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
    if (
      prior.revision !== revision ||
      JSON.stringify(prior.catalogs) !== JSON.stringify(catalogs ?? [])
    )
      throw new Error('SNAPSHOT_SCOPE_CHANGED');
    manifest = prior;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  let stage:{phase:string;records:number;total?:number}={phase:'metadata-discovery',records:0};
  manifest.complete = false;
  const save = async () => {
    await writeFile(join(directory, 'manifest.json.tmp'), JSON.stringify(manifest, null, 2));
    await rename(join(directory, 'manifest.json.tmp'), join(directory, 'manifest.json'));
    progress?.({...stage,files:Object.keys(manifest.files).length,complete:manifest.complete});
  };
  async function file(path: string) {
    safePath(path);
    const dest = resolve(directory, path);
    if (manifest.files[path]) {
      const data = await readFile(dest);
      if (sha256(data) !== manifest.files[path]) throw new Error('CHECKSUM_MISMATCH:' + path);
      return path.endsWith('.json') ? JSON.parse(data.toString('utf8')) : undefined;
    }
    const response = await fetch(
      base + (path === 'LICENSE' || path === 'NOTICE' ? path : 'v1/' + path),
      { signal: AbortSignal.timeout(60000) },
    );
    if (!response.ok) throw new Error(`DOWNLOAD_FAILED ${path} ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 100_000_000) throw new Error('METADATA_TOO_LARGE');
    const value = path.endsWith('.json') ? JSON.parse(bytes.toString('utf8')) : undefined;
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest + '.tmp', bytes);
    await rename(dest + '.tmp', dest);
    manifest.files[path] = sha256(bytes);
    return value;
  }
  const index = await file('index.json');
  await file('LICENSE');
  await file('NOTICE');
  await file('pokemon.json');
  await save();
  const selected = index.catalogs.filter((c: any) => !catalogs || catalogs.includes(c.id));
  if (!selected.length || catalogs?.some((x) => !selected.some((c: any) => c.id === x)))
    throw new Error('UNKNOWN_CATALOG');
  const sets: string[] = [];
  for (const c of selected) {
    const list = await file(`sets/${c.id}.json`);
    sets.push(...list.sets.map((s: any) => s.id));
    await save();
  }
  const paintings = new Set<string>();
  const marketplaceIndex = await file('marketplaces.json');
  const marketSets = new Set<string>(
    (marketplaceIndex.sets ?? []).map((s: any) => (typeof s === 'string' ? s : (s.id ?? s.set))),
  );
  stage={phase:'metadata-sets',records:0,total:sets.length};
  progress?.({...stage,files:Object.keys(manifest.files).length,complete:false});
  // Bounded network parallelism; manifest persisted only after each completed chunk.
  for (let offset = 0; offset < sets.length; offset += 6) {
    await Promise.all(
      sets.slice(offset, offset + 6).map(async (id) => {
        const set = await file(`sets/${safePath(id)}.json`);
        for (const card of set.cards ?? []) if (card.painting?.id) paintings.add(card.painting.id);
        if (marketSets.has(id)) await file(`marketplaces/${id}.json`);
      }),
    );
    stage.records=Math.min(offset+6,sets.length);
    await save();
  }
  stage={phase:'metadata-paintings',records:0,total:paintings.size};
  for (const ids = [...paintings].sort(); ids.length; ) {
    await Promise.all(ids.splice(0, 6).map((id) => file(`paintings/${safePath(id)}.json`)));
    stage.records=paintings.size-ids.length;
    await save();
  }
  manifest.complete = true;
  await save();
  return manifest;
}
