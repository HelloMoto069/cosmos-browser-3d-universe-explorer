import type { LoadHeights } from '../engine/terrain/ground';

/** Fetches a file of real heights and unpacks it. The browser keeps the packed file in its cache. */
export const loadHeights: LoadHeights = async (id) => {
  const response = await fetch(`${import.meta.env.BASE_URL}data/heights/${id}.bin`);
  if (!response.ok || !response.body) throw new Error(`Heights of ${id}: ${response.status}`);
  const unpacked = response.body.pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(unpacked).arrayBuffer());
};
