import { z, type OpenAPIHono } from '@hono/zod-openapi';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import type { Variables } from '../auth/middleware.js';
import { env } from '../env.js';
const day = z.string().date();
const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const settings = z.object({
  day,
  openingCents: money,
  addedCents: money,
  removedCents: money,
  countedCents: money.nullable(),
  cashCount: z
    .array(z.object({ denominationCents: money, quantity: money }))
    .max(15)
    .nullable()
    .optional(),
  revision: money,
});
const payment = z.object({
  purchaseId: z.string().min(1).max(100),
  day,
  cashCents: money,
  bankCents: money,
  expectedTotalCents: money,
  revision: money,
});
export function registerCashbookRoutes(app: OpenAPIHono<{ Variables: Variables }>) {
  const clientFor = (token: string) => {
    const client = new ConvexHttpClient(env.CONVEX_URL);
    client.setAuth(token);
    return client;
  };
  for (const action of ['add', 'cancel', 'save'] as const) {
    app.post(`/dashboard/finance/${action}`, async (c) => {
      const money = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
      const schemas = {
        add: z.object({
          operationId: z.string().min(1).max(100),
          kind: z.enum(['opening', 'contribution', 'withdrawal', 'expense']),
          amountCents: money,
          day: z.string().date(),
          note: z.string().max(300),
        }),
        cancel: z.object({ id: z.string().min(1).max(100) }),
        save: z.object({
          reserveCents: money,
          commitmentsCents: money,
          discountPercent: z.number().min(0).max(100),
          feesPercent: z.number().min(0).max(100),
          revision: money,
        }),
      };
      const parsed = schemas[action].safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'Vérifiez les montants et la date.' }, 400);
      try {
        return c.json(
          await clientFor(c.get('accessToken')).mutation(
            makeFunctionReference<'mutation'>(`dashboardFinance:${action}`),
            parsed.data,
          ),
        );
      } catch (error) {
        if (/CONFLICT|OPENING_EXISTS/.test(String(error)))
          return c.json(
            { error: 'Les données ont changé ou le capital initial existe déjà. Actualisez.' },
            409,
          );
        if (/INVALID_|NOT_FOUND/.test(String(error)))
          return c.json({ error: 'Données invalides.' }, 400);
        throw error;
      }
    });
  }
  app.get('/cashbook', async (c) => {
    const parsed = z.object({ day }).safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: 'Date invalide.' }, 400);
    return c.json(
      await clientFor(c.get('accessToken')).query(
        makeFunctionReference<'query'>('cashbook:day'),
        parsed.data,
      ),
    );
  });
  for (const [path, schema, name] of [
    ['/cashbook/day', settings, 'saveDay'],
    ['/cashbook/purchase', payment, 'savePurchase'],
  ] as const) {
    app.post(path, async (c) => {
      const parsed = schema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'Vérifiez la date et les montants.' }, 400);
      try {
        return c.json(
          await clientFor(c.get('accessToken')).mutation(
            makeFunctionReference<'mutation'>(`cashbook:${name}`),
            parsed.data,
          ),
        );
      } catch (error) {
        if (/CASHBOOK_CONFLICT|CASHBOOK_PURCHASE_CHANGED/.test(String(error)))
          return c.json({ error: 'Les données ont changé. Actualisez avant de réessayer.' }, 409);
        if (
          /CASHBOOK_COUNT_MISMATCH|CASHBOOK_INVALID_CASH_COUNT|CASHBOOK_AMOUNT_OVERFLOW/.test(
            String(error),
          )
        )
          return c.json(
            { error: 'Vérifiez les quantités de billets et pièces et le total compté.' },
            400,
          );
        if (/CASHBOOK_/.test(String(error)))
          return c.json(
            { error: 'Le paiement doit correspondre au montant du rachat actif.' },
            400,
          );
        throw error;
      }
    });
  }
}
