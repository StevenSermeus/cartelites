import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'patchright';
import {
  bootstrapBrowserSession,
  anonymousSessionBlocked,
  configuredAccounts,
  persistentWorkerId,
} from '../src/marketPrices/cardmarketWorkerSession.js';

test('credentials are optional, complete pairs only, and account identity ignores slot/server', () => {
  assert.deepEqual(configuredAccounts({}), []);
  assert.deepEqual(configuredAccounts({ CARDMARKET_USERNAME: '', CARDMARKET_PASSWORD: '' }), []);
  assert.throws(
    () => configuredAccounts({ CARDMARKET_USERNAME: 'alice' }),
    /incomplete_account_configuration/,
  );
  const [first] = configuredAccounts({
    CARDMARKET_USERNAME: 'Alice',
    CARDMARKET_PASSWORD: 'secret-a',
  });
  const [second] = configuredAccounts({
    CARDMARKET_USERNAME_2: 'alice',
    CARDMARKET_PASSWORD_2: 'secret-b',
  });
  assert.equal(first.accountId, second.accountId);
  assert.match(first.accountId, /^[a-f0-9]{64}$/);
  assert.throws(
    () =>
      configuredAccounts({
        CARDMARKET_USERNAME: 'Alice',
        CARDMARKET_PASSWORD: 'x',
        CARDMARKET_USERNAME_2: 'alice',
        CARDMARKET_PASSWORD_2: 'y',
      }),
    /duplicate_account_configuration/,
  );
});

test('worker identity survives redeploy, differs between host volumes and creates private files atomically', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cm-worker-'));
  try {
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => persistentWorkerId(join(directory, 'a'))),
    );
    assert.equal(new Set(ids).size, 1);
    assert.equal(await persistentWorkerId(join(directory, 'a')), ids[0]);
    assert.notEqual(await persistentWorkerId(join(directory, 'b')), ids[0]);
    assert.equal((await stat(join(directory, 'a', 'worker-id'))).mode & 0o777, 0o600);
    assert.equal((await stat(join(directory, 'a'))).mode & 0o777, 0o700);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

function browser(
  options: {
    authenticated?: boolean;
    afterLogin?: boolean;
    trusted?: boolean;
    challenge?: boolean;
    status?: number;
  } = {},
) {
  const calls: string[] = [];
  let submitted = false;
  const response = { status: () => options.status ?? 200, headers: () => ({}) };
  const form: any = {
    first() {
      return this;
    },
    count: async () => 1,
    evaluate: async (fn: Function) => {
      if (fn.toString().includes('requestSubmit')) {
        submitted = true;
        calls.push('submit');
        return;
      }
      return options.trusted !== false;
    },
    locator: (selector: string) => ({
      count: async () => 1,
      fill: async (_value: string) => {
        calls.push(selector.includes('userPassword') ? 'password' : 'username');
      },
    }),
  };
  const page = {
    goto: async () => {
      calls.push('navigate');
      return response;
    },
    title: async () => (options.challenge ? 'Just a moment' : 'Cardmarket'),
    url: () => 'https://www.cardmarket.com/en/Pokemon/Login',
    locator: (selector: string) => {
      if (selector.startsWith('form[action$=')) return form;
      if (selector.includes('/Logout'))
        return {
          count: async () =>
            options.authenticated || (submitted && options.afterLogin !== false) ? 1 : 0,
        };
      return { count: async () => 0 };
    },
    waitForNavigation: async () => response,
  } as unknown as Page;
  return { page, calls };
}
const account = configuredAccounts({
  CARDMARKET_USERNAME: 'alice',
  CARDMARKET_PASSWORD: 'test-password',
})[0];

test('anonymous bootstrap never fills or submits credentials; an existing session is reused', async () => {
  const guest = browser();
  const acquire = async () => {
    guest.calls.push('permit');
  };
  assert.equal(
    await bootstrapBrowserSession(guest.page, undefined, acquire, async () => ({})),
    'anonymous',
  );
  assert.deepEqual(guest.calls, ['permit', 'navigate']);
  const ready = browser({ authenticated: true });
  assert.equal(
    await bootstrapBrowserSession(
      ready.page,
      account,
      async () => {},
      async () => ({}),
    ),
    'ready',
  );
  assert.deepEqual(ready.calls, ['navigate']);
  const unexpectedAccount = browser({ authenticated: true });
  await assert.rejects(
    bootstrapBrowserSession(
      unexpectedAccount.page,
      undefined,
      async () => {},
      async () => ({}),
    ),
    /anonymous_session_authenticated/,
  );
  assert.deepEqual(unexpectedAccount.calls, ['navigate']);
});

test('removing credentials starts the separate anonymous profile without inheriting an account block', () => {
  assert.equal(
    anonymousSessionBlocked({ state: 'challenge', accountId: account.accountId }),
    false,
  );
  assert.equal(
    anonymousSessionBlocked({ state: 'login_needed', accountId: account.accountId }),
    false,
  );
  assert.equal(anonymousSessionBlocked({ state: 'challenge', accountId: null }), true);
  assert.equal(anonymousSessionBlocked({ state: 'anonymous', accountId: null }), false);
});

test('configured credentials use one validated normal login POST with a separate request permit', async () => {
  const { page, calls } = browser();
  assert.equal(
    await bootstrapBrowserSession(
      page,
      account,
      async () => {
        calls.push('permit');
      },
      async () => ({}),
    ),
    'ready',
  );
  assert.deepEqual(calls, ['permit', 'navigate', 'username', 'password', 'permit', 'submit']);
});

test('challenge, untrusted login form and rejected password do not loop submissions', async () => {
  for (const [options, expected] of [
    [{ challenge: true }, /challenge/],
    [{ trusted: false }, /login_form_unavailable/],
    [{ afterLogin: false }, /login_needed/],
  ] as const) {
    const { page, calls } = browser(options);
    await assert.rejects(
      bootstrapBrowserSession(
        page,
        account,
        async () => {},
        async () => ({}),
      ),
      expected,
    );
    assert.ok(calls.filter((call) => call === 'submit').length <= 1);
    if ('trusted' in options) assert.ok(!calls.includes('password'));
  }
  const limited = browser({ status: 429 });
  const serviceCalls: string[] = [];
  await assert.rejects(
    bootstrapBrowserSession(
      limited.page,
      account,
      async () => {},
      async (operation) => {
        serviceCalls.push(operation);
      },
    ),
    /rate_limited/,
  );
  assert.deepEqual(serviceCalls, ['cooldown']);
  assert.ok(!limited.calls.includes('submit'));
});
