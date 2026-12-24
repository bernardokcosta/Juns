/** Partida: cada minijogo sai uma vez só, com as próprias rodadas, e paga XP quando termina. */
import { hashSeed, randInt } from './rng';
import type { MinigameId } from './types';

export interface MatchPlayer {
  id: string;
  xp: number;
  /** Minijogos vencidos. */
  wins: number;
  /** Pontos no minijogo atual, somados rodada a rodada. */
  points: number;
  /** Colocação na última rodada, ou 0 antes da primeira. */
  lastPlace: number;
  /** XP recebido no último minijogo terminado. */
  gained: number;
}

export interface MatchGame {
  id: MinigameId;
  rounds: number;
}

export interface MatchState {
  /** Os minijogos na ordem sorteada, sem repetir. */
  games: MatchGame[];
  /** Rodadas já terminadas, somando todos os minijogos. */
  finished: number;
  players: MatchPlayer[];
}

export const MAX_GAME_ROUNDS = 5;

/** Sorteia a ordem dos minijogos. */
export function drawOrder<T>(pool: readonly T[], seed: string | number): T[] {
  const holder = { rng: hashSeed(`sorteio:${seed}`) };
  const order = [...pool];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randInt(holder, 0, i);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

export function createMatch(playerIds: readonly string[], games: readonly MatchGame[]): MatchState {
  return {
    games: games.map((g) => ({ ...g })),
    finished: 0,
    players: playerIds.map((id) => ({ id, xp: 0, wins: 0, points: 0, lastPlace: 0, gained: 0 })),
  };
}

export interface MatchSpot {
  /** Posição do minijogo na partida e da rodada dentro dele, contando do zero. */
  game: number;
  round: number;
  id: MinigameId;
  rounds: number;
}

/** Onde cai a rodada de número `index` da partida. */
export function spotOf(match: MatchState, index: number): MatchSpot {
  let round = index;
  for (let game = 0; game < match.games.length; game++) {
    const { id, rounds } = match.games[game]!;
    if (round < rounds) return { game, round, id, rounds };
    round -= rounds;
  }
  throw new Error('a partida já acabou');
}

/** A última rodada terminada fechou um minijogo? */
export function closedGame(match: MatchState): boolean {
  if (match.finished === 0) return false;
  const { round, rounds } = spotOf(match, match.finished - 1);
  return round === rounds - 1;
}

/** Todo minijogo vale o mesmo: 100 para quem vence, 10 para o último e o resto dividido entre os dois. */
export function xpForPlace(place: number, playerCount: number): number {
  if (place === 1) return 100;
  return Math.round((10 + (60 * (playerCount - place)) / (playerCount - 1)) / 5) * 5;
}

/** Cada rodada vale um ponto por pessoa que ficou atrás, e mais um para quem vence. */
export function pointsForPlace(place: number, playerCount: number): number {
  return playerCount - place + (place === 1 ? 1 : 0);
}

/** Classificação dentro do minijogo: no empate, vale a última rodada. */
export function gameStandings(match: MatchState): MatchPlayer[] {
  return [...match.players].sort((a, b) => b.points - a.points || a.lastPlace - b.lastPlace);
}

export function settleRound(match: MatchState, placements: readonly string[]): void {
  if (isMatchOver(match)) return;
  const { round } = spotOf(match, match.finished);
  for (const p of match.players) {
    if (round === 0) p.points = 0;
    p.gained = 0;
    p.lastPlace = placements.indexOf(p.id) + 1;
    p.points += pointsForPlace(p.lastPlace, placements.length);
  }
  match.finished++;
  if (!closedGame(match)) return;
  gameStandings(match).forEach((p, index) => {
    p.gained = xpForPlace(index + 1, match.players.length);
    p.xp += p.gained;
    if (index === 0) p.wins++;
  });
}

export function totalRounds(match: MatchState): number {
  return match.games.reduce((sum, g) => sum + g.rounds, 0);
}

export function isMatchOver(match: MatchState): boolean {
  return match.finished >= totalRounds(match);
}

/** Desempate: mais minijogos vencidos, depois quem foi melhor no último. */
export function standings(match: MatchState): MatchPlayer[] {
  return [...match.players].sort((a, b) => b.xp - a.xp || b.wins - a.wins || b.gained - a.gained || b.points - a.points || a.lastPlace - b.lastPlace);
}
