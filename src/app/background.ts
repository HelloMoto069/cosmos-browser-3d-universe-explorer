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

const cores = navigator.hardwareConcurrency || 4;
/** Threads that make ground. Phones get one. */
const GROUND_THREADS = window.matchMedia('(pointer: coarse)').matches || cores < 4 ? 1 : 2;

/** Shares ground patches between threads. Height maps go to all of them. */
function groundWorkers(): (request: Request) => Promise<unknown> {
  const threads = Array.from({ length: GROUND_THREADS }, () => ({ run: lazyWorker(), busy: 0 }));
  return async (request) => {
    if (request.type === 'grid') return (await Promise.all(threads.map((t) => t.run(request))))[0];
    const thread = threads.reduce((a, b) => (b.busy < a.busy ? b : a));
    thread.busy++;
    try {
      return await thread.run(request);
    } finally {
      thread.busy--;
    }
  };
}

/** Separate background threads: slow pictures must not hold up the stars, nor stars the ground. */
export function workerGenerate(): Generate {
  const places = lazyWorker();
  const pictures = lazyWorker();
  const ground = groundWorkers();
  const orbits = lazyWorker();
  const by = { stars: places, galaxies: places, map: pictures, clouds: pictures, globe: pictures, grid: ground, patch: ground, orbits };
  return (request) => by[request.type](request) as never;
}
