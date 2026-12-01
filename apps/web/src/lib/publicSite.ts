import { API } from '../realtime';

let site: Promise<string> | undefined;
/** Public site origin configured on the API, so shared links, QR codes and the public page always agree. */
export function publicSiteUrl() {
  site ??= fetch(`${API}/instance`, { cache: 'no-store' })
    .then(response => (response.ok ? response.json() : Promise.reject(new Error('instance'))))
    .then((instance: { publicSiteUrl?: string }) => {
      if (!instance.publicSiteUrl) throw new Error('instance');
      return instance.publicSiteUrl;
    })
    .catch(error => {
      site = undefined;
      throw error;
    });
  return site;
}
