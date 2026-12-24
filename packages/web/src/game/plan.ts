import { drawOrder, MAX_GAME_ROUNDS, MINIGAME_IDS, MINIGAMES, type MatchGame, type MinigameId } from '@juns/engine';

/** O que quem monta a partida escolhe: quais minijogos entram e quantas rodadas cada um tem. */
export interface MatchPlan {
  pool: MinigameId[];
  rounds: Record<MinigameId, number>;
}

const suggested = () => Object.fromEntries(MINIGAME_IDS.map((id) => [id, MINIGAMES[id].rounds])) as Record<MinigameId, number>;
export const DEFAULT_PLAN: MatchPlan = { pool: [...MINIGAME_IDS], rounds: suggested() };

/** Limpa um plano vindo da rede ou guardado no navegador. */
export function readPlan(raw: unknown): MatchPlan | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { pool, rounds } = raw as Record<string, unknown>;
  if (!Array.isArray(pool)) return null;
  const known = MINIGAME_IDS.filter((id) => pool.includes(id));
  if (known.length === 0) return null;
  const clean = suggested();
  if (typeof rounds === 'object' && rounds !== null) {
    for (const id of MINIGAME_IDS) {
      const n = (rounds as Record<string, unknown>)[id];
      if (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= MAX_GAME_ROUNDS) clean[id] = n as number;
    }
  }
  return { pool: known, rounds: clean };
}

export function drawGames(plan: MatchPlan, seed: number): MatchGame[] {
  return drawOrder(plan.pool, seed).map((id) => ({ id, rounds: plan.rounds[id] }));
}
