import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { SignatureSubmission } from '../src/signatureSubmission';

test('lost response freezes wire payload; retry preserves the original signatures', async () => {
  const submission = new SignatureSubmission();
  const bodies: string[] = [];
  const post = async (attempt: { body: string }) => {
    bodies.push(attempt.body);
    if (bodies.length === 1) throw new Error('network');
    return { id: 'receipt', signedAt: 123 };
  };
  await assert.rejects(
    submission.submit(
      'receipt',
      'original',
      post,
      async () => [],
      async () => {},
    ),
  );
  await submission.submit(
    'receipt',
    'redrawn',
    post,
    async () => [],
    async () => {},
  );
  assert.deepEqual(bodies, ['original', 'original']);
});

test('post-commit archive failure reconciles and retries archive without another sign or email POST', async () => {
  const submission = new SignatureSubmission();
  const row = { id: 'receipt', signedAt: 123 };
  let posts = 0;
  let archiveCalls = 0;
  await assert.rejects(
    submission.submit(
      'receipt',
      'original',
      async () => {
        posts++;
        throw Object.assign(new Error('archive'), { code: 'ARCHIVE_UNAVAILABLE' });
      },
      async () => [row],
      async () => {
        archiveCalls++;
        throw new Error('storage offline');
      },
    ),
  );
  assert.equal(submission.signed, true);
  assert.equal(submission.attempt?.body, 'original');
  assert.deepEqual(
    await submission.reconcile(
      async () => [row],
      async () => {
        archiveCalls++;
      },
    ),
    row,
  );
  assert.equal(posts, 1);
  assert.equal(archiveCalls, 2);
});

test('explicit pre-commit validation rejection unlocks only an unambiguous initial attempt', async () => {
  const submission = new SignatureSubmission();
  const reject = async () => {
    throw Object.assign(new Error('invalid'), { code: 'INVALID_SIGNATURE' });
  };
  await assert.rejects(
    submission.submit(
      'receipt',
      'original',
      reject,
      async () => [],
      async () => {},
    ),
  );
  assert.equal(submission.attempt, null);
  await assert.rejects(
    submission.submit(
      'receipt',
      'original',
      async () => {
        throw new Error('network');
      },
      async () => [],
      async () => {},
    ),
  );
  await assert.rejects(
    submission.submit(
      'receipt',
      'changed',
      reject,
      async () => [],
      async () => {},
    ),
  );
  assert.equal(submission.attempt?.body, 'original');
});

test('unrelated signed versions cannot resolve the attempted receipt', async () => {
  const submission = new SignatureSubmission();
  await assert.rejects(
    submission.submit(
      'receipt',
      'original',
      async () => {
        throw new Error('network');
      },
      async () => [{ id: 'previous', signedAt: 1 }],
      async () => assert.fail('wrong archive'),
    ),
  );
  assert.equal(submission.signed, false);
});
