/** One normalized field for Convex's native full-text index. No private notes. */
export const stockSearchFields = [
  '_id',
  'publicId',
  'name',
  'series',
  'identifier',
  'serialNumber',
  'gradingCertificate',
] as const;
export function normalizeStockSearch(value: string) {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
export function stockSearchText(item: Record<string, unknown>) {
  return normalizeStockSearch(stockSearchFields.map((field) => item[field] ?? '').join(' '));
}
/** Maintain the derived field atomically on stock writes made through this wrapper.
 * Wrapping the database also covers helpers called from a mutation. */
export function withStockSearch(definition: any) {
  return {
    ...definition,
    handler: async (ctx: any, args: any) => {
      const db = new Proxy(ctx.db, {
        get(target, key) {
          if (key === 'insert')
            return async (table: string, value: any) => {
              if (table !== 'items') return target.insert(table, value);
              const id = await target.insert(table, {
                ...value,
                stockSearchText: stockSearchText(value),
              });
              await target.patch(id, { stockSearchText: stockSearchText({ ...value, _id: id }) });
              return id;
            };
          if (key === 'patch' || key === 'replace')
            return async (id: string, value: any) => {
              if (
                target.normalizeId('items', id) &&
                (key === 'replace' ||
                  stockSearchFields.some((field) => Object.hasOwn(value, field)))
              ) {
                const item = key === 'replace' ? value : { ...(await target.get(id)), ...value };
                return target[key](id, {
                  ...value,
                  stockSearchText: stockSearchText({ ...item, _id: id }),
                });
              }
              return target[key](id, value);
            };
          const value = target[key];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      return definition.handler({ ...ctx, db }, args);
    },
  };
}
