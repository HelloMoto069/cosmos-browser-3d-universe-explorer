import type { Generate, Request } from '../engine/streaming/generator';

interface Answer {
  id: number;
  answer?: unknown;
  error?: string;
}

/** Starts on the first request, so an engine that is never used costs no thread. */
function lazyWorker(): (request: Request) => Promise<unknown> {
  let send: ReturnType<typeof startWorker> | null = null;
  return (request) => (send ??= startWorker())(request);
}

function startWorker(): (request: Request) => Promise<unknown> {
  const worker = new Worker(new URL('./background.worker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let next = 0;
  let broken: Error | null = null;
  worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error === undefined) job?.resolve(data.answer);
    else job?.reject(new Error(data.error));
  });
  worker.addEventListener('error', (event) => {
    broken = new Error(event.message || 'The background worker did not start');
    for (const job of waiting.values()) job.reject(broken);
    waiting.clear();
  });
  return (request) =>
    new Promise((resolve, reject) => {
      if (broken) return reject(broken);
      const id = next++;
      waiting.set(id, { resolve, reject });
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- workers have no origin argument
      worker.postMessage({ id, request });
    });
}

/** Two background threads: slow pictures must not hold up the stars. */
export function workerGenerate(): Generate {
  const places = lazyWorker();
  const pictures = lazyWorker();
  return (request) => (request.type === 'map' || request.type === 'clouds' ? pictures : places)(request) as never;
}
