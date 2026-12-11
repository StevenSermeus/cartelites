import { readFile, writeFile, rename, mkdir, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
export const digestTables = ['catalogRelations','catalogExternalRefs','catalogAssets','catalogPrintings','catalogCards','catalogSets','catalogSeries','catalogSpecies','catalogGames','catalogImportRecords','catalogImportBatches'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function executeDigestCompaction(call, { target, statePath, delayMs = 250, onProgress = () => {}, pause = sleep }) {
  if (!target || !statePath || !Number.isSafeInteger(delayMs) || delayMs < 100) throw Error('DIGEST_OPTIONS_INVALID');
  await mkdir(dirname(statePath), { recursive: true });
  const lock = statePath + '.lock';
  try { await mkdir(lock); } catch { throw Error('DIGEST_RUNNER_LOCKED'); }
  try {
    let state;
    try { state = JSON.parse(await readFile(statePath, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    state ??= { format: 1, target, tables: digestTables, tableIndex: 0, cursor: null, scanned: 0, compacted: 0, savedBytes: 0, startedAt: new Date().toISOString(), done: false };
    if (state.format !== 1 || state.target !== target || JSON.stringify(state.tables) !== JSON.stringify(digestTables) ||
      !Number.isSafeInteger(state.tableIndex) || state.tableIndex < 0 || state.tableIndex > digestTables.length ||
      ![state.scanned,state.compacted,state.savedBytes].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !(state.cursor === null || typeof state.cursor === 'string') || state.done !== (state.tableIndex === digestTables.length))
      throw Error('DIGEST_CHECKPOINT_MISMATCH');
    const save = async () => { await writeFile(statePath + '.tmp', JSON.stringify(state), { mode: 0o600 }); await rename(statePath + '.tmp', statePath); };
    await save();
    let batches = 0;
    while (!state.done) {
      const tableName = digestTables[state.tableIndex];
      // A lost response can repeat a page safely. Counters only count acknowledged savings.
      const page = await call({ tableName, cursor: state.cursor });
      if (!page || typeof page.done !== 'boolean' || typeof page.cursor !== 'string' || page.dryRun !== false ||
        ![page.scanned,page.compacted,page.savedBytes].every(n => Number.isSafeInteger(n) && n >= 0) || page.compacted > page.scanned ||
        (!page.done && page.cursor === state.cursor)) throw Error('DIGEST_PAGE_INVALID');
      state.scanned += page.scanned; state.compacted += page.compacted; state.savedBytes += page.savedBytes;
      state.cursor = page.done ? null : page.cursor;
      if (page.done) state.tableIndex++;
      state.done = state.tableIndex === digestTables.length;
      state.updatedAt = new Date().toISOString();
      await save();
      if (batches++ % 25 === 0 || page.done) onProgress({ at: state.updatedAt, tableName, tableDone: page.done, scanned: state.scanned, compacted: state.compacted, savedBytes: state.savedBytes, done: state.done });
      if (!state.done) await pause(delayMs);
    }
    return state;
  } finally { await rm(lock, { recursive: true }); }
}

async function main() {
  const credentialPath = process.env.CATALOG_CREDENTIAL_FILE;
  const statePath = process.env.CATALOG_DIGEST_STATE_FILE;
  const target = process.env.CATALOG_CONVEX_URL;
  if (!credentialPath || !statePath || !target) throw Error('DIGEST_EXPLICIT_TARGET_REQUIRED');
  const credential = JSON.parse(await readFile(credentialPath, 'utf8'));
  if (credential.url !== target || typeof credential.key !== 'string') throw Error('DIGEST_TARGET_MISMATCH');
  const call = async args => {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetch(target + '/api/mutation', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Convex ' + credential.key },
          body: JSON.stringify({ path: 'catalog:compactDigests', args, format: 'json' }), signal: AbortSignal.timeout(60000) });
        if ([408,429,502,503,504].includes(response.status)) throw Object.assign(Error('Transient HTTP ' + response.status), { retryable: true });
        if (!response.ok) throw Error('DIGEST_HTTP_' + response.status);
        const result = await response.json();
        if (result.status !== 'success') throw Error((result.errorMessage || 'DIGEST_MUTATION_FAILED').split(credential.key).join('[REDACTED]'));
        return result.value;
      } catch (error) {
        if (attempt >= 8 || !(error.retryable || error.name === 'TypeError' || error.name === 'TimeoutError')) throw error;
        await sleep(Math.min(30000, 500 * 2 ** attempt));
      }
    }
  };
  const state = await executeDigestCompaction(call, { target, statePath, onProgress: p => console.log(JSON.stringify(p)) });
  console.log(JSON.stringify({ complete: state.done, compacted: state.compacted, savedBytes: state.savedBytes }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
