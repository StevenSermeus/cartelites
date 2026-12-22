import { z } from 'zod';

const optionalScannerValue = (value: z.ZodString) =>
  z.preprocess(input => input === '' ? undefined : input, value.optional());

const schema = z.object({
  DATA_MODEL: z.enum(['legacy', 'canonical']).default('legacy'),
  PORT: z.coerce.number().int().positive().default(3001),
  CONVEX_URL: z.string().url(),
  CONVEX_AUTH_SECRET: z.string().min(32),
  CARDMARKET_API_SERVICE_SECRET: z.string().default(''),
  CARDMARKET_WORKER_SERVICE_SECRET: z.string().default(''),
  CARDMARKET_CREDENTIALS_KEY: z.string().default(''),
  CARDMARKET_PROXY_SERVER: optionalScannerValue(z.string().url()),
  CARDMARKET_PROXY_USERNAME: optionalScannerValue(z.string().min(1)),
  CARDMARKET_PROXY_PASSWORD: optionalScannerValue(z.string().min(1)),
  R2_ENDPOINT: z.string().url(),
  R2_BUCKET: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  // Scanner assets live in a separate bucket; existing private business files are unchanged.
  SCANNER_R2_ENDPOINT: optionalScannerValue(z.string().url()),
  SCANNER_R2_BUCKET: optionalScannerValue(z.string().min(1)),
  SCANNER_R2_ACCESS_KEY_ID: optionalScannerValue(z.string().min(1)),
  SCANNER_R2_SECRET_ACCESS_KEY: optionalScannerValue(z.string().min(1)),
  SCANNER_PACK_PUBLIC_BASE_URL: optionalScannerValue(z.string().url()),
  ATTACHMENT_MAX_BYTES: z.coerce.number().int().positive().default(10485760),
  IMAGE_CACHE_MAX_BYTES: z.coerce.number().int().nonnegative().default(67108864),
  IMAGE_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  BREVO_API_KEY: z.string().trim().default(''),
  BREVO_FROM_EMAIL: z.union([z.string().email(), z.literal('')]).default(''),
  BREVO_FROM_NAME: z.string().trim().max(70).default(''),
  JWT_ISSUER: z.string().url(),
  JWT_AUDIENCE: z.string().min(1),
  JWT_PRIVATE_KEY_PEM: z.string().min(1),
  JWT_PUBLIC_KEY_PEM: z.string().min(1),
  JWT_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  SESSION_REFRESH_INTERVAL_SECONDS: z.coerce.number().int().positive().default(900),
  WEB_ORIGIN: z.string().url(),
  // Public site used in shared links and label QR codes; defaults to WEB_ORIGIN.
  PUBLIC_SITE_URL: z.string().url().optional(),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
}).refine(value => value.SESSION_REFRESH_INTERVAL_SECONDS < value.JWT_TTL_SECONDS, {
  path: ['SESSION_REFRESH_INTERVAL_SECONDS'],
  message: 'Session refresh interval must be shorter than JWT_TTL_SECONDS',
});
export const env = schema.parse(process.env);
