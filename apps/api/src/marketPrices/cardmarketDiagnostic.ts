import type { Page } from 'patchright';
import { authenticated } from './cardmarketWorkerSession.js';
import {
  inspectListingResponse,
  retryAfterTime,
  type WorkerService,
} from './cardmarketWorkerRuntime.js';

export type DiagnosticClaim = {
  generation: number;
  token: string;
  mode: 'anonymous' | 'authenticated';
  sampleCount: number;
  productUrl: string;
  requestIntervalMs: number;
  deadlineAt: number;
};
export type DiagnosticResult = {
  outcome:
    | 'completed'
    | 'rate_limited'
    | 'challenge'
    | 'login_needed'
    | 'session_mismatch'
    | 'unavailable'
    | 'timeout'
    | 'lease_lost';
  requests: number;
  successful: number;
  elapsedMs: number;
  lastHttpStatus?: number;
  observedIntervalMs?: number;
  retryAt?: number;
};

/** Observes a bounded sample at the shared cadence. It never seeks or bypasses a block. */
export async function runCardmarketDiagnostic(
  page: Page,
  job: DiagnosticClaim,
  service: WorkerService,
  options: {
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    stopped?: () => boolean;
  } = {},
): Promise<DiagnosticResult> {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const startedAt = now();
  const deadline = Math.min(job.deadlineAt, startedAt + 600_000);
  const result: DiagnosticResult = {
    outcome: 'completed',
    requests: 0,
    successful: 0,
    elapsedMs: 0,
  };
  const identity = { generation: job.generation, token: job.token };
  let permitToken: string | undefined;
  const requestTimes: number[] = [];
  async function heartbeat() {
    if (options.stopped?.()) throw new Error('lease_lost');
    if (now() >= deadline) throw new Error('timeout');
    if (!(await service('diagnosticHeartbeat', identity)).ok) throw new Error('lease_lost');
  }
  try {
    // Validate the fixed server-selected target before browser navigation.
    if (
      job.productUrl !== 'https://www.cardmarket.com/en/Pokemon/Products?idProduct=869837' ||
      !Number.isInteger(job.sampleCount) ||
      job.sampleCount < 1 ||
      job.sampleCount > 20
    )
      throw new Error('unavailable');
    for (let index = 0; index < job.sampleCount; index++) {
      while (true) {
        await heartbeat();
        const permit = await service('sessionPermit', permitToken ? { token: permitToken } : {});
        if (permit.granted) {
          permitToken = permit.permitToken;
          await heartbeat();
          break;
        }
        if (permit.sessionState)
          throw new Error(permit.sessionState === 'challenge' ? 'challenge' : 'login_needed');
        await sleep(
          Math.min(5000, Math.max(100, (permit.retryAt ?? now() + 1000) - now()), deadline - now()),
        );
      }
      requestTimes.push(now());
      result.requests++;
      const response = await page.goto(job.productUrl, {
        waitUntil: 'domcontentloaded',
        timeout: Math.max(1, Math.min(45_000, deadline - now())),
      });
      if (response) {
        result.lastHttpStatus = response.status();
        if (response.status() === 429)
          result.retryAt = retryAfterTime(response.headers()['retry-after'], now());
      }
      await inspectListingResponse(response, service);
      if (
        /just a moment|attention required|access denied/i.test(await page.title()) ||
        (await page
          .locator('iframe[src*="challenges.cloudflare.com"],input[autocomplete="one-time-code"]')
          .count())
      )
        throw new Error('challenge');
      const signedIn = await authenticated(page);
      if (job.mode === 'authenticated' && !signedIn) throw new Error('login_needed');
      if (job.mode === 'anonymous' && signedIn) throw new Error('session_mismatch');
      if (!(await page.locator('#FilterForm').count())) throw new Error('unavailable');
      await heartbeat();
      result.successful++;
    }
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const allowed = [
      'rate_limited',
      'challenge',
      'login_needed',
      'session_mismatch',
      'timeout',
      'lease_lost',
    ];
    result.outcome = allowed.includes(code)
      ? (code as DiagnosticResult['outcome'])
      : now() >= deadline
        ? 'timeout'
        : 'unavailable';
  } finally {
    if (permitToken) await service('releasePermit', { token: permitToken }).catch(() => undefined);
  }
  result.elapsedMs = Math.max(0, Math.min(600_000, now() - startedAt));
  if (requestTimes.length > 1)
    result.observedIntervalMs = Math.round(
      (requestTimes.at(-1)! - requestTimes[0]) / (requestTimes.length - 1),
    );
  return result;
}
