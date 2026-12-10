import { OpenAPIHono, z } from '@hono/zod-openapi';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { env } from '../env.js';
const text = z.string().trim().min(1).max(700);
const catalogLanguage = z
  .string()
  .regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/)
  .max(30)
  .refine((value) => value !== 'all');
const base = z.object({
  gameId: z.enum(['pokemon', 'riftbound']).default('pokemon'),
  language: catalogLanguage.default('fr'),
  size: z.coerce.number().int().min(1).max(48).default(24),
  cursor: z.string().max(15000).optional(),
});
export type CatalogQuery = (name: string, args: Record<string, unknown>) => Promise<unknown>;
/** Public catalog endpoint: database only. Never fetch upstream metadata at runtime. */
export function cardCatalogRoutes(
  query: CatalogQuery = async (name, args) =>
    new ConvexHttpClient(env.CONVEX_URL).query(makeFunctionReference<'query'>(name), args),
  measure: (event: { operation: string; status: string; durationMs: number }) => void = () => {},
) {
  const app = new OpenAPIHono();
  function route(
    path: string,
    name: string,
    schema: z.ZodTypeAny,
    extra?: Record<string, unknown>,
  ) {
    app.get('/api/v1/card-catalog' + path, async (c) => {
      const start = Date.now();
      const parsed = schema.safeParse(c.req.query());
      c.header('Cache-Control', 'no-store');
      if (!parsed.success) {
        measure({ operation: name, status: 'invalid', durationMs: Date.now() - start });
        return c.json({ status: 'invalid', error: 'INVALID_CATALOG_QUERY' }, 400);
      }
      try {
        const data = await query(name, { ...parsed.data, ...extra });
        measure({
          operation: name,
          status: (data as any)?.status ?? 'ok',
          durationMs: Date.now() - start,
        });
        return c.json(data as any);
      } catch {
        measure({ operation: name, status: 'unavailable', durationMs: Date.now() - start });
        return c.json(
          { status: 'unavailable', items: [], nextCursor: null, error: 'CATALOG_UNAVAILABLE' },
          503,
        );
      }
    });
  }
  route('/games', 'catalog:games', z.object({}));
  route(
    '/search',
    'catalog:search',
    base.extend({
      query: z.string().max(200).default(''),
      language: z.union([catalogLanguage, z.literal('all')]).default('fr'),
      speciesId: z.coerce.number().int().min(1).max(100000).optional(),
      category: z
        .enum([
          'expansion',
          'special_expansion',
          'promo',
          'deck',
          'box',
          'prize',
          'tie_in',
          'energy',
          'main',
          'supplemental',
        ])
        .optional(),
      setId: text.optional(),
    }),
  );
  route(
    '/series',
    'catalog:browse',
    base.extend({
      seriesId: text.optional(),
      category: z
        .enum([
          'expansion',
          'special_expansion',
          'promo',
          'deck',
          'box',
          'prize',
          'tie_in',
          'energy',
          'main',
          'supplemental',
        ])
        .optional(),
    }),
    { kind: 'series' },
  );
  route(
    '/sets',
    'catalog:browse',
    base.extend({
      seriesId: text.optional(),
      category: z
        .enum([
          'expansion',
          'special_expansion',
          'promo',
          'deck',
          'box',
          'prize',
          'tie_in',
          'energy',
          'main',
          'supplemental',
        ])
        .optional(),
    }),
    { kind: 'set' },
  );
  route(
    '/detail',
    'catalog:detail',
    base.extend({ kind: z.enum(['set', 'card', 'printing']), id: text }),
  );
  route(
    '/resolve',
    'catalog:resolve',
    base
      .pick({ gameId: true, language: true })
      .extend({ provider: z.string().min(1).max(100), externalId: z.string().min(1).max(1500) }),
  );
  route(
    '/market-links',
    'catalogLinks:marketLinks',
    base.pick({ gameId: true, language: true }).extend({
      provider: z.enum(['catalog', 'cardcorpus']),
      cardId: text,
      setId: text.optional(),
      variantId: text.optional(),
      printingId: text.optional(),
    }),
  );
  route(
    '/stock',
    'catalogLinks:stock',
    base.pick({ size: true, cursor: true }).extend({ cardId: text, printingId: text.optional() }),
  );
  return app;
}
