import { randomBytes } from 'node:crypto';
import { OpenAPIHono } from '@hono/zod-openapi';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import type { Context } from 'hono';
import { env } from '../env.js';
import { formatLabelPrice, isPublicId, publicCardUrl } from '../generated/cardLabels.js';
import { publicAssets } from '../generated/publicAssets.js';
import { publicShopConfig } from '../generated/publicShopConfig.js';
import { readImageVariant } from '../storage/images.js';

export type PublicCard = {
  publicId: string; name: string; productType: 'card' | 'sealed' | 'other';
  series?: string; identifier?: string; language?: string; description?: string;
  condition: string; gradingCompany?: string; gradingGrade?: string; priceCents?: number;
  quantity: number; availability: 'available' | 'sold' | 'unavailable'; hasPhoto: boolean; catalogueImageUrl?: string;
};
type Loader = (publicId: string) => Promise<PublicCard | null>;

const brand = publicShopConfig.branding;
const siteUrl = () => env.PUBLIC_SITE_URL ?? env.WEB_ORIGIN;
const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => entities[c] ?? c);
const conditionNames: Record<string, string> = { M: 'Mint (M)', NM: 'Near Mint (NM)', EX: 'Excellent (EX)', GD: 'Good (GD)', LP: 'Light Played (LP)', PL: 'Played (PL)', PO: 'Poor (PO)' };
const languageNames: Record<string, string> = { fr: 'Français', en: 'Anglais', ja: 'Japonais', zh: 'Chinois' };
const availabilityText = { available: 'Disponible', sold: 'Vendue', unavailable: 'Indisponible' } as const;

function palette(name: 'light' | 'dark') {
  const t = brand.theme[name];
  return `--bg:${t.background};--card:${t.card};--ink:${t.foreground};--muted:${t.mutedForeground};--border:${t.border};--primary:${t.primary};--on-primary:${t.primaryForeground};--soft:${t.secondary};--success:${t.success};--danger:${t.destructive}`;
}
const styles = `:root{${palette('light')};color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{${palette('dark')}}}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink);line-height:1.45}
header{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.75rem 1rem;max-width:960px;margin:0 auto}
header a{color:inherit;text-decoration:none;display:flex;align-items:center;gap:.6rem;font-weight:700}header img{height:44px;width:auto}
nav a{color:var(--ink);font-size:.95rem}main{max-width:960px;margin:0 auto;padding:0 1rem 2rem}
.card{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:1rem;display:grid;gap:1.25rem;grid-template-columns:minmax(0,1fr)}
@media (min-width:720px){.card{grid-template-columns:minmax(0,5fr) minmax(0,6fr);padding:1.5rem}}
.photo{background:var(--soft);border-radius:12px;display:flex;align-items:center;justify-content:center;aspect-ratio:3/4;overflow:hidden}
.photo img{width:100%;height:100%;object-fit:contain}.photo span{color:var(--muted)}
h1{font-size:clamp(1.4rem,4vw,2rem);margin:.25rem 0}.ref{color:var(--muted);margin:0}
.price{font-size:2rem;font-weight:800;margin:.75rem 0 .25rem}.badge{display:inline-block;padding:.25rem .7rem;border-radius:999px;font-weight:700;font-size:.9rem;border:1px solid var(--border)}
.available{background:color-mix(in srgb,var(--success) 15%,transparent);color:var(--success)}.sold{background:var(--danger);color:#fff;font-size:1.1rem}.unavailable{color:var(--muted)}
dl{display:grid;grid-template-columns:auto 1fr;gap:.35rem 1rem;margin:1rem 0}dt{color:var(--muted)}dd{margin:0;font-weight:600}
.share{margin-top:1.25rem;border-top:1px solid var(--border);padding-top:1rem}.share h2{font-size:1rem;margin:0 0 .5rem}
.share-row{display:flex;flex-wrap:wrap;gap:.5rem}.share input{flex:1 1 220px;min-width:0;padding:.6rem;border-radius:8px;border:1px solid var(--border);background:var(--bg);color:var(--ink);font:inherit}
button,.button{font:inherit;font-weight:700;padding:.6rem 1rem;border-radius:8px;border:1px solid var(--border);background:var(--primary);color:var(--on-primary);cursor:pointer;text-decoration:none;display:inline-block}
button.secondary,.button.secondary{background:var(--card);color:var(--ink)}[hidden]{display:none!important}
.status{min-height:1.4em;color:var(--success);font-weight:600;margin:.4rem 0 0}.description{white-space:pre-line}
.empty{text-align:center;padding:3rem 1rem}`;

