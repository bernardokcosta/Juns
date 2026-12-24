import { MAX_ROUNDS, MINIGAME_IDS, type MinigameId } from '@juns/engine';

/** O que quem monta a partida escolhe. Um minijogo só, ou sorteio entre os marcados. */
export interface MatchPlan {
  pool: MinigameId[];
  rounds: number;
}

export const ROUND_CHOICES = [3, 5, MAX_ROUNDS] as const;
export const DEFAULT_PLAN: MatchPlan = { pool: [...MINIGAME_IDS], rounds: 3 };

/** Limpa um plano vindo da rede ou guardado no navegador. */
export function readPlan(raw: unknown): MatchPlan | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { pool, rounds } = raw as Record<string, unknown>;
  if (!Array.isArray(pool) || !ROUND_CHOICES.includes(rounds as never)) return null;
  const known = MINIGAME_IDS.filter((id) => pool.includes(id));
  return known.length > 0 ? { pool: known, rounds: rounds as number } : null;
}
