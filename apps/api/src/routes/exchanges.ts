import { CatalogueReferenceSchema } from './catalogueReference.js';
import { exchangeSignedPdf } from './receipts.js';
import { z, type OpenAPIHono } from '@hono/zod-openapi';
import { ConvexHttpClient } from 'convex/browser';
import { ConvexError } from 'convex/values';
import { makeFunctionReference } from 'convex/server';
import type { Variables } from '../auth/middleware.js';
import { env } from '../env.js';
import { receiptIdentity } from '../receiptIdentity.js';
import { createExchangeReceiptPdf } from '../receipts/exchangeReceipt.js';
import type { ExchangeReceipt } from '../receipts/exchangeReceipt.js';
const representative = z.object({
  name: z.string().trim().min(1).max(200),
  capacity: z.string().trim().min(1).max(200),
});
const cents = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const line = z.object({
  tcg: z.enum(['pokemon', 'riftbound', 'other']).optional(),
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
  catalogueReference: CatalogueReferenceSchema.optional(),
  catalogueImageUrl: z.string().url().optional(),
  name: z.string().trim().min(1).max(300),
  quantity: z.number().int().min(1).max(100000),
  valueCents: cents,
  itemId: z.string().min(1).optional(),
  productType: z.enum(['card', 'sealed', 'other']).optional(),
  series: z.string().max(300).optional(),
  identifier: z.string().max(100).optional(),
  vatRegime: z.enum(['margin', 'other']).optional(),
  taxRateBps: z.number().int().min(0).max(10000).optional(),
  askingPriceCents: cents.optional(),
  estimatedValueCents: cents.optional(),
  discountPercent: z.number().min(0).max(99.99).optional(),
});
export const exchangeInput = z.object({
  representative: representative.optional(),
  operationId: z.string().uuid(),
  sellerId: z.string().min(1),
  occurredAt: z.number().int().nonnegative(),
  outgoing: z.array(line).min(1).max(100),
  incoming: z.array(line).min(1).max(100),
  direction: z.enum(['none', 'received', 'paid']),
  cashCents: cents,
  bankCents: cents,
});
export function registerExchangeRoutes(app: OpenAPIHono<{ Variables: Variables }>) {
  app.post('/exchanges', async (c) => {
    const parsed = exchangeInput.safeParse(await c.req.json());
    if (!parsed.success)
      return c.json(
        { error: 'INVALID_EXCHANGE', message: 'Vérifiez les informations de l’échange.' },
        422,
      );
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    try {
      const id = await client.mutation(
        makeFunctionReference<'mutation'>('exchanges:create'),
        parsed.data,
      );
      return c.json({ id }, 201);
    } catch (e) {
      if (
        e instanceof ConvexError &&
        typeof e.data === 'object' &&
        e.data?.code === 'INVALID_EXCHANGE'
      )
        return c.json({ error: 'INVALID_EXCHANGE', message: String(e.data.message) }, 422);
      throw e;
    }
  });
  app.patch('/exchanges/:id/representative', async (c) => {
    const parsed = representative.safeParse(await c.req.json());
    if (!parsed.success)
      return c.json(
        { error: 'INVALID_EXCHANGE', message: 'Nom et fonction du représentant obligatoires.' },
        422,
      );
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    try {
      const id = await client.mutation(
        makeFunctionReference<'mutation'>('exchanges:updateRepresentative'),
        { id: c.req.param('id'), representative: parsed.data },
      );
      return c.json({ id });
    } catch (e) {
      if (
        e instanceof ConvexError &&
        typeof e.data === 'object' &&
        e.data?.code === 'INVALID_EXCHANGE'
      )
        return c.json({ error: 'INVALID_EXCHANGE', message: String(e.data.message) }, 422);
      throw e;
    }
  });
  app.get('/exchanges', async (c) => {
    const parsed = z
      .object({
        cursor: z.string().optional(),
        size: z.coerce.number().int().min(1).max(50).default(20),
      })
      .safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'INVALID_PAGINATION' }, 400);
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    const result = await client.query(makeFunctionReference<'query'>('exchanges:list'), {
      paginationOpts: { cursor: parsed.data.cursor ?? null, numItems: parsed.data.size },
    });
    return c.json({
      items: result.page,
      nextCursor: result.isDone ? null : result.continueCursor,
      isDone: result.isDone,
    });
  });
  app.get('/exchanges/:id/pdf', async (c) => {
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    const exchange = (await client.query(makeFunctionReference<'query'>('exchanges:get'), {
      id: c.req.param('id'),
    })) as ExchangeReceipt & { signedReceiptId?: string };
    if (exchange.signedReceiptId)
      return c.json(await exchangeSignedPdf(exchange.signedReceiptId, c.get('ownerId')));
    const pdf = createExchangeReceiptPdf(exchange, receiptIdentity);
    c.header('Cache-Control', 'private, no-store');
    return c.json({
      filename: `${exchange.reference}.pdf`,
      pdfBase64: Buffer.from(pdf, 'ascii').toString('base64'),
    });
  });
  app.get('/exchanges/:id', async (c) => {
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(c.get('accessToken'));
    return c.json(
      await client.query(makeFunctionReference<'query'>('exchanges:get'), {
        id: c.req.param('id'),
      }),
    );
  });
}
