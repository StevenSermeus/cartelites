import { z, type OpenAPIHono } from '@hono/zod-openapi';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import type { Variables } from '../auth/middleware.js';
import { env } from '../env.js';
import { isPublicId } from '../generated/cardLabels.js';

const operationId = z.string().uuid();
const itemIds = z.array(z.string().min(1).max(100)).min(1).max(500).refine(ids => new Set(ids).size === ids.length);

export function registerLabelRoutes(app: OpenAPIHono<{ Variables: Variables }>) {
  const client = (accessToken: string) => { const value = new ConvexHttpClient(env.CONVEX_URL); value.setAuth(accessToken); return value; };
  app.post('/labels/public-ids', async c =>
    c.json(await client(c.get('accessToken')).mutation(makeFunctionReference<'mutation'>('labels:assignPublicIds'), {})));
  app.post('/labels/share', async c => {
    const input = z.object({ itemId: z.string().min(1).max(100) }).safeParse(await c.req.json());
    if (!input.success) return c.json({ error: 'INVALID_ITEM' }, 400);
    return c.json(await client(c.get('accessToken')).mutation(makeFunctionReference<'mutation'>('labels:share'), input.data));
  });
  app.post('/labels/prepare', async c => {
    const input = z.discriminatedUnion('mode', [
      z.object({ operationId, mode: z.enum(['toPrint', 'toReprint']) }).strict(),
      z.object({ operationId, mode: z.literal('items'), itemIds }).strict(),
    ]).safeParse(await c.req.json());
    if (!input.success) return c.json({ error: 'INVALID_LABEL_SELECTION' }, 400);
    return c.json(await client(c.get('accessToken')).mutation(makeFunctionReference<'mutation'>('labels:prepare'), input.data));
  });
  app.post('/labels/confirm', async c => {
    const input = z.object({ operationId, jobId: z.string().min(1).max(100), itemIds }).strict().safeParse(await c.req.json());
    if (!input.success) return c.json({ error: 'INVALID_LABEL_SELECTION' }, 400);
    return c.json(await client(c.get('accessToken')).mutation(makeFunctionReference<'mutation'>('labels:confirm'), input.data));
  });
  app.get('/labels/scan/:publicId', async c => {
    const publicId = c.req.param('publicId').toLowerCase();
    if (!isPublicId(publicId)) return c.json({ error: 'LABEL_NOT_FOUND' }, 404);
    const result = await client(c.get('accessToken')).query(makeFunctionReference<'query'>('labels:scan'), { publicId });
    return result ? c.json(result) : c.json({ error: 'LABEL_NOT_FOUND' }, 404);
  });
}
