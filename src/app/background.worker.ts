import { buffersOf, Generator, type Request } from '../engine/streaming/generator';

/** Makes stars, galaxies and maps away from the main thread. */
const generator = new Generator();
self.addEventListener('message', ({ data }: MessageEvent<{ id: number; request: Request }>) => {
  try {
    const answer = generator.run(data.request);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- workers have no origin argument
    self.postMessage({ id: data.id, answer }, { transfer: buffersOf(answer) });
  } catch (error) {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- as above
    self.postMessage({ id: data.id, error: String(error) });
  }
});
