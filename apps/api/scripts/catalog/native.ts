import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogEntityTables, catalogKinds } from '../../../../convex/shared/catalogSchema';
import { catalogSearchTerms } from '../../../../convex/shared/catalog';
import { canonicalCatalogRecord, emptyCatalogDigest, nativeManifestRecord } from '../../../../convex/shared/catalogDigest';
import type { pokemonPlan } from './pokemon';
import type { riftboundPlan } from './riftbound';

type Plan = Awaited<ReturnType<typeof pokemonPlan>> | ReturnType<typeof riftboundPlan>;
type Call = (name: string, args: any) => Promise<any>;
type Target = { url: string; adminKey: string };
type Manifest = { table: string; count: number; digest: string };
type Receipt = {
  format: 1; target: string; planChecksum: string; planVersion: string; attempt: string;
  importId?: string; tables: Record<string, 'started' | 'complete'>;
};
type Options = {
  onProgress?: (state: any) => void;
  /** Test seam; production always invokes the installed native Convex CLI. */
  importTable?: (table: string, file: string, target: Target, directory: string) => Promise<void>;
};
const searchTable = 'catalogSearchTerms';
export const nativeTables = [...catalogKinds.map(kind => catalogEntityTables[kind]), searchTable];
// Convex string indexes use UTF-8 byte order, not JavaScript UTF-16 code-unit order.
const compare = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));
/** Same wire digest as catalogBatchDigest(previous, [document]), using native SHA for large files. */
export function nativeDocumentDigest(previous: string, document: object) {
  return createHash('sha256').update(previous + '\n' + JSON.stringify([canonicalCatalogRecord(nativeManifestRecord(document))])).digest('hex');
}
function* tableDocuments(plan: Plan, table: string): Generator<Record<string, any>> {
  const kind = table === searchTable ? 'card' : catalogKinds.find(kind => catalogEntityTables[kind] === table);
  if (!kind) throw Error('NATIVE_UNKNOWN_TABLE');
  const rows = plan.records.filter(row => row.kind === kind).sort((a, b) => compare(a.id, b.id));
  let previous: string | undefined;
  for (const row of rows) {
    if (row.id === previous) throw Error('NATIVE_DUPLICATE_ENTITY_ID:' + row.id);
    previous = row.id;
    if (table === searchTable) {
      for (const term of catalogSearchTerms(row as any).sort(compare))
        yield { cardId: row.id, term, language: row.language, setId: row.setId };
    } else {
      yield { ...row, sourceId: plan.sourceId, digest: 'sha256:' + createHash('sha256').update(canonicalCatalogRecord(row)).digest('hex') };
    }
  }
}
export function nativeManifests(plan: Plan, onProgress?: Options['onProgress']): Manifest[] {
  return nativeTables.map(table => {
    let count = 0, digest = emptyCatalogDigest;
    const kind = catalogKinds.find(kind => catalogEntityTables[kind] === table);
    const total = kind ? plan.records.reduce((n, row) => n + Number(row.kind === kind), 0) : undefined;
    onProgress?.({ phase: `native-manifest:${table}`, records: 0, total });
    for (const row of tableDocuments(plan, table)) {
      digest = nativeDocumentDigest(digest, row); count++;
      if (count % 50_000 === 0) onProgress?.({ phase: `native-manifest:${table}`, records: count, total });
    }
    onProgress?.({ phase: `native-manifest:${table}`, records: count, total: count, complete: true });
    return { table, count, digest };
  });
}
async function saveReceipt(path: string, receipt: Receipt) {
  await writeFile(path + '.tmp', JSON.stringify(receipt, null, 2), { mode: 0o600 });
  await rename(path + '.tmp', path);
}
async function exportTable(plan: Plan, table: string, generation: string, file: string, onProgress?: Options['onProgress']) {
  const stream = createWriteStream(file + '.tmp', { mode: 0o600 });
  const completion = once(stream, 'finish');
  // Attach rejection handling immediately, including while waiting for backpressure.
  completion.catch(() => {});
  try {
    let count = 0;
    for (const row of tableDocuments(plan, table)) {
      const line = JSON.stringify({ ...row, generation }) + '\n';
      if (Buffer.byteLength(line) > 1_000_000) throw Error('NATIVE_DOCUMENT_TOO_LARGE');
      if (!stream.write(line)) await once(stream, 'drain');
      if (++count % 50_000 === 0) onProgress?.({ phase: `native-export:${table}`, records: count });
    }
    stream.end();
    await completion;
    await rename(file + '.tmp', file);
    onProgress?.({ phase: `native-export:${table}`, records: count, total: count, complete: true });
  } catch (error) { stream.destroy(); throw error; }
}
export function nativeImportDiagnostic(output: string, adminKey: string) {
  const redacted = adminKey ? output.split(adminKey).join('[REDACTED]') : output;
  return redacted.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(-4096).trim();
}
export async function importNativeTable(table: string, file: string, target: Target, directory: string, onProgress?: Options['onProgress']) {
  if (!nativeTables.includes(table)) throw Error('NATIVE_UNKNOWN_TABLE');
  const cli = fileURLToPath(new URL('../../../../convex/node_modules/convex/bin/main.js', import.meta.url));
  // The installed CLI checks package.json even when deployment credentials are explicit.
  const installed = JSON.parse(await readFile(new URL('../../../../convex/node_modules/convex/package.json', import.meta.url), 'utf8'));
  const packagePath = join(directory, 'package.json');
  try {
    await writeFile(packagePath, JSON.stringify({ private: true, dependencies: { convex: installed.version } }), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const existing = JSON.parse(await readFile(packagePath, 'utf8'));
    if (existing.dependencies?.convex !== installed.version) throw Error('NATIVE_CLI_PACKAGE_MISMATCH');
  }
  const env = { ...process.env };
  // Never let an ambient application .env or deploy key select a different deployment.
  for (const name of Object.keys(env)) if (name.startsWith('CONVEX_')) delete env[name];
  env.CONVEX_SELF_HOSTED_URL = target.url;
  env.CONVEX_SELF_HOSTED_ADMIN_KEY = target.adminKey;
  const child = spawn(process.execPath, [cli, 'import', '--append', '--yes', '--table', table, resolve(file)], {
    cwd: directory, env, stdio: onProgress ? ['ignore', 'pipe', 'pipe'] : 'inherit', shell: false,
  });
  // Convex's human CLI output is not a stable progress protocol. Keep the upload
  // indeterminate instead of treating bytes sent as completed server indexing.
  let diagnostic = '';
  const capture = (chunk: Buffer) => { diagnostic = (diagnostic + chunk.toString('utf8')).slice(-65536); };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  const [code, signal] = await once(child, 'close');
  if (code !== 0) {
    const detail = nativeImportDiagnostic(diagnostic, target.adminKey);
    throw Error(`NATIVE_IMPORT_FAILED:${table}:${signal ?? code}${detail ? '\n' + detail : ''}`);
  }
}
/** Bootstrap only. The existing mutation importer remains the update/merge path. */
export async function executeNativePlan(
  plan: Plan, call: Call, target: Target, directory: string, publish = false, options: Options = {},
) {
  directory = resolve(directory);
  await mkdir(directory, { recursive: true });
  const lock = join(directory, '.native-lock');
  try { await mkdir(lock); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw Error('NATIVE_IMPORT_LOCKED:verify no importer is running before removing .native-lock');
    throw error;
  }
  try {
    // CLI cwd must be free of deployment-selecting dotenv files.
    for (const name of ['.env', '.env.local']) {
      try { await readFile(join(directory, name)); throw Error('NATIVE_DIRECTORY_CONTAINS_ENV_FILE'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    const receiptPath = join(directory, 'native-receipt.json');
    let receipt: Receipt;
    try { receipt = JSON.parse(await readFile(receiptPath, 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      receipt = { format: 1, target: target.url, planChecksum: plan.checksum, planVersion: plan.version, attempt: randomUUID(), tables: {} };
      await saveReceipt(receiptPath, receipt);
    }
    if (receipt.format !== 1 || receipt.target !== target.url || receipt.planChecksum !== plan.checksum || receipt.planVersion !== plan.version || !/^[a-f0-9-]{36}$/.test(receipt.attempt) || !receipt.tables || typeof receipt.tables !== 'object' || Array.isArray(receipt.tables)
      || Object.entries(receipt.tables).some(([table, state]) => !nativeTables.includes(table) || !['started', 'complete'].includes(state)))
      throw Error('NATIVE_RECEIPT_MISMATCH');
    const manifests = nativeManifests(plan, options.onProgress);
    const { records, report, ...manifest } = plan;
    const begin = await call('nativeBegin', {
      ...manifest, version: `${plan.version}:native-v1:${receipt.attempt}`,
      expectedRecords: records.length, expectedBatches: Math.ceil(records.length / 8), tables: manifests,
    });
    if (receipt.importId && receipt.importId !== begin.importId) throw Error('NATIVE_IMPORT_ID_CHANGED');
    receipt.importId = begin.importId;
    await saveReceipt(receiptPath, receipt);
    const importId = begin.importId;
    let state = await call('status', { importId });
    if (state.status === 'published') return { importId, status: state.currentlyPublished === false ? 'superseded' : 'published', replayed: true, report, changeReport: state };
    if (!state.nativeAudited) {
      for (const entry of manifests) {
        if (receipt.tables[entry.table] === 'complete') continue;
        if (receipt.tables[entry.table] === 'started')
          throw Error(`NATIVE_APPEND_UNCERTAIN:${entry.table}:do not replay append; use a new native run directory for a fresh hidden generation`);
        if (entry.count) {
          const file = join(directory, entry.table + '.jsonl');
          options.onProgress?.({ phase: `native-export:${entry.table}`, records: 0, total: entry.count });
          await exportTable(plan, entry.table, importId, file, options.onProgress);
          receipt.tables[entry.table] = 'started';
          await saveReceipt(receiptPath, receipt);
          options.onProgress?.({ phase: `native-upload:${entry.table}`, records: 0 });
          if (options.importTable) await options.importTable(entry.table, file, target, directory);
          else await importNativeTable(entry.table, file, target, directory, options.onProgress);
          options.onProgress?.({ phase: `native-upload:${entry.table}`, records: entry.count, total: entry.count, complete: true });
        }
        receipt.tables[entry.table] = 'complete';
        await saveReceipt(receiptPath, receipt);
        options.onProgress?.({ phase: `native-import:${entry.table}`, records: entry.count, total: entry.count, complete: true });
      }
      while (!state.nativeAudited) {
        const phase = state.nativePhase ?? 0, entry = manifests[phase];
        options.onProgress?.({ phase: `native-audit:${entry.table}`, records: state.nativeCount ?? 0, total: entry.count });
        await call('nativeAudit', { importId });
        state = await call('status', { importId });
        const complete = state.nativeAudited || state.nativePhase > phase;
        options.onProgress?.({ phase: `native-audit:${entry.table}`, records: complete ? entry.count : state.nativeCount ?? 0, total: entry.count, complete });
      }
    }
    while (!['ready', 'published'].includes(state.status)) {
      await call('validate', { importId });
      state = await call('status', { importId });
      options.onProgress?.({ phase: 'validation', records: state.validated, total: records.length });
    }
    if (publish) {
      options.onProgress?.({ phase: 'publication', records: 0 });
      await call('publish', { importId }); state = await call('status', { importId });
      options.onProgress?.({ phase: 'publication', records: 1, total: 1, complete: true });
    }
    const result = { importId, status: state.status, report, changeReport: state };
    await writeFile(join(directory, 'import-report.json'), JSON.stringify(result, null, 2));
    return result;
  } finally { await rm(lock, { recursive: true, force: true }); }
}
