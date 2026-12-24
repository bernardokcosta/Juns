/**
 * Sorteio determinístico (mulberry32). O estado é um número guardado dentro do
 * estado da partida, que assim continua sendo JSON puro e pode viajar pela rede.
 * Nunca usar Math.random na engine.
 */
export interface RngHolder {
  rng: number;
}

export function hashSeed(input: string | number): number {
  const text = String(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0 || 0x9e3779b9;
}

/** Próximo número em [0, 1). */
export function rand(holder: RngHolder): number {
  holder.rng = (holder.rng + 0x6d2b79f5) | 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randRange(holder: RngHolder, min: number, max: number): number {
  return min + rand(holder) * (max - min);
}

export function randInt(holder: RngHolder, min: number, max: number): number {
  return min + Math.floor(rand(holder) * (max - min + 1));
}
