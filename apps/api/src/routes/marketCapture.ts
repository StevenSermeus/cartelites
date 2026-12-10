import { createHash, randomBytes } from 'node:crypto';
import { OpenAPIHono, z } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { authMiddleware, type Variables } from '../auth/middleware.js';
import type { ConvexAccountRepository } from '../db/accountRepository.js';
import { env } from '../env.js';
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^\x00-\x1f]*$/);
const minor = z.number().int().min(0).max(1000000000);
const offer = z
  .object({
    listingId: z.string().regex(/^\d{1,30}$/),
    priceMinor: minor,
    currency: z.enum(['EUR', 'GBP', 'USD', 'CHF']),
    quantity: z.number().int().min(1).max(1000000).nullable(),
    condition: text(100).nullable(),
    language: text(100).nullable(),
    shippingMinor: minor.nullable(),
    seller: text(100).nullable(),
  })
  .strict();
export const marketCaptureSchema = z
  .object({
    requestId: text(100),
    productUrl: z.string().url().max(1000),
    productName: text(300),
    externalProductId: z
      .string()
      .regex(/^\d{1,20}$/)
      .nullable(),
    observedAt: z.number().int().nonnegative(),
    parserVersion: z
      .string()
      .regex(/^cardmarket-dom\/\d+\.\d+\.\d+$/)
      .max(80),
    page: z.number().int().min(1).max(10000),
    hasNextPage: z.boolean().nullable(),
    coverage: z.enum(['visible-page', 'partial-page']),
    filters: z
      .array(
        z
          .object({
            name: text(80),
            value: z
              .string()
              .max(200)
              .regex(/^[^\x00-\x1f]*$/),
          })
          .strict(),
      )
      .max(30),
    rowsSeen: z.number().int().min(0).max(10000),
    rowsSkipped: z.number().int().min(0).max(10000),
    offers: z.array(offer).max(100),
  })
  .strict()
  .superRefine((c, ctx) => {
    let url: URL;
    try {
      url = new URL(c.productUrl);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid product URL' });
      return;
    }
    if (
      url.origin !== 'https://www.cardmarket.com' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/[a-z]{2}\/[A-Za-z][A-Za-z0-9]*\/Products\/(Singles|Cards)\/[^/]+\/[^/]+\/?$/.test(
        url.pathname,
      ) ||
      /%2f|%5c/i.test(url.pathname) ||
      c.rowsSeen !== c.rowsSkipped + c.offers.length ||
      (c.rowsSkipped > 0 && c.coverage !== 'partial-page') ||
      new Set(c.offers.map((o) => o.listingId)).size !== c.offers.length
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid page coverage, product or duplicate offer',
      });
  });
