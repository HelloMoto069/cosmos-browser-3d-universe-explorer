import type { StarText } from '../engine/stars/format';
import { StarCatalog } from '../engine/stars/catalog';

async function get(file: string): Promise<Response> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return response;
}

export async function loadStars(): Promise<StarCatalog> {
  const [binary, text] = await Promise.all([
    get('stars.bin').then((r) => r.arrayBuffer()),
    get('star-names.json').then((r) => r.json() as Promise<StarText>),
  ]);
  return new StarCatalog(binary, text);
}
