import { MAX_GAME_ROUNDS, MINIGAME_IDS, suggestedPlan, type MatchPlan } from '@juns/engine';

export type { MatchPlan };

/** Limpa um plano vindo da rede ou guardado no navegador. */
export function readPlan(raw: unknown): MatchPlan | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { pool, rounds } = raw as Record<string, unknown>;
  if (!Array.isArray(pool)) return null;
  const known = MINIGAME_IDS.filter((id) => pool.includes(id));
  if (known.length === 0) return null;
  const clean = suggestedPlan().rounds;
  if (typeof rounds === 'object' && rounds !== null) {
    for (const id of MINIGAME_IDS) {
      const n = (rounds as Record<string, unknown>)[id];
      if (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_GAME_ROUNDS) clean[id] = n as number;
    }
  }
  return { pool: known, rounds: clean };
}
