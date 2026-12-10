'use node';
import { createHash, timingSafeEqual } from 'node:crypto';
import { v } from 'convex/values';
import { makeFunctionReference } from 'convex/server';
import { action } from './_generated/server';
export const execute = action({
  args: {
    secret: v.string(),
    operation: v.union(
      v.literal('issue'),
      v.literal('revoke'),
      v.literal('ingest'),
      v.literal('list'),
      v.literal('remove'),
    ),
    payload: v.any(),
  },
  handler: async (ctx, args): Promise<unknown> => {
    const expected = Buffer.from(process.env.CONVEX_AUTH_SECRET ?? ''),
      received = Buffer.from(args.secret);
    if (
      !expected.length ||
      expected.length !== received.length ||
      !timingSafeEqual(expected, received)
    )
      throw new Error('UNAUTHORIZED_SERVICE');
    const payload =
      args.operation === 'ingest'
        ? {
            ...args.payload,
            digest: createHash('sha256').update(JSON.stringify(args.payload.capture)).digest('hex'),
          }
        : args.payload;
    return ctx.runMutation(
      makeFunctionReference<'mutation'>(`marketCapture:${args.operation}`),
      payload,
    );
  },
});
