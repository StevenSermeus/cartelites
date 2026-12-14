import { query as baseQuery, internalQuery as baseInternalQuery } from './_generated/server';
export type { QueryCtx } from './_generated/server';

/** A query sees an immutable snapshot. Share in-flight document reads only within
 * that execution, including concurrent hydration of cards from the same basket.
 * Do not use this wrapper for mutations: their reads must see subsequent writes.
 */
function cachedDefinition(definition: any) {
  return {
    ...definition,
    handler: async (ctx: any, args: any) => {
      const documents = new Map<string, Promise<unknown>>();
      const db = new Proxy(ctx.db, {
        get(target, key) {
          if (key === 'get') return (id: string) => {
            let document = documents.get(id);
            if (!document) {
              document = target.get(id);
              documents.set(id, document!);
            }
            return document;
          };
          const value = target[key];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      return definition.handler({ ...ctx, db }, args);
    },
  };
}
export const query = ((definition: any) => baseQuery(cachedDefinition(definition))) as typeof baseQuery;
export const internalQuery = ((definition: any) => baseInternalQuery(cachedDefinition(definition))) as typeof baseInternalQuery;
