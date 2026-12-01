/** A network failure must not discard the saved session or open the workspace. */
export async function restoreSession(deps: {
  readToken: () => Promise<string | null>;
  verify: () => Promise<{ ok: boolean; status: number }>;
  clear: () => Promise<void>;
}): Promise<boolean> {
  if (!(await deps.readToken())) return false;
  const response = await deps.verify();
  if (response.status === 401) {
    await deps.clear();
    return false;
  }
  if (!response.ok) throw new Error('Vérification de session indisponible. Réessayez.');
  return true;
}
