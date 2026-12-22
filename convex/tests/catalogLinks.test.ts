import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
const q = (name: string) => makeFunctionReference<'query'>('catalogLinks:' + name),
  m = (name: string) => makeFunctionReference<'mutation'>('catalogLinks:' + name);
const modules = {
  './functions/catalogLinks.ts': () => import('../functions/catalogLinks'),
  './functions/_generated/server.js': () => import('../functions/_generated/server.js'),
};
const canonicalModules = {
  './functions/catalogLinks.ts': () => import('../rebuild/functions/catalogLinks'),
  './functions/_generated/server.js': () => import('../rebuild/functions/_generated/server.js'),
};
const reference = {
  provider: 'catalog' as const,
  cardId: 'card',
  setId: 'set',
  printedLanguage: 'en',
  catalogueVersion: '1',
  printingId: 'printing',
};
const oldReference = {
  provider: 'cardcorpus' as const,
  cardId: 'old-card',
  setId: 'old-set',
  printedLanguage: 'en',
  catalogueVersion: 'old',
  variantId: 'normal',
};
async function seedCatalog(t: any) {
  await t.run(async (ctx: any) => {
    await ctx.db.insert('catalogSources', {
      id: 'pokemon',
      gameId: 'pokemon',
      languages: ['en', 'zh-Hans', 'zh-Hant'],
      attribution: 'Fixture',
      publishedGeneration: 'published',
      publishedVersion: '1',
      updatedAt: 1,
    });
    const common = {
      gameId: 'pokemon',
      language: 'en',
      generation: 'published',
      sourceId: 'pokemon',
      digest: 'fixture',
    };
    await ctx.db.insert('catalogCards', {
      ...common,
      kind: 'card',
      id: 'card',
      setId: 'set',
      name: 'Pikachu',
    });
    await ctx.db.insert('catalogPrintings', {
      ...common,
      kind: 'printing',
      id: 'printing',
      cardId: 'card',
      setId: 'set',
      name: 'Pikachu normal',
      variant: 'normal',
    });
    await ctx.db.insert('catalogExternalRefs', {
      ...common,
      kind: 'externalRef',
      id: 'external',
      provider: 'cardcorpus',
      externalId: JSON.stringify(['old-set', 'old-card', 'normal']),
      targetKind: 'printing',
      targetId: 'printing',
      verified: true,
    });
    await ctx.db.insert('catalogExternalRefs', {
      ...common,
      kind: 'externalRef',
      id: 'tcgdex',
      provider: 'tcgdex',
      externalId: 'old-set-1',
      targetKind: 'card',
      targetId: 'card',
      verified: true,
    });
    for (let i = 0; i < 2; i++)
      await ctx.db.insert('catalogExternalRefs', {
        ...common,
        kind: 'externalRef',
        id: 'ambiguous' + i,
        provider: 'tcgdex',
        externalId: 'ambiguous',
        targetKind: 'card',
        targetId: 'card',
        verified: true,
      });
  });
}
const legacyItem = {
  ownerId: 'owner',
  operationId: 'fixture',
  purchaseOccurredAt: 1,
  name: 'Pikachu',
  tcg: 'pokemon' as const,
  language: 'en' as const,
  vatRegime: 'margin' as const,
  status: 'available' as const,
  createdAt: 1,
  origin: 'supplier' as const,
  quantity: 1,
  askingPriceCents: 1000,
  condition: 'NM' as const,
  privateNotes: 'secret-note',
  purchasePriceCents: 20,
};
async function stockPages(t: any, args: any) {
  let cursor = null;
  const items: any[] = [];
  let calls = 0;
  do {
    const page = await t.query(q('stock'), { ...args, cursor });
    items.push(...page.items);
    cursor = page.nextCursor;
    assert.ok(++calls < 30);
  } while (cursor);
  return items;
}
test('legacy public linked stock uses eligibility, exact printing and explicit privacy projection', async () => {
  const t = convexTest(legacySchema, modules);
  await t.run(async (ctx) => {
    for (const row of [
      {},
      { priceVisible: false },
      { hiddenFromCatalogue: true },
      { status: 'sold' as const },
      { quantity: 0 },
      { catalogueReference: { ...reference, printingId: 'other' } },
      { origin: 'purchase' as const },
    ])
      await ctx.db.insert('items', { ...legacyItem, catalogueReference: reference, ...row });
  });
  const rows = await stockPages(t, { cardId: 'card', printingId: 'printing', size: 1 });
  assert.equal(rows.length, 2);
  assert.equal(rows.filter((r) => r.priceCents === 1000).length, 1);
  assert.equal(JSON.stringify(rows).includes('secret'), false);
  assert.equal(JSON.stringify(rows).includes('purchasePrice'), false);
  await assert.rejects(() => t.query(q('stock'), { cardId: 'card', size: 49 }), /INVALID_QUERY/);
});
test('canonical stock cursor covers several stocks per product, every product and no private fields', async () => {
  const t = convexTest(canonicalSchema, canonicalModules);
  await t.run(async (ctx) => {
    for (let p = 0; p < 3; p++) {
      const productId = await ctx.db.insert('products', {
        createdAt: 1,
        type: 'card',
        tcg: 'pokemon',
        name: 'Pikachu',
        description: '',
        language: 'en',
        catalogue: reference,
        privateAttributes: { secret: 'do-not-show' },
      });
      for (let i = 0; i < 4; i++)
        await ctx.db.insert('stockItems', {
          createdAt: 1,
          productId,
          tracking: 'individual',
          askingPriceCents: 1000,
          priceVisible: i !== 1,
          visible: i !== 2,
          status: 'available',
          quantity: 1,
          origin: 'supplier',
          privateNotes: 'secret-note',
          condition: 'NM',
        });
    }
  });
  const rows = await stockPages(t, { cardId: 'card', printingId: 'printing', size: 2 });
  assert.equal(rows.length, 9);
  assert.equal(new Set(rows.map((r) => r.id)).size, 9);
  assert.equal(rows.filter((r) => r.priceCents === undefined).length, 3);
  assert.equal(JSON.stringify(rows).includes('secret'), false);
  assert.equal(
    (await stockPages(t, { cardId: 'card', printingId: 'different', size: 2 })).length,
    0,
  );
  const first = await t.query(q('stock'), { cardId: 'card', size: 2 });
  await assert.rejects(
    () => t.query(q('stock'), { cardId: 'another', cursor: first.nextCursor }),
    /INVALID_CURSOR/,
  );
  await t.run((ctx) =>
    ctx.db.insert('migrationRuns', {
      batch: 'pending',
      sourceDigest: 'x',
      planDigest: 'x',
      status: 'importing',
      countsJson: '{}',
      totalsJson: '{}',
      createdAt: 1,
    }),
  );
  assert.equal((await t.query(q('stock'), { cardId: 'card' })).status, 'unavailable');
});
for (const canonical of [false, true])
  test(`${canonical ? 'canonical' : 'legacy'} backfill dry-run, exact variant/language, ambiguity and immutable provenance`, async () => {
    const t = convexTest(
      canonical ? canonicalSchema : legacySchema,
      canonical ? canonicalModules : modules,
    );
    await seedCatalog(t);
    const ids = await t.run(async (ctx: any) => {
      const ids = [];
      for (const value of [
        oldReference,
        undefined,
        { provider: 'tcgdex', cardId: 'ambiguous', printedLanguage: 'en' },
        { ...oldReference, printedLanguage: 'zh-Hant' },
        { provider: 'tcgdex', cardId: 'old-set-1', printedLanguage: 'en' },
      ]) {
        ids.push(
          await ctx.db.insert(
            canonical ? 'products' : 'items',
            canonical
              ? {
                  createdAt: 1,
                  type: 'card',
                  name: 'Pikachu',
                  description: 'keep description',
                  language: 'en',
                  catalogue: value,
                }
              : { ...legacyItem, catalogueReference: value },
          ),
        );
      }
      return ids;
    });
    const before = await t.run(async (ctx: any) =>
      Promise.all(ids.map((id: string) => ctx.db.get(id))),
    );
    const dry = await t.mutation(m('backfill'), {});
    assert.equal(dry.linked, 2);
    assert.equal(dry.dryRun, true);
    assert.deepEqual(
      await t.run(async (ctx: any) => Promise.all(ids.map((id: string) => ctx.db.get(id)))),
      before,
    );
    const applied = await t.mutation(m('backfill'), { dryRun: false });
    assert.equal(applied.linked, 2);
    const after = await t.run(async (ctx: any) =>
      Promise.all(ids.map((id: string) => ctx.db.get(id))),
    );
    const first = canonical ? after[0].catalogue : after[0].catalogueReference;
    assert.equal(first.provider, 'catalog');
    assert.equal(first.printingId, 'printing');
    assert.equal(first.printedLanguage, 'en');
    assert.equal(after[0].revision, 1);
    assert.deepEqual(JSON.parse(after[0].catalogueLinkProvenance).reference, oldReference);
    for (const i of [1, 2, 3]) assert.deepEqual(after[i], before[i]);
    assert.equal((await t.mutation(m('backfill'), { dryRun: false })).linked, 0);
    assert.deepEqual(
      await t.run(async (ctx: any) => Promise.all(ids.map((id: string) => ctx.db.get(id)))),
      after,
    );
  });
