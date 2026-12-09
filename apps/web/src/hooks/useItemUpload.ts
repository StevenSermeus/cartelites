import { useAuth } from '../providers/AuthProvider';
import { optimizeUploadImage } from '../optimizeImage';
import { API } from '../realtime';
export function useItemUpload() {
  const { request } = useAuth();
  return async (itemId: string, file: File, operationId: string = crypto.randomUUID()) => {
    request.assertActive();
    const optimized = await optimizeUploadImage(file, API);
    request.assertActive();
    const body = new FormData();
    body.append('itemId', itemId);
    body.append('file', optimized);
    body.append('operationId', operationId);
    await request('/attachments', { method: 'POST', body });
  };
}
