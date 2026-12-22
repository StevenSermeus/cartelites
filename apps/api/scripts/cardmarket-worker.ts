import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, chmod, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import {
  createRequestBudget,
  inspectListingResponse,
} from '../src/marketPrices/cardmarketWorkerRuntime.js';
import { parseCardmarketPage } from '../src/marketPrices/cardmarketWorkerCollector.js';
import {
  authenticated,
  anonymousSessionBlocked,
  bootstrapBrowserSession,
  persistentWorkerId,
  type AccountLease,
  type WorkerAccount,
} from '../src/marketPrices/cardmarketWorkerSession.js';
import {
  decryptAccounts,
  type CredentialsSnapshot,
} from '../src/marketPrices/cardmarketCredentials.js';
import { manageAccounts } from '../src/marketPrices/cardmarketCredentialsCommand.js';
import {
  runCardmarketDiagnostic,
  type DiagnosticClaim,
  type DiagnosticResult,
} from '../src/marketPrices/cardmarketDiagnostic.js';

const operation = process.argv[2] ?? 'run';
const enabled = process.env.CARDMARKET_WORKER_ENABLED === 'true';
const secret = process.env.CARDMARKET_WORKER_SERVICE_SECRET ?? '';
const convexUrl = process.env.CONVEX_URL ?? '';
let workerId = '';
let stopping = false;
const call = makeFunctionReference<'action'>('cardmarketRefreshService:execute');
function client() {
  if (!convexUrl || secret.length < 32)
    throw new Error('CONVEX_URL and a dedicated CARDMARKET_WORKER_SERVICE_SECRET are required');
  return new ConvexHttpClient(convexUrl);
}
async function service(op: string, payload: unknown = {}) {
  return client().action(call, { secret, operation: op, payload });
}
function sleepMs(ms: number) {
  return sleep(Math.max(100, Math.min(ms, 60_000)));
}
function proxyOptions() {
  const server = process.env.CARDMARKET_PROXY_SERVER;
  const username = process.env.CARDMARKET_PROXY_USERNAME;
  const password = process.env.CARDMARKET_PROXY_PASSWORD;
  if ((username || password) && !server) throw new Error('proxy_configuration_invalid');
  if (!server) return {};
  let parsed: URL;
  try {
    parsed = new URL(server);
  } catch {
    throw new Error('proxy_configuration_invalid');
  }
  if (
    !['http:', 'https:', 'socks5:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    Boolean(username) !== Boolean(password)
  )
    throw new Error('proxy_configuration_invalid');
  return { proxy: { server, ...(username && password ? { username, password } : {}) } };
}
function browserProfile() {
  return resolve(process.env.CARDMARKET_PROFILE_DIR ?? '.cardmarket-profiles');
}

async function selectAccount(
  accounts: WorkerAccount[],
  revision: number,
  recovery = false,
): Promise<AccountLease | null> {
  if (!accounts.length) return null;
  const file = resolve(browserProfile(), 'assigned-account');
  let assigned: string | undefined;
  try {
    assigned = (await readFile(file, 'utf8')).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const ids =
    assigned && accounts.some((account) => account.accountId === assigned)
      ? [assigned]
      : accounts.map((account) => account.accountId);
  if (recovery) {
    const lease = (await service('accountReset', {
      workerId,
      accountId: ids[0],
      credentialsRevision: revision,
    })) as AccountLease;
    if (!lease) throw new Error('credential_configuration_changed');
    await writeFile(file, lease.accountId, { mode: 0o600 });
    return lease;
  }
  console.info(JSON.stringify({ event: 'waiting-for-account', workerId }));
  while (!stopping) {
    if ((await service('credentialsGet')).revision !== revision)
      throw new Error('credential_configuration_changed');
    const lease = (await service('accountClaim', {
      workerId,
      accountIds: ids,
      credentialsRevision: revision,
    })) as AccountLease | null;
    if (lease) {
      await writeFile(file, lease.accountId, { mode: 0o600 });
      return lease;
    }
    await sleepMs(5000);
  }
  return null;
}

function sessionBinding(lease: AccountLease | null) {
  return { workerId, ...(lease ? { accountId: lease.accountId, accountToken: lease.token } : {}) };
}

async function withSessionPermit<T>(
  lease: AccountLease | null,
  task: (acquire: () => Promise<void>) => Promise<T>,
): Promise<T> {
  let token: string | undefined;
  const deadline = Date.now() + 300_000;
  const acquire = async () => {
    while (!stopping && Date.now() < deadline) {
      const permit = await service('sessionPermit', {
        ...sessionBinding(lease),
        ...(token ? { token } : {}),
      });
      if (permit.granted) {
        token = permit.permitToken;
        return;
      }
      if (permit.sessionState === 'challenge') throw new Error('challenge');
      await sleepMs(
        Math.min(5000, Math.max(100, (permit.retryAt ?? Date.now() + 5000) - Date.now())),
      );
    }
    throw new Error('session_budget_exhausted');
  };
  try {
    return await task(acquire);
  } finally {
    if (token) await service('releasePermit', { workerId, token }).catch(() => undefined);
  }
}

async function runWorker() {
  if (!enabled) throw new Error('worker_disabled');
  const credentials = (await service('credentialsGet')) as CredentialsSnapshot;
  const accounts = decryptAccounts(credentials.accounts, process.env.CARDMARKET_CREDENTIALS_KEY);
  workerId = await persistentWorkerId(browserProfile());
  const stop = () => {
    stopping = true;
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  const lease = await selectAccount(accounts, credentials.revision);
  if (stopping) return;
  const account = accounts.find((entry) => entry.accountId === lease?.accountId);
  const jobService = (operation: string, payload: Record<string, unknown> = {}) =>
    service(operation, { ...payload, ...sessionBinding(lease) });
  const profileDir = resolve(browserProfile(), lease?.accountId ?? 'anonymous');
  await mkdir(profileDir, { recursive: true, mode: 0o700 });
  await chmod(profileDir, 0o700);
  const { chromium } = await import('patchright');
  const context = await chromium.launchPersistentContext(profileDir, {
    ...proxyOptions(),
    channel: 'chrome',
    headless: false,
    chromiumSandbox: true,
    args: ['--disable-dev-shm-usage'],
  });
  const closeOnStop = () => {
    stopping = true;
    void context.close().catch(() => undefined);
  };
  process.once('SIGTERM', closeOnStop);
  process.once('SIGINT', closeOnStop);
  let accountLost = false;
  let accountHeartbeatRunning = false;
  const accountTimer = lease
    ? setInterval(() => {
        if (accountHeartbeatRunning) return;
        accountHeartbeatRunning = true;
        void service('accountHeartbeat', {
          workerId,
          accountId: lease.accountId,
          token: lease.token,
        })
          .then((result) => {
            if (!result.ok) throw new Error('account_lease_lost');
          })
          .catch(() => {
            accountLost = true;
            stopping = true;
            void context.close().catch(() => undefined);
          })
          .finally(() => {
            accountHeartbeatRunning = false;
          });
      }, 20_000)
    : undefined;
  let checkingCredentials = false;
  const credentialsTimer = setInterval(() => {
    if (checkingCredentials) return;
    checkingCredentials = true;
    void service('credentialsGet')
      .then((current: CredentialsSnapshot) => {
        if (current.revision !== credentials.revision) {
          console.info(JSON.stringify({ event: 'credentials-reload', workerId }));
          closeOnStop();
        }
      })
      .catch(closeOnStop)
      .finally(() => {
        checkingCredentials = false;
      });
  }, 30_000);
  const page = context.pages()[0] ?? (await context.newPage());
  const diagnostic = async (blocked?: 'challenge' | 'login_needed') => {
    const job = (await jobService('diagnosticClaim', {
      credentialsRevision: credentials.revision,
    })) as (DiagnosticClaim & { sessionState?: string; accountBlockedState?: string }) | null;
    if (!job) return false;
    let result: DiagnosticResult;
    const block = blocked ?? (job.accountBlockedState || job.sessionState);
    if (block === 'challenge' || block === 'login_needed') {
      result = { outcome: block, requests: 0, successful: 0, elapsedMs: 0 };
    } else {
      // The anonymous measurement never shares the account's cookies or local storage.
      let isolated: import('patchright').BrowserContext | null = null;
      try {
        if (job.mode === 'anonymous') {
          const browser = context.browser();
          if (!browser) throw new Error('browser_unavailable');
          isolated = await browser.newContext({ ...proxyOptions(), serviceWorkers: 'block' });
        }
        const probePage = isolated ? await isolated.newPage() : page;
        result = await runCardmarketDiagnostic(probePage, job, jobService, {
          stopped: () => stopping || accountLost,
        });
      } catch {
        result = { outcome: 'unavailable', requests: 0, successful: 0, elapsedMs: 0 };
      } finally {
        await isolated?.close().catch(() => undefined);
      }
    }
    const finished = await jobService('diagnosticFinish', {
      generation: job.generation,
      token: job.token,
      result,
    });
    console.info(
      JSON.stringify({
        event: 'diagnostic-finished',
        generation: job.generation,
        committed: finished.finished,
        ...result,
      }),
    );
    if (result.outcome === 'challenge' || result.outcome === 'login_needed') {
      await jobService('sessionState', { state: result.outcome });
      stopping = true;
    }
    return true;
  };
  console.info(JSON.stringify({ event: 'worker-ready', workerId, headed: true }));
  try {
    // Persisted blocks survive process/container restarts and require explicit recovery.
    let previous = await service('sessionGet', { workerId });
    while (!stopping && !lease && anonymousSessionBlocked(previous)) {
      await diagnostic(previous.state === 'challenge' ? 'challenge' : 'login_needed');
      await sleepMs(30_000);
      previous = await service('sessionGet', { workerId });
    }
    if (stopping) return;
    const connect = async () => {
      await service('sessionState', { ...sessionBinding(lease), state: 'unknown' });
      try {
        const state = await withSessionPermit(lease, (acquire) =>
          bootstrapBrowserSession(page, account, acquire, service),
        );
        await service('sessionState', { ...sessionBinding(lease), state });
        console.info(JSON.stringify({ event: 'session-ready', workerId, state }));
        return true;
      } catch (error) {
        const code = error instanceof Error ? error.message : 'session_failed';
        if (
          [
            'challenge',
            'login_needed',
            'login_form_unavailable',
            'anonymous_session_authenticated',
          ].includes(code)
        ) {
          const state = code === 'challenge' ? 'challenge' : 'login_needed';
          await service('sessionState', { ...sessionBinding(lease), state }).catch(() => undefined);
          await diagnostic(state);
          console.error(JSON.stringify({ event: 'session-blocked', workerId, state }));
          return false;
        }
        throw new Error('session_temporarily_unavailable');
      }
    };
    if (!(await connect())) return;
    let lastReconnectAt = 0;
    while (!stopping) {
      if (await diagnostic()) continue;
      const job = (await jobService('claim')) as any;
      if (!job) {
        await sleepMs(5000);
        continue;
      }
      const target = job.target.profile;
      const budget = createRequestBudget(
        (operation, payload) => {
          if (stopping || accountLost) throw new Error('lease_lost');
          return jobService(operation, payload);
        },
        job,
        workerId,
      );
      let heartbeatRunning = false;
      let sessionBlocked = false;
      let reconnect = false;
      const timer = setInterval(() => {
        if (heartbeatRunning) return;
        heartbeatRunning = true;
        void budget
          .heartbeat()
          .catch(() => undefined)
          .finally(() => {
            heartbeatRunning = false;
          });
      }, 20_000);
      try {
        await budget.acquire();
        budget.assertLive();
        await inspectListingResponse(
          await page.goto(target.productUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 }),
          service,
        );
        if (/just a moment|attention required|access denied/i.test(await page.title()))
          throw new Error('challenge');
        if (account && !(await authenticated(page))) throw new Error('login_expired');
        const filter = page.locator('#FilterForm');
        if ((await filter.count()) !== 1) throw new Error('filter_unavailable');
        const languageNames: Record<string, string> = {
          fr: 'French',
          en: 'English',
          de: 'German',
          it: 'Italian',
          es: 'Spanish',
          ja: 'Japanese',
          pt: 'Portuguese',
          ru: 'Russian',
          ko: 'Korean',
          'zh-hans': 'Simplified Chinese',
          'zh-hant': 'Traditional Chinese',
        };
        const desired = languageNames[String(target.language).toLowerCase()];
        if (!desired) throw new Error('unsupported_language');
        // Mutate only form values, without dispatching events that might initiate unbudgeted requests.
        const controls = await filter.evaluate(
          (form, spec) => {
            const action = new URL((form as HTMLFormElement).action, location.href);
            if (
              action.origin !== 'https://www.cardmarket.com' ||
              !action.pathname.endsWith('/PostGetAction/Product_Filter_FilterProduct')
            )
              throw new Error('filter_unavailable');
            const selected: Record<string, string | string[]> = {};
            const checkGroup = (prefix: string, wanted: string[]) => {
              const inputs = Array.from(
                form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
              ).filter((el) => el.name.startsWith(prefix));
              const labels = inputs.map((el) => ({
                el,
                label: (el.labels?.[0]?.textContent ?? '').trim().toLowerCase(),
              }));
              if (
                !labels.length ||
                wanted.some((name) => !labels.some((row) => row.label === name))
              )
                throw new Error('filter_unavailable');
              for (const row of labels) row.el.checked = wanted.includes(row.label);
              for (const row of labels) selected[row.el.name] = row.el.checked ? row.el.value : '';
            };
            const select = (name: string, value: string, required = true) => {
              const input = Array.from(form.querySelectorAll<HTMLSelectElement>('select')).find(
                (el) => el.name === name,
              );
              if (!input) {
                if (required) throw new Error('filter_unavailable');
                return false;
              }
              if (!Array.from(input.options).some((option) => option.value === value))
                throw new Error('filter_unavailable');
              input.value = value;
              selected[name] = value;
              return true;
            };
            checkGroup('language[', [spec.language.toLowerCase()]);
            checkGroup(
              'sellerCountry[',
              spec.countryPolicy === 'be_fr' ? ['belgium', 'france'] : [],
            );
            const minimum: Record<string, string> = {
              MT: '1',
              NM: '2',
              EX: '3',
              GD: '4',
              LP: '5',
              PL: '6',
              PO: '7',
            };
            if (!minimum[spec.condition]) throw new Error('unsupported_condition');
            select('minCondition', minimum[spec.condition]);
            select('extra[isSigned]', spec.flags.includes('signed') ? 'Y' : 'N');
            select('extra[isAltered]', spec.flags.includes('altered') ? 'Y' : 'N');
            const reverseFilter = select(
              'extra[isReverseHolo]',
              spec.finish === 'reverse' ? 'Y' : 'N',
              false,
            );
            const foilFilter = select('extra[isFoil]', spec.finish === 'holo' ? 'Y' : 'N', false);
            // Only explicit price-order labels are evidence. The captured page may
            // have no such control; then only full exhaustion can prove a minimum.
            const priceSort = Array.from(form.querySelectorAll<HTMLSelectElement>('select'))
              .filter((input) => /sort|order/i.test(input.name))
              .flatMap((input) => Array.from(input.options).map((option) => ({ input, option })))
              .find(({ option }) =>
                /^price\s*[:(\-]?\s*(?:ascending|low(?:est)?\s+to\s+high(?:est)?|low\s*[-–]\s*high)\)?$/i.test(
                  option.textContent?.trim() ?? '',
                ),
              );
            if (priceSort) select(priceSort.input.name, priceSort.option.value);
            return {
              selected,
              priceOrderVerified: Boolean(priceSort),
              finishVerified:
                spec.finish === 'reverse' ? reverseFilter : foilFilter && reverseFilter,
            };
          },
          {
            language: desired,
            countryPolicy: target.countryPolicy,
            condition: job.target.condition,
            flags: target.flags as string[],
            finish: target.finish,
          },
        );
        const submit = filter.locator('input[type="submit"][value="Filter"]');
        if ((await submit.count()) !== 1) throw new Error('filter_unavailable');
        await budget.acquire();
        budget.assertLive();
        const [response] = await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45_000 }),
          submit.click(),
        ]);
        await inspectListingResponse(response, service);
        if (account && !(await authenticated(page))) throw new Error('login_expired');
        const applied = await page.locator('#FilterForm').evaluate(
          (form, expected) =>
            Object.entries(expected).every(([name, value]) => {
              const input = Array.from(
                form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select'),
              ).find((el) => el.name === name);
              if (!input) return false;
              return input instanceof HTMLInputElement && input.type === 'checkbox'
                ? (input.checked ? input.value : '') === value
                : input.value === value;
            }),
          controls.selected,
        );
        if (!applied) throw new Error('filter_validation_failed');
        const workerTarget = { ...target, condition: job.target.condition };
        const finishEvidence =
          controls.finishVerified || target.finishEvidence === 'catalogue_printing';
        const evidence = {
          fromStart: true,
          priceOrderVerified: controls.priceOrderVerified,
          ...(finishEvidence ? { finishFilter: target.finish } : {}),
        };
        let data = parseCardmarketPage(
          await page.content(),
          workerTarget,
          page.url(),
          Date.now(),
          evidence,
        );
        while (
          data.hasMore &&
          !data.needsLogin &&
          data.coverage === 'partial' &&
          !budget.exhausted
        ) {
          const button = page.locator('#loadMoreButton');
          if ((await button.count()) !== 1 || !(await button.isEnabled())) break;
          const previousIds = await page
            .locator('#table .article-row')
            .evaluateAll((rows) => rows.map((row) => row.id));
          try {
            await budget.acquire();
            budget.assertLive();
            const [nextResponse] = await Promise.all([
              page.waitForResponse(
                (response) =>
                  ['document', 'xhr', 'fetch'].includes(response.request().resourceType()) &&
                  new URL(response.url()).hostname === 'www.cardmarket.com',
                { timeout: 30_000 },
              ),
              button.click(),
            ]);
            await inspectListingResponse(nextResponse, service);
            await page.waitForFunction(
              (before) =>
                document.querySelectorAll('#table .article-row').length !== before ||
                /log\s*in to see more offers/i.test(document.body.textContent ?? '') ||
                !document.querySelector('#loadMoreButton'),
              previousIds.length,
              { timeout: 20_000 },
            );
            const prefixRetained = await page
              .locator('#table .article-row')
              .evaluateAll(
                (rows, previous) => previous.every((id) => rows.some((row) => row.id === id)),
                previousIds,
              );
            if (!prefixRetained) throw new Error('pagination_changed');
            const more = parseCardmarketPage(
              await page.content(),
              workerTarget,
              page.url(),
              Date.now(),
              { ...evidence, exhausted: true },
            );
            if (more.rowsSeen === data.rowsSeen && more.hasMore && !more.needsLogin) break;
            data = more;
          } catch (error) {
            budget.assertLive();
            const code = error instanceof Error ? error.message : 'pagination_failed';
            if (code === 'lease_lost') throw error;
            data = {
              ...data,
              coverage: 'partial',
              limitation:
                code === 'rate_limited'
                  ? 'Cardmarket a demandé une pause; échantillon partiel.'
                  : 'Pagination indisponible; échantillon partiel.',
            };
            if (code === 'login_needed' || code === 'challenge') {
              sessionBlocked = true;
              await service('sessionState', {
                ...sessionBinding(lease),
                state: code === 'challenge' ? 'challenge' : 'login_needed',
              });
            }
            break;
          }
        }
        budget.assertLive();
        await budget.heartbeat();
        const result = await jobService('commit', {
          jobId: job._id,
          workerId,
          token: job.token,
          data,
        });
        console.info(
          JSON.stringify({
            event: 'refresh-finished',
            jobId: job._id,
            committed: result.committed,
            coverage: data.coverage,
            offers: data.offers.length,
            requests: budget.requests,
          }),
        );
        if (sessionBlocked) return;
        if (data.needsLogin && account) {
          await service('sessionState', { ...sessionBinding(lease), state: 'login_needed' });
          return;
        }
      } catch (error) {
        const known = [
          'challenge',
          'login_needed',
          'login_expired',
          'identity_mismatch',
          'unknown_dom',
          'filter_unavailable',
          'filter_validation_failed',
          'unsupported_language',
          'unsupported_variant',
          'unsupported_condition',
          'filter_mismatch',
          'rate_limited',
          'lease_lost',
          'request_budget_exhausted',
        ];
        const code =
          error instanceof Error && known.includes(error.message) ? error.message : 'transient';
        await jobService('fail', {
          jobId: job._id,
          workerId,
          token: job.token,
          errorCode: code,
        }).catch(() => undefined);
        reconnect = Boolean(account) && ['login_needed', 'login_expired'].includes(code);
        if (code === 'challenge' || (code === 'login_needed' && !reconnect))
          await service('sessionState', {
            ...sessionBinding(lease),
            state: code === 'challenge' ? 'challenge' : 'login_needed',
          }).catch(() => undefined);
        console.error(JSON.stringify({ event: 'refresh-failed', jobId: job._id, errorCode: code }));
        if (code === 'challenge' || (code === 'login_needed' && !reconnect)) return;
      } finally {
        clearInterval(timer);
        await service('releasePermit', { workerId, token: job.token }).catch(() => undefined);
      }
      if (reconnect && !stopping) {
        if (Date.now() - lastReconnectAt < 15 * 60_000) {
          await service('sessionState', { ...sessionBinding(lease), state: 'login_needed' });
          return;
        }
        lastReconnectAt = Date.now();
        if (!(await connect())) return;
      }
    }
  } finally {
    clearInterval(credentialsTimer);
    if (accountTimer) clearInterval(accountTimer);
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
    process.off('SIGTERM', closeOnStop);
    process.off('SIGINT', closeOnStop);
    await context.close();
    if (lease)
      await service('accountRelease', {
        workerId,
        accountId: lease.accountId,
        token: lease.token,
      }).catch(() => undefined);
  }
}

