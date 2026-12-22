import { OpenAPIHono, z } from '@hono/zod-openapi';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { authMiddleware, type Variables } from '../auth/middleware.js';
import type { ConvexAccountRepository } from '../db/accountRepository.js';
import { env } from '../env.js';
import type { CredentialsSnapshot } from '../marketPrices/cardmarketCredentials.js';
import {
  buildEncryptedAccountUpdate,
  safeCardmarketDiagnostic,
} from '../marketPrices/cardmarketSettingsHelpers.js';

const execute = makeFunctionReference<'action'>('cardmarketRefreshService:execute');
type Service = (operation: string, payload?: Record<string, unknown>) => Promise<any>;
const defaultService: Service = (operation, payload = {}) => {
  if (!env.CARDMARKET_WORKER_SERVICE_SECRET) throw new Error('CARDMARKET_SERVICE_UNAVAILABLE');
  return new ConvexHttpClient(env.CONVEX_URL).action(execute, {
    secret: env.CARDMARKET_WORKER_SERVICE_SECRET,
    operation,
    payload,
  });
};
const accountInput = z
  .object({
    accountId: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    username: z.string().trim().max(200).optional(),
    password: z.string().max(4096).optional(),
  })
  .strict();
const credentialsUpdate = z
  .object({
    expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    accounts: z.array(accountInput).max(2),
  })
  .strict();
const configUpdate = z
  .object({
    requestIntervalMs: z.number().int().min(1000).max(300000).optional(),
    schedulingMode: z.enum(['balanced', 'convention']).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const diagnosticStart = z
  .object({
    mode: z.enum(['anonymous', 'authenticated']),
    sampleCount: z.number().int().min(1).max(20).optional(),
  })
  .strict();
export function cardmarketSettingsRoutes(
  repo: ConvexAccountRepository,
  call: Service = defaultService,
) {
  const app = new OpenAPIHono<{ Variables: Variables }>();
  const privateResponse = async (c: any, next: () => Promise<void>) => {
    c.header('Cache-Control', 'private, no-store');
    await next();
  };
  app.use('/cardmarket-settings', privateResponse);
  app.use('/cardmarket-settings/*', privateResponse);
  app.use('/cardmarket-settings', authMiddleware(repo));
  app.use('/cardmarket-settings/*', authMiddleware(repo));
  app.get('/cardmarket-settings', async (c) => {
    try {
      const [config, credentials, diagnostic] = await Promise.all([
        call('configGet'),
        call('credentialsGet'),
        call('diagnosticGet'),
      ]);
      const snapshot = credentials as CredentialsSnapshot;
      return c.json({
        config,
        credentials: {
          revision: snapshot.revision,
          accounts: snapshot.accounts.map(({ accountId, keyId, version }) => ({
            accountId,
            keyId,
            version,
          })),
        },
        diagnostic: safeCardmarketDiagnostic(diagnostic),
      });
    } catch {
      return c.json({ error: 'CARDMARKET_SETTINGS_UNAVAILABLE' }, 503);
    }
  });
  app.patch('/cardmarket-settings/config', async (c) => {
    const parsed = configUpdate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'INVALID_CARDMARKET_CONFIG' }, 400);
    try {
      return c.json(await call('configSet', parsed.data));
    } catch (error) {
      return /INVALID_CONFIG/.test(String(error))
        ? c.json({ error: 'INVALID_CARDMARKET_CONFIG' }, 400)
        : c.json({ error: 'CARDMARKET_SETTINGS_UNAVAILABLE' }, 503);
    }
  });
  app.put('/cardmarket-settings/accounts', async (c) => {
    const parsed = credentialsUpdate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'INVALID_CARDMARKET_ACCOUNTS' }, 400);
    try {
      const current = (await call('credentialsGet')) as CredentialsSnapshot;
      if (current.revision !== parsed.data.expectedRevision)
        return c.json({ error: 'CARDMARKET_CREDENTIALS_CONFLICT' }, 409);
      let next;
      try {
        next = buildEncryptedAccountUpdate(
          parsed.data.accounts,
          current,
          env.CARDMARKET_CREDENTIALS_KEY,
        );
      } catch (error) {
        if (/credential_key_missing/.test(String(error)))
          return c.json({ error: 'CARDMARKET_CREDENTIALS_KEY_MISSING' }, 503);
        if (/credential_accounts_duplicate/.test(String(error)))
          return c.json({ error: 'CARDMARKET_DUPLICATE_ACCOUNT' }, 400);
        return c.json({ error: 'CARDMARKET_ACCOUNT_USERNAME_AND_PASSWORD_REQUIRED' }, 400);
      }
      const result = await call('credentialsSet', {
        expectedRevision: parsed.data.expectedRevision,
        accounts: next,
      });
      return c.json({ revision: result.revision, accountCount: next.length });
    } catch (error) {
      if (/CREDENTIALS_REVISION_CONFLICT/.test(String(error)))
        return c.json({ error: 'CARDMARKET_CREDENTIALS_CONFLICT' }, 409);
      if (/credential_/.test(String(error)))
        return c.json({ error: 'INVALID_CARDMARKET_ACCOUNTS' }, 400);
      return c.json({ error: 'CARDMARKET_SETTINGS_UNAVAILABLE' }, 503);
    }
  });
  app.post('/cardmarket-settings/diagnostic', async (c) => {
    const parsed = diagnosticStart.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'INVALID_CARDMARKET_DIAGNOSTIC' }, 400);
    try {
      return c.json(safeCardmarketDiagnostic(await call('diagnosticStart', parsed.data)), 202);
    } catch {
      return c.json({ error: 'CARDMARKET_DIAGNOSTIC_UNAVAILABLE' }, 503);
    }
  });
  return app;
}
