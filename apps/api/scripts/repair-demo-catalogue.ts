/** Explicit fixture reassignment, not a name-based card identification or a reseed.
 * Run from repository root with tsx. Default is dry-run; --apply changes only eligible DEMO items.
 */
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { ConvexHttpClient } from 'convex/browser';
import { loadDemoCatalogue } from './demo-catalogue';

const target = 'http://127.0.0.1:3210';
const config = JSON.parse(await readFile('convex/.convex/local/default/config.json', 'utf8'));
if (config.ports?.cloud !== 3210 || !config.adminKey) throw new Error('EXPECTED_LOCAL_CONVEX_CONFIGURATION_REQUIRED');
const client = new ConvexHttpClient(target);
(client as unknown as {setAdminAuth(key: string): void}).setAdminAuth(config.adminKey);

export function stableDemoUuid(value: string) {
  const hex = createHash('sha256').update(`tcg-marge-demo:${value}`).digest('hex').slice(0, 32).split('');
  hex[12] = '4'; hex[16] = ((Number.parseInt(hex[16]!, 16) & 3) | 8).toString(16);
  const raw = hex.join('');
  return `${raw.slice(0,8)}-${raw.slice(8,12)}-${raw.slice(12,16)}-${raw.slice(16,20)}-${raw.slice(20)}`;
}
const before = await client.query('demoCatalogueRepair:inspect' as any, {}) as any[];
const cards = await loadDemoCatalogue();
const indexByOperation = new Map(Array.from({ length: 100000 }, (_, i) => [stableDemoUuid(`item-${i + 1}`), i]));
const plan = before.flatMap(({ purchase, items, receipts }) => {
  const sequence = Number(purchase.reference.slice(5));
  if (purchase.operationId !== stableDemoUuid(`purchase-${sequence}`)) throw new Error(`UNVERIFIED_DEMO_PURCHASE:${purchase.reference}`);
  if (!['active', 'pending'].includes(purchase.status) || receipts.length) return [];
  const rows = items.flatMap((item: any) => {
    if (item.status !== 'available') return [];
    const index = indexByOperation.get(item.operationId);
    if (index === undefined) throw new Error(`UNVERIFIED_DEMO_ITEM:${item._id}`);
    const card = cards[index % cards.length]!;
    if (!card.catalogueImageUrl) throw new Error(`MISSING_TCGDEX_ARTWORK:${card.catalogueCardId}`);
    const { name, series, identifier, catalogueCardId, catalogueSetId, catalogueImageUrl } = card;
    return [{ itemId: item._id, operationId: item.operationId, name, series, identifier, catalogueCardId, catalogueSetId, catalogueImageUrl }];
  });
  return rows.length ? [{ purchaseId: purchase._id, reference: purchase.reference, purchaseOperationId: purchase.operationId, rows }] : [];
});
console.log(JSON.stringify({ target, mode: process.argv.includes('--apply') ? 'apply' : 'dry-run', purchases: before.length,
  eligiblePurchases: plan.length, candidateItems: plan.reduce((n, p) => n + p.rows.length, 0),
  excludedDocumentPurchases: before.filter((p) => p.receipts.length).length,
  sample: plan[0]?.rows.slice(0, 2),
}, null, 2));
if (process.argv.includes('--apply')) {
  await mkdir('output/demo-catalogue-repair', { recursive: true, mode: 0o700 });
  const backup = `output/demo-catalogue-repair/before-${Date.now()}.json`;
  await writeFile(backup, JSON.stringify(before, null, 2), { mode: 0o600, flag: 'wx' });
  const results = [];
  for (const purchase of plan) results.push(await client.mutation('demoCatalogueRepair:repair' as any, purchase));
  const after = await client.query('demoCatalogueRepair:inspect' as any, {}) as any[];
  const allowed = new Set(['name', 'tcg', 'series', 'identifier', 'language', 'catalogueCardId', 'catalogueSetId', 'catalogueImageUrl']);
  const invariant = (data: any[]) => JSON.stringify(data.map((row) => ({ ...row,
    items: row.items.map((item: any) => Object.fromEntries(Object.entries(item).filter(([key]) => !allowed.has(key)))),
  })));
  if (invariant(before) !== invariant(after)) throw new Error(`INVARIANT_CHANGED_INSPECT_BACKUP:${backup}`);
  const protectedBefore = before.flatMap((row) => row.items.filter((item: any) => item.status !== 'available' || row.receipts.length));
  const afterItems = new Map(after.flatMap((row) => row.items.map((item: any) => [item._id, item])));
  if (protectedBefore.some((item: any) => JSON.stringify(item) !== JSON.stringify(afterItems.get(item._id))))
    throw new Error(`PROTECTED_ITEM_CHANGED_INSPECT_BACKUP:${backup}`);
  await writeFile(backup.replace('before-', 'after-'), JSON.stringify(after, null, 2), { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify({ backup, updated: results.reduce((n: number, r: any) => n + r.updated, 0),
    skipped: results.reduce((n: number, r: any) => n + r.skipped, 0), invariants: 'unchanged', protectedItems: protectedBefore.length }, null, 2));
}