test('market links preserve explicit reverse-holo and reject contradictory printing parents', async () => {
  const t = convexTest(legacySchema, modules);
  await seedCatalog(t);
  await t.run((ctx) =>
    ctx.db.insert('catalogExternalRefs', {
      kind: 'externalRef',
      id: 'market',
      gameId: 'pokemon',
      language: 'en',
      generation: 'published',
      sourceId: 'pokemon',
      digest: 'fixture',
      provider: 'cardmarket',
      externalId: '1234',
      targetKind: 'printing',
      targetId: 'printing',
      verified: true,
      reverseHolo: true,
    }),
  );
  const args = {
    gameId: 'pokemon',
    language: 'en',
    provider: 'catalog',
    cardId: 'card',
    printingId: 'printing',
  };
  assert.deepEqual((await t.query(q('marketLinks'), args)).items, [
    { product: 1234, scope: 'variant', reverseHolo: true, finish: null, edition: null, variant: 'normal' },
  ]);
  assert.equal((await t.query(q('marketLinks'), { ...args, cardId: 'different' })).status, 'empty');
});
test('optional product links validate language, parent, published version; manual entries remain valid', async () => {
  const { assertCatalogLink } = await import('../shared/catalogLinks');
  const t = convexTest(legacySchema, modules);
  await seedCatalog(t);
  await t.run((ctx) => assertCatalogLink(ctx, { language: 'en' }));
  await t.run((ctx) => assertCatalogLink(ctx, { catalogueReference: reference, language: 'en' }));
  for (const patch of [
    { setId: 'wrong' },
    { printedLanguage: 'fr' },
    { printingId: 'missing' },
    { catalogueVersion: 'invented' },
  ])
    await assert.rejects(
      () =>
        t.run((ctx) =>
          assertCatalogLink(ctx, {
            catalogueReference: { ...reference, ...patch },
            language: 'en',
          }),
        ),
      /CATALOG_/,
    );
});

