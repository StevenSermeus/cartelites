import { useCallback, useEffect, useRef, useState } from 'react';
import type { PhotoRecognition } from '../../../modules/cardcorpus-runtime/recognitionEngine';
import type { AttachmentFile } from '../../data/apiRepository';
import type { ScanDebugReport } from './ScanTimings';

export type ScanJob = {
  id: number;
  photo: AttachmentFile;
  captureMs?: number;
  status: 'queued' | 'running' | 'done' | 'error';
  result?: PhotoRecognition;
  debug?: ScanDebugReport;
  error?: string;
};
export type ScanJobOutput = { result: PhotoRecognition; debug?: ScanDebugReport };
/** Photos waiting or in analysis; capture pauses beyond this so the backlog stays reviewable. */
export const MAX_PENDING_SCANS = 5;
/** Card selections are keyed per photo; a photo holds at most 24 cards. */
export const cardKey = (jobId: number, cardIndex: number) => jobId * 100 + cardIndex;
export const jobOfCard = (key: number) => Math.floor(key / 100);

/** Recognizes captured photos one at a time in the background while capture continues. */
export function useScanQueue(
  run: (job: ScanJob, signal: AbortSignal) => Promise<ScanJobOutput>,
  paused: boolean,
) {
  const [jobs, setJobs] = useState<ScanJob[]>([]);
  const jobsRef = useRef<ScanJob[]>([]);
  const nextId = useRef(1);
  const active = useRef<{ id: number; controller: AbortController } | null>(null);
  const runRef = useRef(run);
  runRef.current = run;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const mounted = useRef(true);
  const update = useCallback((change: (jobs: ScanJob[]) => ScanJob[]) => {
    jobsRef.current = change(jobsRef.current);
    if (mounted.current) setJobs(jobsRef.current);
  }, []);
  const patch = useCallback(
    (id: number, values: Partial<ScanJob>) =>
      update((list) => list.map((job) => (job.id === id ? { ...job, ...values } : job))),
    [update],
  );
  const pump = useCallback(async () => {
    if (active.current || pausedRef.current || !mounted.current) return;
    const job = jobsRef.current.find((item) => item.status === 'queued');
    if (!job) return;
    const controller = new AbortController();
    active.current = { id: job.id, controller };
    patch(job.id, { status: 'running', error: undefined });
    try {
      const output = await runRef.current(job, controller.signal);
      if (!controller.signal.aborted)
        patch(job.id, { status: 'done', result: output.result, debug: output.debug });
    } catch (e) {
      // An interrupted analysis goes back to the queue; removal already dropped the job.
      if (controller.signal.aborted) patch(job.id, { status: 'queued' });
      else
        patch(job.id, {
          status: 'error',
          error: e instanceof Error ? e.message : 'La reconnaissance a échoué.',
        });
    } finally {
      active.current = null;
      void pump();
    }
  }, [patch]);
  useEffect(() => {
    if (paused) active.current?.controller.abort();
    else void pump();
  }, [paused, pump]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.controller.abort();
    };
  }, []);
  const enqueue = useCallback(
    (photo: AttachmentFile, captureMs?: number) => {
      const id = nextId.current++;
      update((list) => [...list, { id, photo, captureMs, status: 'queued' }]);
      void pump();
      return id;
    },
    [pump, update],
  );
  const remove = useCallback(
    (id: number) => {
      if (active.current?.id === id) active.current.controller.abort();
      update((list) => list.filter((job) => job.id !== id));
    },
    [update],
  );
  const retry = useCallback(
    (id: number) => {
      patch(id, { status: 'queued', error: undefined, result: undefined, debug: undefined });
      void pump();
    },
    [patch, pump],
  );
  /** Restarts the analysis in progress, e.g. after the languages or the pack changed. */
  const restartActive = useCallback(() => active.current?.controller.abort(), []);
  const clear = useCallback(() => {
    active.current?.controller.abort();
    update(() => []);
  }, [update]);
  const pending = jobs.filter((job) => job.status === 'queued' || job.status === 'running').length;
  return { jobs, pending, enqueue, remove, retry, restartActive, clear };
}
