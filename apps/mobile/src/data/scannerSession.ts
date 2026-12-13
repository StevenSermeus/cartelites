import type { ScanSelection } from '../features/scanner/scanSelection';
/** A destination exists only while its originating form is mounted. */
export function createScannerSessions() {
  const sessions = new Map<
    string,
    { owner: string; accept: (photo: ScanSelection[]) => boolean }
  >();
  return {
    begin(id: string, owner: string, accept: (photo: ScanSelection[]) => boolean) {
      for (const [key, value] of sessions) if (value.owner === owner) sessions.delete(key);
      sessions.set(id, { owner, accept });
    },
    confirm(id: string, photo: ScanSelection[]) {
      const session = sessions.get(id);
      if (!session) return false;
      // Remove before delivery: a second tap cannot insert another line.
      sessions.delete(id);
      return session.accept(photo);
    },
    has(id: string) {
      return sessions.has(id);
    },
    cancel(id: string) {
      sessions.delete(id);
    },
    cancelOwner(owner: string) {
      for (const [key, value] of sessions) if (value.owner === owner) sessions.delete(key);
    },
  };
}