async function operatorSession() {
  const credentials = (await service('credentialsGet')) as CredentialsSnapshot;
  const accounts = decryptAccounts(credentials.accounts, process.env.CARDMARKET_CREDENTIALS_KEY);
  workerId = await persistentWorkerId(browserProfile());
  const lease = await selectAccount(accounts, credentials.revision, true);
  const profileDir = resolve(browserProfile(), lease?.accountId ?? 'anonymous');
  await mkdir(profileDir, { recursive: true, mode: 0o700 });
  await chmod(profileDir, 0o700);
  await service('sessionState', { ...sessionBinding(lease), state: 'unknown' });
  const { chromium } = await import('patchright');
  const context = await chromium.launchPersistentContext(profileDir, {
    ...proxyOptions(),
    channel: 'chrome',
    headless: false,
    chromiumSandbox: true,
  });
  let renewing = false;
  const timer = lease
    ? setInterval(() => {
        if (renewing) return;
        renewing = true;
        void service('accountHeartbeat', {
          workerId,
          accountId: lease.accountId,
          token: lease.token,
        })
          .then((result) => {
            if (!result.ok) throw new Error('account_lease_lost');
          })
          .catch(() => {
            void context.close().catch(() => undefined);
          })
          .finally(() => {
            renewing = false;
          });
      }, 20_000)
    : undefined;
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await withSessionPermit(lease, async (acquire) => {
      await acquire();
      await inspectListingResponse(
        await page.goto('https://www.cardmarket.com/en/Pokemon', {
          waitUntil: 'domcontentloaded',
          timeout: 45_000,
        }),
        service,
      );
    });
    console.info(
      lease
        ? 'Complete login or the visible session check in this Chrome window. Credentials stay in this local browser profile.'
        : 'Complete the visible session check without signing in. Clear any existing account cookies before continuing.',
    );
    await rl.question('Press Enter after the session is ready, or Ctrl+C to cancel. ');
    const signedIn = await authenticated(page);
    if (!lease && signedIn) throw new Error('anonymous_session_authenticated');
    const state = signedIn ? 'ready' : lease ? 'login_needed' : 'anonymous';
    await service('sessionState', { ...sessionBinding(lease), state });
    console.info(JSON.stringify({ event: 'session-check', state }));
  } finally {
    rl.close();
    if (timer) clearInterval(timer);
    await context.close();
    if (lease)
      await service('accountRelease', {
        workerId,
        accountId: lease.accountId,
        token: lease.token,
      }).catch(() => undefined);
  }
}

