import { OpenAPIHono } from '@hono/zod-openapi';
import { authMiddleware, type Variables } from '../auth/middleware.js';
import type { ConvexAccountRepository } from '../db/accountRepository.js';
import { env } from '../env.js';
import { presignR2Get } from '../storage/r2Signing.js';
import { scannerPackDelivery, scannerPublicObjectUrl } from '../storage/scannerPacks.js';

/** Authenticates once; signed read-only R2 URLs keep large downloads off the API process. */
export function scannerPackRoutes(repo: ConvexAccountRepository) {
  const app = new OpenAPIHono<{ Variables: Variables }>();
  app.use('/scanner/packs/*', authMiddleware(repo));
  app.get('/scanner/packs/latest', async c => {
    c.header('Cache-Control', 'private, no-store');
    try {
      if (!env.SCANNER_PACK_PUBLIC_BASE_URL && !env.SCANNER_R2_BUCKET) return c.json({ error: 'SCANNER_PACK_NOT_CONFIGURED' }, 503);
      const delivery = await scannerPackDelivery({
        read: key => env.SCANNER_PACK_PUBLIC_BASE_URL
          ? fetch(scannerPublicObjectUrl(env.SCANNER_PACK_PUBLIC_BASE_URL, key))
          : fetch(presignR2Get({
            endpoint: env.SCANNER_R2_ENDPOINT ?? env.R2_ENDPOINT, bucket: env.SCANNER_R2_BUCKET!,
            accessKeyId: env.SCANNER_R2_ACCESS_KEY_ID ?? env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.SCANNER_R2_SECRET_ACCESS_KEY ?? env.R2_SECRET_ACCESS_KEY,
          }, key)),
        presign: (key, expiry, now) => env.SCANNER_PACK_PUBLIC_BASE_URL
          ? scannerPublicObjectUrl(env.SCANNER_PACK_PUBLIC_BASE_URL, key)
          : presignR2Get({
            endpoint: env.SCANNER_R2_ENDPOINT ?? env.R2_ENDPOINT, bucket: env.SCANNER_R2_BUCKET!,
            accessKeyId: env.SCANNER_R2_ACCESS_KEY_ID ?? env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.SCANNER_R2_SECRET_ACCESS_KEY ?? env.R2_SECRET_ACCESS_KEY,
          }, key, expiry, now),
      });
      return delivery ? c.json(delivery) : c.json({ error: 'SCANNER_PACK_NOT_PUBLISHED' }, 404);
    } catch {
      // Do not leak credentials, signed URLs or storage error bodies into responses/logs.
      return c.json({ error: 'SCANNER_PACK_UNAVAILABLE' }, 503);
    }
  });
  return app;
}
