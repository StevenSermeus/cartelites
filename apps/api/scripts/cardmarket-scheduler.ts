import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const enabled = process.env.CARDMARKET_WORKER_ENABLED === 'true';
const minute = 60_000;
let stopping = false;
let child: ChildProcess | undefined;
const stopController = new AbortController();

function stop() {
  if (stopping) return;
  stopping = true;
  stopController.abort();
  if (child?.pid) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);

async function run(command: 'plan' | 'prune'): Promise<boolean> {
  if (stopping) return false;
  const task = spawn('pnpm', ['--dir', 'apps/api', `market-worker:${command}`], {
    stdio: 'inherit',
    env: process.env,
    detached: true,
  });
  child = task;
  return await new Promise<boolean>((resolve) => {
    task.once('error', () => resolve(false));
    task.once('exit', (code) => resolve(code === 0));
  }).finally(() => {
    if (child === task) child = undefined;
  });
}

async function wait(ms: number) {
  try {
    await sleep(ms, undefined, { signal: stopController.signal });
  } catch (error) {
    if (!(error instanceof Error && error.name === 'AbortError')) throw error;
  }
}

async function main() {
  if (!enabled) {
    console.info(JSON.stringify({ event: 'scheduler-idle', enabled: false }));
    while (!stopping) await wait(minute);
    return;
  }
  if (!process.env.CONVEX_URL || (process.env.CARDMARKET_WORKER_SERVICE_SECRET ?? '').length < 32)
    throw new Error('Cardmarket scheduler needs CONVEX_URL and a dedicated worker service secret.');

  console.info(JSON.stringify({ event: 'scheduler-ready', enabled: true }));
  let prunedDate = '';
  while (!stopping) {
    const now = new Date();
    if (!(await run('plan')) && !stopping)
      console.warn(JSON.stringify({ event: 'scheduled-command-failed', command: 'plan' }));

    const currentDate = now.toISOString().slice(0, 10);
    if (now.getUTCHours() >= 3 && prunedDate !== currentDate) {
      if (await run('prune')) prunedDate = currentDate;
      else if (!stopping)
        console.warn(JSON.stringify({ event: 'scheduled-command-failed', command: 'prune' }));
    }
    await wait(minute - (Date.now() % minute));
  }
}

main().catch(() => {
  console.error('Cardmarket scheduler stopped. Check local configuration and backend connectivity.');
  process.exitCode = 1;
});
