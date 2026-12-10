import { createLocalCatalog } from '../../../../packages/domain/src/localCatalog';
import { instanceFetch } from '../auth/session';
export const catalog = createLocalCatalog(async <T>(path: string): Promise<T> => {
  const response = await instanceFetch(path);
  if (!response.ok) throw new Error('Catalogue momentanément indisponible.');
  return response.json();
});