for (const canonical of [false, true]) {
  test(`${canonical ? 'canonical' : 'legacy'} manual link is authenticated, revision checked and preserves accounting lots`, async () => {
    const t = convexTest(canonical ? canonicalSchema : legacySchema, canonical ? canonicalModules : modules);
    await seedCatalog(t);
    const ids = await t.run(async (ctx: any) => {
      const account = await ctx.db.insert('accounts', {email: 'manual@example.test', passwordHash:'test', sessionVersion:0, createdAt:1});
      if (canonical) await ctx.db.insert('sessions', {accountId:account, tokenId:'manual', expiresAt:Date.now()+60000, lastActivityAt:Date.now(), createdAt:1});
      const product = canonical ? await ctx.db.insert('products', {createdAt:1, revision:1, type:'card', tcg:'pokemon', language:'en', name:'Manual name', description:'Keep description', set:'Manual set', printedIdentifier:'custom', catalogue:{provider:'tcgdex',cardId:'old'}}) : null;
      const item = await ctx.db.insert(canonical ? 'stockItems' : 'items', canonical ? {createdAt:1,revision:1,productId:product,tracking:'quantity',visible:false,status:'available',quantity:2,origin:'supplier',askingPriceCents:1000,condition:'NM',privateNotes:'private'} : {...legacyItem,quantity:2,name:'Manual name',revision:0,catalogueCardId:'old',catalogueImageUrl:'https://old.invalid/image'});
      // Existing accounting lot must remain byte-for-byte unchanged.
      const snapshot = await ctx.db.insert('stockLots', canonical
        ? {createdAt:1, stockItemId:item, source:{kind:'legacy-unknown',legacyItemId:'old'}, originalQuantity:2, remainingQuantity:2, originalCostCents:40, remainingCostCents:40, acquiredAt:1, taxRateBps:0, openingBalanceOnly:true}
        : {createdAt:1, itemId:item, received:2, remaining:2, totalCostCents:40, remainingCostCents:40, occurredAt:1, taxRateBps:0});
      return {account,product,item,snapshot};
    });
    const user = t.withIdentity({subject:ids.account,sv:0,sessionJti:'manual'});
    const args = {itemId:ids.item,expectedRevision:canonical?1:0,expectedProductRevision:canonical?1:0,action:'link' as const,gameId:'pokemon',cardId:'card',printingId:'printing',catalogueVersion:'1',language:'en'};
    await assert.rejects(t.mutation(m('manualLink'),args),/UNAUTHENTICATED/);
    await assert.rejects(t.withIdentity({subject:ids.account,sv:0,sessionJti:'manual',scope:'realtime:read'}).mutation(m('manualLink'),args),/READ_ONLY_TOKEN/);
    await assert.rejects(user.mutation(m('manualLink'),{...args,expectedRevision:99}),/REVISION_CONFLICT/);
    await assert.rejects(user.mutation(m('manualLink'),{...args,catalogueVersion:'outdated'}),/VERSION_NOT_PUBLISHED/);
    await assert.rejects(user.mutation(m('manualLink'),{...args,language:'fr'}),/LINK_MISMATCH/);
    await assert.rejects(user.mutation(m('manualLink'),{...args,printingId:'absent'}),/PRINTING_MISMATCH/);
    await t.run(async(ctx:any)=>{await ctx.db.insert('catalogPrintings',{kind:'printing',id:'wrong-parent',gameId:'pokemon',language:'en',generation:'published',sourceId:'pokemon',digest:'fixture',setId:'set',cardId:'different-card',name:'Wrong parent'});});
    await assert.rejects(user.mutation(m('manualLink'),{...args,printingId:'wrong-parent'}),/PRINTING_MISMATCH/);
    await t.run(async(ctx:any)=>ctx.db.patch(ids.item,{status:'sold'}));
    await assert.rejects(user.mutation(m('manualLink'),args),/ITEM_UNAVAILABLE/);
    await t.run(async(ctx:any)=>ctx.db.patch(ids.item,{status:'available'}));

    const before = await t.run(async (ctx: any) => ({item:await ctx.db.get(ids.item),product:ids.product?await ctx.db.get(ids.product):null,snapshot:await ctx.db.get(ids.snapshot)}));
    const linked = await user.mutation(m('manualLink'),args);
    const after = await t.run(async (ctx: any) => ({item:await ctx.db.get(ids.item),product:ids.product?await ctx.db.get(ids.product):null,snapshot:await ctx.db.get(ids.snapshot)}));
    const reference = canonical ? after.product.catalogue : after.item.catalogueReference;
    assert.equal(reference.cardId,'card'); assert.equal(reference.printingId,'printing');
    assert.equal(after.item.quantity,before.item.quantity); assert.equal(after.item.condition,before.item.condition); assert.equal(after.item.askingPriceCents,before.item.askingPriceCents);
    assert.equal(canonical?after.product.name:after.item.name,'Manual name');
    assert.deepEqual(after.snapshot,before.snapshot);
    const provenance = canonical?after.product.catalogueLinkProvenance:after.item.catalogueLinkProvenance;
    assert.equal(JSON.parse(provenance).actor,ids.account);
    await assert.rejects(user.mutation(m('manualLink'),args),/REVISION_CONFLICT/);
    await assert.rejects(user.mutation(m('manualLink'),{...args,expectedRevision:linked.revision,expectedProductRevision:linked.productRevision??linked.revision,action:'unlink'}),/INVALID_QUERY/);
    await user.mutation(m('manualLink'),{itemId:ids.item,expectedRevision:linked.revision,expectedProductRevision:linked.productRevision??linked.revision,action:'unlink'});
    const unlinked = await t.run(async(ctx:any)=>ctx.db.get(ids.product??ids.item));
    assert.equal(canonical?unlinked.catalogue:unlinked.catalogueReference,undefined);
    assert.equal(unlinked.catalogueLinkProvenance,provenance);
    await t.run(async (ctx: any) => {
      await ctx.db.patch(ids.product??ids.item,{language:'zh'});
      await ctx.db.insert('catalogCards',{kind:'card',id:'traditional',gameId:'pokemon',language:'zh-Hant',generation:'published',sourceId:'pokemon',digest:'fixture',setId:'traditional-set',name:'Chinese'});
    });
    const revision = canonical ? linked.revision+1 : unlinked.revision;
    await assert.rejects(user.mutation(m('manualLink'),{...args,expectedRevision:revision,expectedProductRevision:canonical?unlinked.revision:revision}),/LINK_MISMATCH/);
    const precise=await user.mutation(m('manualLink'),{...args,expectedRevision:revision,expectedProductRevision:canonical?unlinked.revision:revision,cardId:'traditional',printingId:undefined,language:'zh-Hant'});
    const resolved = await t.run(async(ctx:any)=>ctx.db.get(ids.product??ids.item));
    assert.equal(resolved.language,'zh-Hant');
    await t.run(async(ctx:any)=>{
      await ctx.db.patch(ids.product??ids.item,{language:undefined,tcg:undefined});
    });
    await user.mutation(m('manualLink'),{...args,expectedRevision:precise.revision,expectedProductRevision:precise.productRevision??precise.revision});
    const explicit = await t.run(async(ctx:any)=>ctx.db.get(ids.product??ids.item));
    assert.equal(explicit.language,'en');assert.equal(explicit.tcg,'pokemon');
    await t.run(async(ctx:any)=>{
      if(canonical){const session=await ctx.db.query('sessions').first();await ctx.db.patch(session._id,{revokedAt:Date.now()});}
      else await ctx.db.insert('revokedSessions',{jti:'manual',expiresAt:Date.now()+60000});
    });
    await assert.rejects(user.mutation(m('manualLink'),{itemId:ids.item,expectedRevision:precise.revision+1,expectedProductRevision:explicit.revision,action:'unlink'}),/INVALID_SESSION/);

  });
}