function page(options: { title: string; description: string; body: string; nonce: string; canonical?: string; image?: string }) {
  const meta = [
    ['og:title', options.title], ['og:description', options.description], ['og:site_name', brand.name], ['og:type', 'product'],
    ...(options.canonical ? [['og:url', options.canonical]] : []), ...(options.image ? [['og:image', options.image]] : []),
  ].map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}">`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(options.title)}</title><meta name="description" content="${escapeHtml(options.description)}">${meta}
${options.canonical ? `<link rel="canonical" href="${escapeHtml(options.canonical)}">` : ''}<link rel="icon" href="/c/-/logo.png">
<style>${styles}</style></head><body>
<header><a href="/convention"><img src="/c/-/logo.png" alt="Logo ${escapeHtml(brand.name)}"><span>${escapeHtml(brand.name)}</span></a><nav><a href="/convention">Voir le catalogue</a></nav></header>
<main>${options.body}</main></body></html>`;
}

export function renderCardPage(card: PublicCard, nonce: string) {
  const url = publicCardUrl(siteUrl(), card.publicId);
  const price = card.priceCents === undefined ? 'Prix sur demande' : formatLabelPrice(card.priceCents, publicShopConfig.currency);
  const condition = card.gradingCompany ? card.condition : conditionNames[card.condition] ?? card.condition;
  const image = card.hasPhoto ? `/c/${card.publicId}/photo` : card.catalogueImageUrl?.startsWith('https://') ? card.catalogueImageUrl : undefined;
  const reference = [card.series, card.identifier && `N° ${card.identifier}`].filter(Boolean).join(' · ');
  const availability = card.availability === 'available' && card.quantity > 1 ? `${card.quantity} disponibles` : availabilityText[card.availability];
  const rows = [
    ['État', condition], ['Langue', card.language && languageNames[card.language]], ['Série', card.series], ['Numéro', card.identifier],
  ].filter(([, value]) => value).map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join('');
  const body = `<article class="card" aria-labelledby="card-name">
