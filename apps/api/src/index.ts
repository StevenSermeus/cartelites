import { cardCatalogRoutes } from './routes/cardCatalog.js';
import { marketCaptureRoutes } from './routes/marketCapture.js';
import { assertBackendModel } from './db/backendModel.js';
import { publicConfigRoutes } from './routes/publicConfig.js';
import { receiptRoutes } from './routes/receipts.js';
import { serve } from '@hono/node-server';
import { OpenAPIHono } from '@hono/zod-openapi';
import { cors } from 'hono/cors';
import { jwks } from './auth/tokens.js';
import { ConvexAccountRepository } from './db/accountRepository.js';
import { env } from './env.js';
import { attachmentRoutes } from './routes/attachments.js';
import { scannerPackRoutes } from './routes/scannerPacks.js';
import { authRoutes } from './routes/auth.js';
import { catalogueRoutes } from './routes/catalogue.js';
import { publicCardRoutes } from './routes/publicCard.js';
import { operationRoutes } from './routes/operations.js';
import { marketPriceRoutes } from './routes/marketPrices.js';
import { cardmarketSettingsRoutes } from './routes/cardmarketSettings.js';

const repo = new ConvexAccountRepository();
const app = new OpenAPIHono();
app.use(
  '/api/*',
  cors({
    origin: env.WEB_ORIGIN,
    credentials: true,
    allowHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Client-Platform',
      'X-Session-Activity',
      'X-Market-Research',
      'X-Expected-Account-ID',
    ],
    exposeHeaders: ['X-CSRF-Token', 'X-Access-Token'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
  }),
);
app.route('/', publicConfigRoutes());
app.get('/.well-known/jwks.json', async (c) => c.json(await jwks()));
app.get('/api/v1/instance', (c) =>
  c.json({
    service: 'tcg-marge-api',
    apiVersion: 1,
    imageUploadFormats: ['image/jpeg', 'image/png', 'image/webp'],
    convexUrl: env.CONVEX_URL,
    publicSiteUrl: env.PUBLIC_SITE_URL ?? env.WEB_ORIGIN,
  }),
);
app.route('/api/v1/auth', authRoutes(repo));
app.route('/', catalogueRoutes());
app.route(
  '/',
  cardCatalogRoutes(undefined, (event) =>
    console.info(JSON.stringify({ kind: 'catalog-query', ...event })),
  ),
);
app.route(
  '/api/v1',
  marketCaptureRoutes(repo, undefined, (event) =>
    console.info(JSON.stringify({ kind: 'market-capture', ...event })),
  ),
);
app.route('/', publicCardRoutes());
app.route('/api/v1/receipts', receiptRoutes(repo));
app.route('/api/v1', marketPriceRoutes(repo));
app.route('/api/v1', cardmarketSettingsRoutes(repo));
app.route('/api/v1', attachmentRoutes(repo));
app.route('/api/v1', scannerPackRoutes(repo));
app.route('/api/v1', operationRoutes(repo));
app.doc('/openapi.json', {
  openapi: '3.0.0',
  info: { title: 'TVA sur marge API', version: '1.0.0' },
});
app.get('/health', (c) => c.json({ status: 'ok' }));
await assertBackendModel(env.DATA_MODEL, env.CONVEX_URL);
serve({ fetch: app.fetch, port: env.PORT });
