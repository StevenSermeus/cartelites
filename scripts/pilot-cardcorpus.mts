/** Read-only catalogue pilot. Never opens the business database or modifies stock. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createCardCorpusCatalogue } from '../packages/domain/src/cardcorpusCatalogue.ts';
import { createTcgdexCatalogue } from '../packages/domain/src/cardCatalogue.ts';
import { defaultRecognitionLanguages, recognitionCatalogs } from '../packages/domain/src/scannerLanguages.ts';
if (process.argv.includes('--offline') && process.argv.includes('--compare-tcgdex')) throw new Error('--offline is incompatible with --compare-tcgdex.');
const revision = '28ee9506f4c291c3f219600c0231a0724744f6b3';
const root = resolve(process.env.CARDCORPUS_PILOT_DIR ?? 'output/cardcorpus-pilot');
const directory = join(root, revision);
const digest = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
const files = ['index.json', ...defaultRecognitionLanguages.flatMap(language => {
  const catalog = recognitionCatalogs[language];
  return [`cards/${catalog}.json`, `sets/${catalog}.json`];
})];
type Manifest = { revision: string; source: string; license: string; files: Record<string, string> };
async function snapshot(): Promise<Manifest> {
  try { return JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (process.argv.includes('--offline')) throw new Error('Offline snapshot missing. Run once online to download it.');
  const staging = `${directory}.staging-${process.pid}`;
  await mkdir(staging, { recursive: true });
  const manifest: Manifest = { revision, source: `https://github.com/cardcorpus/pokemon-card-dataset/tree/${revision}`, license: 'CC BY 4.0 — CardCorpus https://www.cardcorpus.com', files: {} };
  try {
    for (const path of [...files, '../LICENSE', '../NOTICE']) {
      const remote = path.startsWith('../') ? path.slice(3) : `v1/${path}`;
      const local = path.startsWith('../') ? path.slice(3) : path;
      const response = await fetch(`https://raw.githubusercontent.com/cardcorpus/pokemon-card-dataset/${revision}/${remote}`, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`${remote}: HTTP ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      if (local.endsWith('.json')) JSON.parse(body.toString('utf8'));
      manifest.files[local] = digest(body);
      await mkdir(resolve(staging, local, '..'), { recursive: true });
      await writeFile(join(staging, local), body);
    }
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2));
    await rename(staging, directory);
    return manifest;
  } catch (error) { await rm(staging, { recursive: true, force: true }); throw error; }
}
const manifest = await snapshot();
if (manifest.revision !== revision || files.some(path => !manifest.files[path])) throw new Error('Manifest incompatible.');
for (const path of [...files, 'LICENSE', 'NOTICE']) {
  if (digest(await readFile(join(directory, path))) !== manifest.files[path]) throw new Error(`Integrity error: ${path}`);
}
const adapter = createCardCorpusCatalogue({ snapshotVersion: revision, loadJson: async path => {
  if (!files.includes(path)) throw new Error('File outside pilot snapshot.');
  const content = await readFile(join(directory, path));
  if (digest(content) !== manifest.files[path]) throw new Error('Integrity error.');
  return JSON.parse(content.toString('utf8'));
} });
const tcgdex = createTcgdexCatalogue();
const cases = [
  { language: 'fr', query: 'Dracaufeu 4/102' }, { language: 'en', query: 'Charizard 4/102' },
  { language: 'ja', query: 'ピカチュウ' }, { language: 'zh-Hant', query: '皮卡丘' },
  { language: 'zh-Hans', query: '皮卡丘' },
];
const checks = [];
for (const input of cases) {
  const result = await adapter.search(input);
  if (result.status !== 'ok') throw new Error(`Pilot query failed: ${JSON.stringify(input)}: ${result.message}`);
  const first = result.cards[0];
  const resolved = await adapter.resolve(first.reference);
  if (resolved.name !== first.name) throw new Error('Reference resolution mismatch.');
  // Optional comparison, never interpreted as an automatic mapping or quality score.
  const comparison = process.argv.includes('--compare-tcgdex')
    ? await tcgdex.search({ ...input, language: input.language === 'zh-Hant' ? 'zh-tw' : input.language === 'zh-Hans' ? 'zh-cn' : input.language })
    : undefined;
  checks.push({ ...input, status: result.status, first, referenceResolved: true, tcgdex: comparison,
    humanReview: 'pending — verify print, language, variant and image on physical cards' });
}
const report = { revision, generatedAt: new Date().toISOString(), scope: 'Read-only catalogue smoke test, not a stock coverage benchmark or mobile scanner test',
  offline: 'All CardCorpus queries and resolutions used local verified files after snapshot download.',
  limitations: ['No image downloads', 'No variant verification', 'No price validation', 'No business writes', 'No production pack signature'], checks };
await writeFile(join(root, process.argv.includes('--offline') ? 'report-offline.json' : 'report.json'), JSON.stringify(report, null, 2));
console.log(`Pilot passed: ${checks.length} queries and reference resolutions. Report: ${join(root, process.argv.includes('--offline') ? 'report-offline.json' : 'report.json')}`);
