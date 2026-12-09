import type {
  ActivityHistoryPage,
  ActivityHistoryRow,
  ActivityHistorySource,
} from '../../../../packages/domain/src/history';

export type ActivityResult = {
  key: string;
  rows: ActivityHistoryRow[];
  pages: Partial<Record<ActivityHistorySource, ActivityHistoryPage>>;
};
type Snapshot = {
  href: string;
  result: ActivityResult;
  scrollY: number;
  savedAt: number;
  error: string;
};
type Location = { key: string; pathname: string; search: string; state: unknown };
const ttl = 30 * 60 * 1000;
// Memory only. Request identity changes on account/session renewal; old scopes cannot be read.
export class ActivityReturnStore {
  private scopes = new WeakMap<object, Map<string, Snapshot>>();
  save(scope: object, key: string, snapshot: Snapshot) {
    const entries = this.scopes.get(scope) ?? new Map<string, Snapshot>();
    this.scopes.set(scope, entries);
    entries.delete(key);
    if (snapshot.result.rows.length > 3000) return;
    entries.set(key, snapshot);
    while (entries.size > 5) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  }
  get(scope: object, key: string, now = Date.now()) {
    const entries = this.scopes.get(scope);
    const value = entries?.get(key);
    if (value && now - value.savedAt <= ttl) return value;
    entries?.delete(key);
    return undefined;
  }
}
export const activityReturns = new ActivityReturnStore();
function stateObject(state: unknown): Record<string, unknown> {
  return state && typeof state === 'object' ? (state as Record<string, unknown>) : {};
}
export function activityEntryKey(location: Location) {
  const key = stateObject(location.state).activityEntryKey;
  return typeof key === 'string' ? key : location.key;
}
export function restoredActivity(scope: object, location: Location) {
  if (location.pathname !== '/admin/activity') return undefined;
  const value = activityReturns.get(scope, activityEntryKey(location));
  return value?.href === location.pathname + location.search ? value : undefined;
}
export function activityReturnTarget(scope: object, location: Location) {
  const state = stateObject(location.state);
  if (
    state.activityDestination !== location.pathname ||
    typeof state.activityOriginKey !== 'string'
  )
    return undefined;
  const value = activityReturns.get(scope, state.activityOriginKey);
  return value
    ? { pathname: value.href, state: { activityEntryKey: state.activityOriginKey } }
    : undefined;
}