type Service = (
  operation: 'issue' | 'revoke' | 'ingest' | 'list' | 'remove',
  payload: Record<string, unknown>,
) => Promise<unknown>;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export function marketCaptureRoutes(
  repo: ConvexAccountRepository,
  call?: Service,
  measure: (event: { operation: string; status: number; durationMs: number }) => void = () => {},
) {
  const app = new OpenAPIHono<{ Variables: Variables }>();
  app.use('/market-capture/*', async (c, next) => {
    const started = Date.now();
    try {
      await next();
    } finally {
      measure({
        operation: c.req.path.endsWith('/observations')
          ? 'ingest'
          : c.req.path.endsWith('/revoke')
            ? 'revoke'
            : 'credential',
        status: c.res.status,
        durationMs: Date.now() - started,
      });
    }
  });
  const service: Service =
    call ??
    ((operation, payload) =>
      new ConvexHttpClient(env.CONVEX_URL).action(
        makeFunctionReference<'action'>('marketCaptureService:execute'),
        { secret: env.CONVEX_AUTH_SECRET, operation, payload },
      ));
  app.use(
    '/market-capture/*',
    bodyLimit({
      maxSize: 128 * 1024,
      onError: (c) => c.json({ error: 'MARKET_CAPTURE_TOO_LARGE' }, 413),
    }),
  );
  app.use('/market-capture/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  app.use('/market-capture/credentials', authMiddleware(repo));
  app.use('/market-capture/credentials/*', authMiddleware(repo));
  app.post('/market-capture/credentials', async (c) => {
    const parsed = z
      .object({ label: text(80), days: z.number().int().min(1).max(90).nullable().default(30) })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'INVALID_MARKET_CREDENTIAL' }, 400);
    const token = `mcap_${randomBytes(32).toString('base64url')}`,
      expiresAt = parsed.data.days === null ? null : Date.now() + parsed.data.days * 86400000;
    try {
      const credentialId = await service('issue', {
        actor: c.get('ownerId'),
        label: parsed.data.label,
        tokenHash: hash(token),
        expiresAt,
      });
      return c.json({ credentialId, token, expiresAt, scope: 'market:capture' }, 201);
    } catch {
      return c.json({ error: 'MARKET_CREDENTIAL_UNAVAILABLE' }, 503);
    }
  });
  app.get('/market-capture/credentials', async (c) => {
    const parsed = z
      .object({
        cursor: z.string().max(4096).optional(),
        limit: z.coerce.number().int().min(1).max(50).default(25),
      })
      .strict()
      .safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'INVALID_MARKET_CREDENTIAL' }, 400);
    try {
      return c.json(
        (await service('list', {
          actor: c.get('ownerId'),
          cursor: parsed.data.cursor || null,
          limit: parsed.data.limit,
        })) as object,
      );
    } catch {
      return c.json({ error: 'MARKET_CREDENTIAL_UNAVAILABLE' }, 503);
    }
  });
  app.delete('/market-capture/credentials/:id', async (c) => {
    try {
      return c.json(
        (await service('remove', {
          actor: c.get('ownerId'),
          credentialId: c.req.param('id'),
        })) as object,
      );
    } catch {
      return c.json({ error: 'MARKET_CREDENTIAL_NOT_FOUND' }, 404);
    }
  });
  app.post('/market-capture/credentials/:id/revoke', async (c) => {
    try {
      return c.json(
        (await service('revoke', {
          actor: c.get('ownerId'),
          credentialId: c.req.param('id'),
        })) as object,
      );
    } catch {
      return c.json({ error: 'MARKET_CREDENTIAL_NOT_FOUND' }, 404);
    }
  });
  app.post('/market-capture/observations', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer (mcap_[A-Za-z0-9_-]{43})$/)?.[1];
    if (!token) return c.json({ error: 'INVALID_MARKET_CREDENTIAL' }, 401);
    const parsed = marketCaptureSchema.safeParse(await c.req.json().catch(() => null));
    if (
      !parsed.success ||
      parsed.data.observedAt < Date.now() - 7 * 86400000 ||
      parsed.data.observedAt > Date.now() + 300000
    )
      return c.json({ error: 'INVALID_MARKET_CAPTURE' }, 400);
    try {
      return c.json(
        (await service('ingest', { tokenHash: hash(token), capture: parsed.data })) as object,
      );
    } catch (error) {
      const message = String(error);
      const code = [
        'INVALID_MARKET_CREDENTIAL',
        'INVALID_MARKET_CAPTURE',
        'MARKET_RETRY_CONFLICT',
        'MARKET_RATE_LIMIT',
        'MARKET_PRODUCT_CONFLICT',
        'MARKET_LISTING_CONFLICT',
      ].find((code) => message.includes(code));
      if (code === 'INVALID_MARKET_CREDENTIAL') return c.json({ error: code }, 401);
      if (code === 'INVALID_MARKET_CAPTURE') return c.json({ error: code }, 400);
      if (code === 'MARKET_RATE_LIMIT') {
        c.header('Retry-After', '60');
        return c.json({ error: code }, 429);
      }
      if (code) return c.json({ error: code }, 409);
      return c.json({ error: 'MARKET_CAPTURE_UNAVAILABLE' }, 503);
    }
  });
  return app;
}
