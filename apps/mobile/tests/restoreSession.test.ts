import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreSession } from '../src/auth/restoreSession';

test('no saved session goes directly to login without a server request', async () => {
  assert.equal(await restoreSession({
    readToken: async () => null,
    verify: async () => { throw new Error('Must not request'); },
    clear: async () => { throw new Error('Must not clear'); },
  }), false);
});

test('workspace remains gated until the server confirms the session', async () => {
  let confirm!: (value: { ok: boolean; status: number }) => void;
  const response = new Promise<{ ok: boolean; status: number }>(resolve => { confirm = resolve; });
  let finished = false;
  const result = restoreSession({ readToken: async () => 'saved-token', verify: () => response,
    clear: async () => { throw new Error('Must not clear'); },
  }).then(value => { finished = true; return value; });
  await Promise.resolve();
  assert.equal(finished, false);
  confirm({ ok: true, status: 200 });
  assert.equal(await result, true);
});

test('expired or revoked session is cleared before opening login', async () => {
  let cleared = false;
  assert.equal(await restoreSession({
    readToken: async () => 'expired-token', verify: async () => ({ ok: false, status: 401 }),
    clear: async () => { cleared = true; },
  }), false);
  assert.equal(cleared, true);
});

test('network and server failures preserve the session for retry', async () => {
  for (const verify of [
    async () => { throw new Error('Offline'); },
    async () => ({ ok: false, status: 503 }),
  ]) {
    let cleared = false;
    await assert.rejects(restoreSession({ readToken: async () => 'saved-token', verify,
      clear: async () => { cleared = true; },
    }));
    assert.equal(cleared, false);
  }
});
