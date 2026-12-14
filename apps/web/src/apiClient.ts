import { RequestFailure } from './lib/submittedAttempt';
import { type ScopedRequestInit } from './lib/accountScope';
import { API } from './realtime';
let csrfToken: string | undefined;
let lastUserActivity = -Infinity;
export const markWebActivity = () => { if (document.visibilityState === 'visible') lastUserActivity = Date.now(); };
function sessionActivityHeaders(): Record<string, string> {
  return document.visibilityState === 'visible' && Date.now() - lastUserActivity < 60_000
    ? { 'X-Session-Activity': '1' } : {};
}
export async function rawRequest<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(sessionActivityHeaders())) headers.set(key, value);
  if (!(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (csrfToken && init.method && init.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);
  const {assertAccountScope,...transportInit}=init as ScopedRequestInit;
  assertAccountScope?.();
  const r = await fetch(`${API}${path}`, { ...transportInit, headers, credentials: 'include' });
  assertAccountScope?.();
  csrfToken = r.headers.get('X-CSRF-Token') ?? csrfToken;
  if (!r.ok) {
    const payload = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
    const failure=(message:string)=>new RequestFailure(message,r.status,payload.error);
    if (['PDF_UNSUPPORTED_CHARACTER', 'PDF_LAYOUT_INVALID'].includes(payload.error ?? '')) throw failure(payload.message || 'Le contenu du document ne peut pas être mis en page.');
    if (payload.error === 'RECEIPT_UNAVAILABLE') throw failure('La préparation du document a échoué. Réessayez ; si le problème persiste, indiquez la référence du rachat.');
    if (payload.error === 'AUTH_SERVICE_UNAVAILABLE') throw failure('Le service de connexion est momentanément indisponible. Réessayez dans un instant.');
    if (payload.error === 'SALE_NOT_FOUND') throw failure('Cette vente est introuvable. Actualisez l’historique.');
    if (payload.error === 'LABEL_NOT_FOUND') throw failure('Carte introuvable.');
    if (payload.error === 'LABEL_JOB_NOT_FOUND' || payload.error === 'LABEL_JOB_CLOSED') throw failure('Ce lot d’étiquettes est déjà clos. Relancez l’impression depuis l’inventaire.');
    if (payload.error === 'INVALID_LABEL_SELECTION') throw failure('Sélection d’étiquettes invalide. Actualisez l’inventaire.');
    if (r.status === 404)
      throw failure(
        'Cette information est introuvable. Actualisez la page ou revenez à la liste.',
      );
    if (['PRICE_BELOW_AGREEMENT', 'SALE_BELOW_AGREED_PRICE', 'PRICE_BELOW_AGREED', 'CONSINGMENT_PRICE_TOO_LOW', 'CONSIGNMENT_PRICE_BELOW_AGREED', 'BELOW_AGREED_PRICE'].includes(payload.error ?? '')) throw failure('Le prix est inférieur à l’accord du déposant. Modifiez l’accord dans Dépôts-ventes après son autorisation.');
    if (payload.error === 'INVALID_SALE_PAYMENT') throw failure('Vérifiez les montants : espèces et virement doivent couvrir exactement le total de la vente.');
    if (payload.error === 'INVALID_SALE_PAYMENT_DATE') throw failure('La réception du paiement ne peut pas précéder le jour de la vente.');
    if (payload.error === 'SALE_CANCELLED') throw failure('Cette vente a été annulée. Son encaissement ne peut plus être modifié.');
    if (payload.error === 'INVALID_PAYMENT_DATE') throw failure('Le solde est insuffisant à cette date ou l’encaissement n’a pas encore été reçu.');
    if (payload.error === 'PAYMENT_EXCEEDS_BALANCE') throw failure('Le versement dépasse le solde dû au déposant. Actualisez les données.');
    if (payload.error === 'AUTHORIZATION_REQUIRED') throw failure('Indiquez l’autorisation du déposant pour modifier cet accord.');
    if (payload.error === 'INVALID_STOCK_SELECTION') throw failure('Sélectionnez entre 1 et 500 articles distincts du stock.');
    if (payload.error === 'ITEM_UNAVAILABLE') throw failure('Cet article n’est plus disponible. Actualisez les données.');
    if (payload.error === 'SALE_BEFORE_PURCHASE')
      throw failure('La date de vente ne peut pas précéder le jour du rachat ou du dépôt.');
    if (payload.error === 'ITEM_NOT_FOUND') throw failure('Carte introuvable dans votre stock.');
    if (payload.error === 'PURCHASE_DATE_AFTER_SALE')
      throw failure('Impossible de déplacer le rachat après une vente déjà enregistrée.');
    throw failure(payload.error ?? `Erreur serveur (${r.status})`);
  }
  const result = r.status === 204 ? null : await r.json();
  return result as T;
}
const request = rawRequest;
type ReadPage<T> = { items: T[]; nextCursor: string | null; isDone: boolean };
export async function firstReadPage<T>(path: string): Promise<T[]> {
  const params = new URLSearchParams({ size: '25' });
  const page = await request<ReadPage<T>>(`${path}?${params}`);
  return page.items;
}
