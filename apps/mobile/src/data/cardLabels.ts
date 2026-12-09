import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import { Platform } from 'react-native';
import { printCachedPdf } from './printCachedPdf';
import { getApiBaseUrl, instanceFetch } from '../auth/session';
import { request, type Item } from './apiRepository';
import { realtime } from './realtime';
import { labelLogo } from '../../../../branding/labelLogoData';
import { publicCardUrl, type LabelEntry } from '../../../../packages/domain/src/cardLabels';
import type { LabelFormat } from '../../../../packages/domain/src/labelLayout';
import { createLabelPdf } from '../../../../packages/domain/src/labelPdf';

export type LabelSummary = { toPrint: number; toReprint: number; upToDate: number };
export type PrintRequest = { mode: 'toPrint' | 'toReprint' } | { mode: 'items'; itemIds: string[] };
export type LabelJob = { jobId: string; entries: LabelEntry[]; remaining: number };

export const subscribeLabelSummary = (update: (summary: LabelSummary) => void, fail: (error: Error) => void) =>
  realtime.subscribe<LabelSummary>('labels:summary', {}, update, fail);

let site: { base: string; url: Promise<string> } | undefined;
/** Public site origin configured on the instance, so links and QR codes match the web exactly. */
export function publicSiteUrl() {
  const key = getApiBaseUrl() ?? '';
  if (!site || site.base !== key) {
    const url = instanceFetch('/instance').then(async response => {
      const instance = (await response.json()) as { publicSiteUrl?: string };
      if (!response.ok || !instance.publicSiteUrl) throw new Error('Mettez à jour l’API de l’instance pour partager les cartes.');
      return instance.publicSiteUrl;
    });
    url.catch(() => { site = undefined; });
    site = { base: key, url };
  }
  return site.url;
}

export async function shareUrl(item: Pick<Item, '_id' | 'publicId'>) {
  const [origin, publicId] = await Promise.all([
    publicSiteUrl(),
    item.publicId ?? request<{ publicId: string }>('/labels/share', { itemId: item._id }).then(result => result.publicId),
  ]);
  return publicCardUrl(origin, publicId);
}

let backfill: Promise<void> | undefined;
export function assignMissingPublicIds() {
  backfill ??= (async () => {
    for (let batch = 0; batch < 100; batch++)
      if ((await request<{ done: boolean }>('/labels/public-ids', {})).done) return;
  })().catch(() => { backfill = undefined; });
  return backfill;
}

export const prepareLabels = (print: PrintRequest) =>
  request<LabelJob>('/labels/prepare', { operationId: Crypto.randomUUID(), ...print });
export const confirmLabels = (operationId: string, jobId: string, itemIds: string[]) =>
  request<{ recorded: number }>('/labels/confirm', { operationId, jobId, itemIds });
export const scanLabel = <T extends Item>(publicId: string) =>
  request<{ item: T; available: boolean }>(`/labels/scan/${encodeURIComponent(publicId)}`);

/** Writes the job as 62 × 23 mm PDF pages and hands it to AirPrint (iPhone) or the Android print service. */
export async function printLabelJob(job: LabelJob, withLogo: boolean, format: LabelFormat = 'full') {
  const { pdf, strips } = createLabelPdf(job.entries, format === 'full' ? await publicSiteUrl() : '', withLogo ? labelLogo : null, format);
  const uri = `${FileSystem.cacheDirectory}etiquettes-${Crypto.randomUUID()}.pdf`;
  await FileSystem.writeAsStringAsync(uri, pdf);
  await printCachedPdf(uri, Platform.OS, Print.printAsync, (path) =>
    FileSystem.deleteAsync(path, { idempotent: true }),
  );
  return strips;
}
