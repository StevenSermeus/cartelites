export type WorkerService = (operation: string, payload?: Record<string, unknown>) => Promise<any>;
export type Claim = { _id: string; token: string };

/** Shared request grants and a live job lease are required before each listing request. */
export function createRequestBudget(
  service: WorkerService,
  job: Claim,
  workerId: string,
  options: {
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
    maxRequests?: number;
    timeoutMs?: number;
  } = {},
) {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const deadline = now() + (options.timeoutMs ?? 300_000);
  const identity = { jobId: job._id, workerId, token: job.token };
  let lost = false,
    requests = 0;
  async function heartbeat() {
    if (lost) throw new Error('lease_lost');
    try {
      if (!(await service('heartbeat', identity)).ok) lost = true;
    } catch {
      lost = true;
    }
    if (lost) throw new Error('lease_lost');
  }
  return {
    heartbeat,
    assertLive() {
      if (lost) throw new Error('lease_lost');
    },
    get requests() {
      return requests;
    },
    get exhausted() {
      return requests >= (options.maxRequests ?? 6) || now() >= deadline;
    },
    async acquire() {
      await heartbeat();
      while (now() < deadline && requests < (options.maxRequests ?? 6)) {
        if (lost) throw new Error('lease_lost');
        let permit;
        try {
          permit = await service('permit', identity);
        } catch {
          lost = true;
          throw new Error('lease_lost');
        }
        if (lost) throw new Error('lease_lost');
        if (permit.granted) {
          requests++;
          return;
        }
        if (permit.sessionState && permit.sessionState !== 'ready')
          throw new Error(permit.sessionState === 'challenge' ? 'challenge' : 'login_needed');
        await sleep(
          Math.min(5000, Math.max(100, (permit.retryAt ?? now() + 1000) - now()), deadline - now()),
        );
        await heartbeat();
      }
      throw new Error('request_budget_exhausted');
    },
  };
}

export function retryAfterTime(value: string | null | undefined, now = Date.now()) {
  const seconds = value && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  const until = Number.isFinite(seconds) ? now + seconds * 1000 : value ? Date.parse(value) : NaN;
  return Math.max(now + 60_000, Number.isFinite(until) ? until : now + 15 * 60_000);
}

export async function inspectListingResponse(
  response: { status(): number; headers(): Record<string, string> } | null,
  service: WorkerService,
) {
  if (!response) throw new Error('transient');
  const status = response.status();
  if (status === 429) {
    await service('cooldown', { until: retryAfterTime(response.headers()['retry-after']) });
    throw new Error('rate_limited');
  }
  if (status === 403) throw new Error('challenge');
  if (status === 401) throw new Error('login_needed');
  if (status >= 400) throw new Error(status >= 500 ? 'transient' : 'identity_mismatch');
}
