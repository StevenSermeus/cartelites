import { createLocalCatalog } from '../../../packages/domain/src/localCatalog';
import { rawRequest } from './apiClient';
export const catalog = createLocalCatalog(rawRequest);
