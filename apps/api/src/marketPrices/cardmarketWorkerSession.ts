import { createHash, randomUUID } from 'node:crypto';
import { chmod, link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from 'patchright';
import { inspectListingResponse, type WorkerService } from './cardmarketWorkerRuntime.js';

export type WorkerAccount = { accountId: string; username: string; password: string };
export type AccountLease = { accountId: string; token: string; leaseUntil: number };

export function anonymousSessionBlocked(
  session: { accountId?: string | null; state?: string } | null,
) {
  return !session?.accountId && ['challenge', 'login_needed'].includes(session?.state ?? '');
}

/** Values never leave the worker. Only opaque account identifiers enter Convex. */
export function configuredAccounts(env: Record<string, string | undefined>): WorkerAccount[] {
  const accounts: WorkerAccount[] = [];
  for (const suffix of ['', '_2']) {
    const username = env[`CARDMARKET_USERNAME${suffix}`]?.trim() ?? '';
    const password = env[`CARDMARKET_PASSWORD${suffix}`] ?? '';
    if (!username && !password) continue;
    if (!username || !password || username.length > 200 || password.length > 4096)
      throw new Error('incomplete_account_configuration');
    const accountId = createHash('sha256').update(username.toLowerCase()).digest('hex');
    if (accounts.some((account) => account.accountId === accountId))
      throw new Error('duplicate_account_configuration');
    accounts.push({ accountId, username, password });
  }
  return accounts;
}

/** A host-local volume survives container replacement; hostname does not. */
export async function persistentWorkerId(directory: string): Promise<string> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  const file = join(directory, 'worker-id');
  const temporary = join(directory, `.worker-id-${randomUUID()}`);
  const id = `worker-${randomUUID()}`;
  await writeFile(temporary, id, { mode: 0o600, flag: 'wx' });
  try {
    await link(temporary, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  } finally {
    await unlink(temporary);
  }
  const stored = (await readFile(file, 'utf8')).trim();
  if (!/^worker-[a-f0-9-]{36}$/.test(stored)) throw new Error('invalid_persistent_worker_id');
  return stored;
}

export async function authenticated(page: Page) {
  return (await page.locator('a[href*="/Logout"],form[action*="User_Logout"]').count()) > 0;
}

export async function bootstrapBrowserSession(
  page: Page,
  account: WorkerAccount | undefined,
  acquire: () => Promise<void>,
  service: WorkerService,
): Promise<'ready' | 'anonymous'> {
  await acquire();
  const response = await page.goto(
    account
      ? 'https://www.cardmarket.com/en/Pokemon/Login'
      : 'https://www.cardmarket.com/en/Pokemon',
    { waitUntil: 'domcontentloaded', timeout: 45_000 },
  );
  await inspectListingResponse(response, service);
  if (/just a moment|attention required|access denied/i.test(await page.title()))
    throw new Error('challenge');
  if (await authenticated(page)) {
    if (!account) throw new Error('anonymous_session_authenticated');
    return 'ready';
  }
  if (!account) return 'anonymous';

  const url = new URL(page.url());
  if (url.origin !== 'https://www.cardmarket.com' || !url.pathname.startsWith('/en/Pokemon/'))
    throw new Error('login_form_unavailable');
  if (
    await page
      .locator('input[autocomplete="one-time-code"],iframe[src*="challenges.cloudflare.com"]')
      .count()
  )
    throw new Error('challenge');
  const form = page.locator('form[action$="/PostGetAction/User_Login"]:visible').first();
  if (!(await form.count())) throw new Error('login_form_unavailable');
  const trusted = await form.evaluate((element) => {
    const form = element as HTMLFormElement;
    const action = new URL(form.action, location.href);
    return (
      form.method.toLowerCase() === 'post' &&
      action.origin === 'https://www.cardmarket.com' &&
      action.pathname === '/en/Pokemon/PostGetAction/User_Login' &&
      !action.search &&
      !action.hash
    );
  });
  if (!trusted) throw new Error('login_form_unavailable');
  const username = form.locator('input[name="username"]');
  const password = form.locator('input[name="userPassword"][type="password"]');
  if ((await username.count()) !== 1 || (await password.count()) !== 1)
    throw new Error('login_form_unavailable');
  await username.fill(account.username);
  await password.fill(account.password);
  // Use the site's normal POST and its own hidden CSRF fields. One submission only.
  await acquire();
  const [submitted] = await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45_000 }),
    form.evaluate((element) => (element as HTMLFormElement).requestSubmit()),
  ]);
  await inspectListingResponse(submitted, service);
  if (
    /just a moment|attention required|access denied/i.test(await page.title()) ||
    (await page.locator('input[autocomplete="one-time-code"]').count())
  )
    throw new Error('challenge');
  if (!(await authenticated(page))) throw new Error('login_needed');
  return 'ready';
}