<div class="photo">${image ? `<img src="${escapeHtml(image)}" alt="Photo de ${escapeHtml(card.name)}">` : '<span>Photo indisponible</span>'}</div>
<div><h1 id="card-name">${escapeHtml(card.name)}</h1>${reference ? `<p class="ref">${escapeHtml(reference)}</p>` : ''}
<p class="price">${escapeHtml(price)}</p>
<p><span class="badge ${card.availability}" role="status">${escapeHtml(availability)}</span></p>
<dl>${rows}</dl>${card.description ? `<p class="description">${escapeHtml(card.description)}</p>` : ''}
<p><a class="button secondary" href="/boutique">Contacter la boutique</a></p>
<section class="share" aria-labelledby="share-title"><h2 id="share-title">Partager</h2>
<div class="share-row"><input id="share-url" readonly value="${escapeHtml(url)}" aria-label="Lien de cette carte">
<button type="button" id="copy-link">Copier le lien</button><button type="button" class="secondary" id="native-share" hidden>Partager…</button></div>
<p class="status" id="share-status" role="status" aria-live="polite"></p></section></div></article>
<script nonce="${nonce}">(()=>{const input=document.getElementById('share-url'),status=document.getElementById('share-status'),share=document.getElementById('native-share');
document.getElementById('copy-link').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(input.value)}catch{input.select();document.execCommand('copy')}status.textContent='Lien copié';});
if(navigator.share){share.hidden=false;share.addEventListener('click',()=>navigator.share({title:document.title,url:input.value}).catch(()=>{}));}})();</script>`;
  return page({
    title: `${card.name}${card.availability === 'sold' ? ' — Vendue' : ''} · ${brand.name}`,
    description: `${price} · ${condition} · ${availabilityText[card.availability]}`,
    body, nonce, canonical: url, image: image && (image.startsWith('/') ? `${siteUrl().replace(/\/+$/, '')}${image}` : image),
  });
}
export const renderNotFoundPage = (nonce: string) => page({
  title: `Carte introuvable · ${brand.name}`, description: 'Cette carte est introuvable.', nonce,
  body: '<section class="card empty"><div><h1>Carte introuvable</h1><p>Ce lien ne correspond à aucune carte de la boutique.</p><p><a class="button" href="/convention">Voir le catalogue</a></p></div></section>',
});
const unavailablePage = (nonce: string) => page({
  title: `Fiche momentanément indisponible · ${brand.name}`, description: 'Réessayez dans un instant.', nonce,
  body: '<section class="card empty"><div><h1>Fiche momentanément indisponible</h1><p>Rechargez la page dans un instant.</p></div></section>',
});

const convexLoader: Loader = async publicId =>
  await new ConvexHttpClient(env.CONVEX_URL).query(makeFunctionReference<'query'>('labels:publicCard'), { publicId }) as PublicCard | null;

/** Public pages at /c/{publicId}, served by the API behind the web host. No account, no internal data. */
export function publicCardRoutes(load: Loader = convexLoader) {
  const app = new OpenAPIHono();
  const html = (c: Context, body: string, status: 200 | 404 | 503, nonce: string) => {
    c.header('Cache-Control', 'no-store');
    c.header('Content-Security-Policy', `default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    return c.html(body, status);
  };
  app.get('/c/-/logo.png', c => {
    const asset = publicAssets[brand.logo];
    if (!asset) return c.notFound();
    c.header('Content-Type', asset.contentType); c.header('Cache-Control', 'public, max-age=3600'); c.header('X-Content-Type-Options', 'nosniff');
    return c.body(new Uint8Array(Buffer.from(asset.base64, 'base64')));
  });
  app.get('/c/:publicId/photo', async c => {
    c.header('Cache-Control', 'no-store');
    const publicId = c.req.param('publicId').toLowerCase();
    if (!isPublicId(publicId)) return c.json({ error: 'PHOTO_NOT_FOUND' }, 404);
    const photo = await new ConvexHttpClient(env.CONVEX_URL).action(makeFunctionReference<'action'>('authService:execute'), {
      secret: env.CONVEX_AUTH_SECRET, operation: 'publicCardPhotoObject', payload: { publicId },
    }) as { objectKey: string; contentType: string } | null;
    if (!photo || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.contentType)) return c.json({ error: 'PHOTO_NOT_FOUND' }, 404);
    const { stored, contentType } = await readImageVariant(photo.objectKey, photo.contentType, false);
    if (!stored.ok || !stored.body) return c.json({ error: 'PHOTO_NOT_FOUND' }, 404);
    c.header('Content-Type', contentType); c.header('X-Content-Type-Options', 'nosniff');
    return c.body(stored.body);
  });
  const cardPage = async (c: Context) => {
    const nonce = randomBytes(16).toString('base64');
    const publicId = (c.req.param('publicId') ?? '').toLowerCase();
    if (!isPublicId(publicId)) return html(c, renderNotFoundPage(nonce), 404, nonce);
    let card: PublicCard | null;
    try { card = await load(publicId); }
    catch (error) { console.error('Public card unavailable', error); return html(c, unavailablePage(nonce), 503, nonce); }
    return card ? html(c, renderCardPage(card, nonce), 200, nonce) : html(c, renderNotFoundPage(nonce), 404, nonce);
  };
  app.get('/c/:publicId', cardPage);
  app.get('/c/:publicId/', cardPage);
  app.get('/c/*', c => { const nonce = randomBytes(16).toString('base64'); return html(c, renderNotFoundPage(nonce), 404, nonce); });
  return app;
}
