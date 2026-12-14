import { z, type OpenAPIHono } from '@hono/zod-openapi';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import type { Variables } from '../auth/middleware.js';
import { env } from '../env.js';
import { skipEmptyDocumentPages, type DocumentPage } from './documentPagination.js';
import { requestR2 } from '../storage/r2.js';
const money = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  qty = z.number().int().min(1).max(100000),
  date = z
    .number()
    .int()
    .min(0)
    .refine((n) => Number.isFinite(new Date(n).getTime()));
const product = z.object({
  tcg: z.enum(['pokemon', 'riftbound', 'other']).optional(),
  name: z.string().trim().min(1).max(300),
  productType: z.enum(['card', 'sealed', 'other']),
  format: z.enum(['display', 'booster', 'box', 'other']).optional(),
  packSize: qty.optional(),
  series: z.string().max(300).optional(),
  identifier: z.string().max(100).optional(),
  language: z
    .enum([
      'fr',
      'en',
      'ja',
      'zh',
      'zh-Hans',
      'zh-Hant',
      'ko',
      'th',
      'id',
      'de',
      'it',
      'es',
      'pt',
      'es-419',
      'nl',
      'ru',
      'pl',
    ])
    .optional(),
  condition: z.enum(['M', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO']).optional(),
  gradingCompany: z.string().trim().min(1).max(100).optional(),
  gradingGrade: z.string().max(32).optional(),
  gradingCertificate: z.string().max(100).optional(),
  askingPriceCents: money,
  taxRateBps: z.number().int().min(0).max(10000),
});
const operation = { operationId: z.string().uuid() };
export function registerInventoryRoutes(app: OpenAPIHono<{ Variables: Variables }>, catalogLinkMutation?: (token: string, args: any) => Promise<unknown>) {
  app.get('/inventory/evidence', async (c) => {
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await client.query(makeFunctionReference<'query'>('inventory:evidence'), {
        receiptId: c.req.query('receiptId'),
        giftId: c.req.query('giftId'),
      }),
    );
  });
  app.post('/stock/catalog-link', async (c) => {
    const input = z.object({
      itemId: z.string().min(1).max(200),
      expectedRevision: z.number().int().nonnegative(),
      expectedProductRevision: z.number().int().nonnegative().optional(),
      action: z.enum(['link', 'unlink']),
      gameId: z.enum(['pokemon', 'riftbound']).optional(),
      cardId: z.string().min(1).max(700).optional(),
      printingId: z.string().min(1).max(700).optional(),
      catalogueVersion: z.string().min(1).max(1500).optional(),
      language: z.string().min(1).max(40).optional(),
    }).strict().refine(value => value.action === 'unlink'
      ? !value.gameId && !value.cardId && !value.printingId && !value.catalogueVersion && !value.language
      : Boolean(value.gameId && value.cardId && value.catalogueVersion && value.language)).safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({error: 'INVALID_CATALOGUE_LINK'}, 400);
    try {
      const client = new ConvexHttpClient(env.CONVEX_URL);
      client.setAuth(c.get('accessToken'));
      const result = catalogLinkMutation
        ? await catalogLinkMutation(c.get('accessToken'), input.data)
        : await client.mutation(makeFunctionReference<'mutation'>('catalogLinks:manualLink'), input.data);
      return c.json({result});
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const code = message.match(/\b(CATALOG_INVALID_QUERY|CATALOG_VERSION_NOT_PUBLISHED|CATALOG_LINK_MISMATCH|CATALOG_PRINTING_MISMATCH|REVISION_CONFLICT|ITEM_UNAVAILABLE|ITEM_NOT_FOUND|PRODUCT_NOT_FOUND)\b/)?.[1];
      if (code) return c.json({error: code}, code === 'CATALOG_INVALID_QUERY' ? 400 : 409);
      throw error;
    }
  });
  const mutations: [string, string, z.ZodTypeAny][] = [
    [
      '/stock/product',
      'updateProduct',
      z
        .object({
          expectedProductRevision: z.number().int().nonnegative().optional(),
          expectedRevision: z.number().int().nonnegative().optional(),
          variant: z.string().max(100).optional(),
          serialNumber: z.string().max(100).optional(),
          privateNotes: z.string().max(3000).optional(),
          publicAttributes: z
            .record(z.string().trim().min(1).max(60), z.string().max(500))
            .refine((v) => Object.keys(v).length <= 20)
            .optional(),
          privateAttributes: z
            .record(z.string().trim().min(1).max(60), z.string().max(500))
            .refine((v) => Object.keys(v).length <= 20)
            .optional(),
          tcg: product.shape.tcg,
          itemId: z.string(),
          name: z.string().trim().min(1).max(300),
          description: z.string().max(3000),
          series: z.string().max(300),
          identifier: z.string().max(100),
          askingPriceCents: money,
          priceVisible: z.boolean().optional(),
          excludedFromStockValuation: z.boolean().optional(),
          hiddenFromCatalogue: z.boolean(),
          language: product.shape.language,
          condition: product.shape.condition,
          gradingCompany: product.shape.gradingCompany,
          gradingGrade: z.string().max(32),
          gradingCertificate: z.string().max(100),
        })
        .strict(),
    ],
    [
      '/supplier-receipts',
      'receive',
      z.object({
        ...operation,
        supplier: z.string().trim().min(1).max(200),
        reference: z.string().trim().min(1).max(200),
        occurredAt: date,
        lines: z
          .array(
            z.object({
              itemId: z.string().optional(),
              product,
              quantity: qty,
              unitCostCents: money,
            }),
          )
          .min(1)
          .max(50),
      }),
    ],
    [
      '/stock/open',
      'openDisplay',
      z.object({
        ...operation,
        itemId: z.string(),
        targetId: z.string().optional(),
        product: product.optional(),
        quantity: qty,
        packSize: z.number().int().min(1).max(1000),
        occurredAt: date,
      }),
    ],
    [
      '/stock/donate',
      'donate',
      z.object({
        ...operation,
        itemId: z.string(),
        quantity: qty,
        occurredAt: date,
        recipient: z.string().max(300).optional(),
        reason: z.string().trim().min(1).max(1000),
        note: z.string().max(3000).optional(),
      }),
    ],
    [
      '/stock/reverse',
      'reverse',
      z.object({ ...operation, giftId: z.string().optional(), openingId: z.string().optional() }),
    ],
  ];
  for (const [path, fn, schema] of mutations)
    app.post(path, async (c) => {
      const input = schema.safeParse(await c.req.json());
      if (!input.success) return c.json({ error: 'INVALID_INVENTORY' }, 400);
      const client = new ConvexHttpClient(env.CONVEX_URL);
      client.setAuth(c.get('accessToken'));
      const result = await client.mutation(
        makeFunctionReference<'mutation'>(`inventory:${fn}`),
        input.data,
      );
      return c.json({ result }, 201);
    });
  app.get('/stock/:id/activity', async (c) => {
    const input = z
      .object({
        size: z.coerce.number().int().min(1).max(50).default(25),
        cursor: z.string().max(10000).optional(),
      })
      .safeParse(c.req.query());
    if (!input.success) return c.json({ error: 'INVALID_ACTIVITY_QUERY' }, 400);
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await client.query(makeFunctionReference<'query'>('inventory:activity'), {
        itemId: c.req.param('id'),
        size: input.data.size,
        cursor: input.data.cursor ?? null,
      }),
    );
  });
  app.get('/stock/:id/lots', async (c) => {
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await client.query(makeFunctionReference<'query'>('inventory:detail'), {
        itemId: c.req.param('id'),
      }),
    );
  });
  for (const [path, fn] of [
    ['/inventory/products', 'products'],
    ['/stock-openings', 'openings'],
  ] as const)
    app.get(path, async (c) => {
      const client = new ConvexHttpClient(env.CONVEX_URL);
      client.setAuth(c.get('accessToken'));
      return c.json(
        await client.query(makeFunctionReference<'query'>(`workspaceReads:${fn}`), {
          paginationOpts: { numItems: 25, cursor: c.req.query('cursor') || null },
        }),
      );
    });
  app.get('/stock/:id/open-preview', async (c) => {
    const parsed = z
      .object({
        quantity: z.coerce.number().int().min(1).max(100000),
        packSize: z.coerce.number().int().min(1).max(1000),
        occurredAt: z.coerce.number().int().nonnegative().optional(),
      })
      .safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'INVALID_INVENTORY' }, 400);
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await client.query(makeFunctionReference<'query'>('workspaceReads:openPreview'), {
        itemId: c.req.param('id'),
        ...parsed.data,
      }),
    );
  });
  app.get('/documents', async (c) => {
    const parsed = z
      .object({
        kind: z.enum(['all', 'receipt', 'consignment', 'ticket']).default('all'),
        cursor: z.string().max(10000).optional(),
        search: z.string().max(200).optional(),
        status: z.enum(['all', 'archived', 'signed', 'prepared']).optional(),
        from: z.coerce.number().int().nonnegative().optional(),
        to: z.coerce.number().int().nonnegative().optional(),
      })
      .safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'INVALID_QUERY' }, 400);
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await skipEmptyDocumentPages(
        (cursor) =>
          client.query(makeFunctionReference<'query'>('workspaceReads:documents'), {
            ...parsed.data,
            cursor,
          }) as Promise<DocumentPage>,
        parsed.data.cursor,
        c.req.raw.signal,
      ),
    );
  });
  app.get('/supplier-receipts', async (c) => {
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await client.query(makeFunctionReference<'query'>('inventory:receipts'), {
        paginationOpts: { numItems: 25, cursor: c.req.query('cursor') || null },
      }),
    );
  });
  app.get('/gifts', async (c) => {
    const filters = z
      .object({
        from: z.coerce.number().int().min(0),
        to: z.coerce.number().int().min(0),
        cursor: z.string().optional(),
      })
      .safeParse(c.req.query());
    if (!filters.success) return c.json({ error: 'INVALID_DATE' }, 400);
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await client.query(makeFunctionReference<'query'>('inventory:gifts'), {
        from: filters.data.from,
        to: filters.data.to,
        paginationOpts: { numItems: 50, cursor: filters.data.cursor || null },
      }),
    );
  });
  app.post('/stock/photo', async (c) => {
    const input = z
      .object({ itemId: z.string(), attachmentId: z.string(), action: z.enum(['cover', 'remove']) })
      .safeParse(await c.req.json());
    if (!input.success) return c.json({ error: 'INVALID_ATTACHMENT' }, 400);
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    const result = (await client.mutation(
      makeFunctionReference<'mutation'>('inventory:photo'),
      input.data,
    )) as { objectKey: string; deleteObject?: boolean };
    if (input.data.action === 'remove' && result.deleteObject !== false) {
      await requestR2('DELETE', result.objectKey).catch(() => undefined);
      await requestR2('DELETE', `${result.objectKey}.thumb.webp`).catch(() => undefined);
    }
    return c.json({ ok: true });
  });
}