async function main() {
  if (operation === 'accounts') {
    console.info(JSON.stringify(await manageAccounts(process.argv.slice(3), process.env, service)));
    return;
  }
  if (operation === 'run') return runWorker();
  if (operation === 'session') return operatorSession();
  if (operation === 'configure') {
    const args = process.argv.slice(3);
    if (!args.length) {
      console.info(JSON.stringify(await service('configGet')));
      return;
    }
    const patch: { requestIntervalMs?: number; schedulingMode?: string } = {};
    for (let i = 0; i < args.length; i += 2) {
      if (args[i] === '--interval-ms' && /^[0-9]+$/.test(args[i + 1] ?? ''))
        patch.requestIntervalMs = Number(args[i + 1]);
      else if (args[i] === '--mode' && ['balanced', 'convention'].includes(args[i + 1]))
        patch.schedulingMode = args[i + 1];
      else throw new Error('invalid_configuration_arguments');
    }
    console.info(JSON.stringify(await service('configSet', patch)));
    return;
  }
  if (!enabled)
    throw new Error(
      'Cardmarket worker is disabled. Set CARDMARKET_WORKER_ENABLED=true to run maintenance commands.',
    );
  if (operation === 'plan') {
    const enrollment = await service('reconcileStock', {
      model: process.env.DATA_MODEL ?? 'legacy',
      limit: Number(process.env.CARDMARKET_RECONCILE_BATCH_SIZE ?? 100),
    });
    const limit = Number(process.env.CARDMARKET_PLAN_BATCH_SIZE ?? 100);
    let pages = 0,
      scanned = 0,
      queued = 0,
      done = false;
    while (!done && pages < 20) {
      const result = (await service('plan', { limit })) as any;
      pages++;
      scanned += result.scanned;
      queued += result.queued;
      done = result.done;
    }
    console.info(
      JSON.stringify({ event: 'plan-complete', pages, scanned, queued, done, enrollment }),
    );
    return;
  }
  if (operation === 'reconcile-stock') {
    let pages = 0,
      scanned = 0,
      enrolled = 0,
      mappingRequired = 0,
      done = false;
    while (!done && pages < 20) {
      const result = (await service('reconcileStock', {
        model: process.env.DATA_MODEL ?? 'legacy',
        limit: Number(process.env.CARDMARKET_RECONCILE_BATCH_SIZE ?? 100),
      })) as any;
      pages++;
      scanned += result.scanned;
      enrolled += result.enrolled ?? 0;
      mappingRequired += result.mappingRequired ?? 0;
      done = result.done === true;
    }
    console.info(
      JSON.stringify({ event: 'reconcile-stock', pages, scanned, enrolled, mappingRequired, done }),
    );
    return;
  }
  if (operation === 'status') {
    console.info(JSON.stringify(await service('status', {})));
    return;
  }
  if (operation === 'prune') {
    let batches = 0,
      done = false;
    const removed: Record<string, number> = {};
    while (!done && batches < 20) {
      const result = await service('prune', {
        historyDays: Number(process.env.CARDMARKET_HISTORY_DAYS ?? 1095),
      });
      batches++;
      for (const [key, count] of Object.entries(result))
        if (key.endsWith('Removed') && typeof count === 'number')
          removed[key] = (removed[key] ?? 0) + count;
      done =
        result.historyDone &&
        result.currentDone &&
        result.targetsDone &&
        result.jobsDone &&
        result.quotaDone &&
        result.inactiveInterestsRemoved < 100 &&
        result.mappingRequirementsRemoved < 100;
    }
    console.info(JSON.stringify({ event: 'prune', batches, done, ...removed }));
    return;
  }
  throw new Error(`Unknown command: ${operation}`);
}
main().catch((error) => {
  console.error(
    'Cardmarket worker stopped. Check local configuration, browser availability and service connectivity.',
  );
  process.exitCode = 1;
});
