type Entry = { cursors: (string | undefined)[]; savedAt: number };
/** Session-scoped cursor history only; results are always fetched again. */
export class PageNavigationStore {
  private scopes = new WeakMap<object, Map<string, Entry>>();
  get(scope: object, key: string, now = Date.now()) {
    const entry = this.scopes.get(scope)?.get(key);
    if (!entry || now - entry.savedAt > 30 * 60 * 1000) return undefined;
    return [...entry.cursors];
  }
  save(scope: object, key: string, cursors: (string | undefined)[], now = Date.now()) {
    const entries = this.scopes.get(scope) ?? new Map<string, Entry>();
    this.scopes.set(scope, entries);
    entries.delete(key);
    entries.set(key, { cursors: [...cursors], savedAt: now });
    while (entries.size > 10) entries.delete(entries.keys().next().value!);
  }
}
export const pageNavigation = new PageNavigationStore();
