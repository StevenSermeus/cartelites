import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pages,
  primaryPages,
  shopPages,
  purchaseSteps,
  pageLinks,
  primaryFor,
  pageFromPath,
  type PageId,
  type Page,
} from '@tcg-marge/navigation';

test('every workspace URL resolves uniquely, including trailing slashes', () => {
  assert.equal(
    new Set(Object.values(pages).map((page) => page.path)).size,
    Object.keys(pages).length,
  );
  for (const id of Object.keys(pages) as PageId[]) {
    assert.equal(pageFromPath(pages[id].path), id);
    assert.equal(pageFromPath(`${pages[id].path}/`), id);
  }
  assert.equal(pageFromPath('/admin/not-a-page'), undefined);
  assert.equal(pageFromPath('/admin/sales/history/sale-123'), 'salesHistory');
  assert.equal(pageFromPath('/admin/signature/purchase/purchase-123'), 'purchases');
  assert.equal(pageFromPath('/admin/signature/consignment_return/return-123'), 'documents');
});

test('all destinations are reachable from the primary navigation', () => {
  const seen = new Set<PageId>();
  function visit(id: PageId) {
    if (seen.has(id)) return;
    seen.add(id);
    for (const target of pageLinks[id] ?? []) visit(target);
    if (purchaseSteps.includes(id)) purchaseSteps.forEach(visit);
  }
  primaryPages.forEach(visit);
  assert.deepEqual([...seen].sort(), Object.keys(pages).sort());
});

test('every secondary screen keeps a valid primary destination and return path', () => {
  for (const id of Object.keys(pages) as PageId[]) {
    const page: Page = pages[id];
    if (page.parent) assert.ok(pages[page.parent]);
    assert.ok(primaryPages.includes(primaryFor(id)));
  }
  assert.equal(primaryFor('labels'), 'stock');
  assert.equal(primaryFor('cart'), 'sell');
  assert.equal(primaryFor('conflicts'), 'activity');
  assert.equal(primaryFor('purchaseCards'), 'more');
  assert.ok(shopPages.includes('purchases'));
});

test('purchase steps have dedicated URLs and keep contact/card search separate', () => {
  assert.deepEqual(purchaseSteps, ['purchaseContact', 'purchaseCards', 'purchaseReview']);
  assert.ok(pages.purchaseContact.search);
  assert.ok(pages.purchaseCards.search);
  assert.notEqual(pages.purchaseContact.path, pages.purchaseCards.path);
  for (const id of purchaseSteps) assert.equal((pages[id] as Page).parent, 'purchases');
});
