/** Partida: uma sequência de minijogos que somam XP por colocação. */
import { hashSeed, randInt } from './rng';
import type { MinigameId } from './types';

export interface MatchPlayer {
  id: string;
  xp: number;
  wins: number;
  lastPlace: number;
}

export interface MatchState {
  /** O minijogo de cada rodada, já sorteado. */
  rounds: MinigameId[];
  /** Rodadas já terminadas. */
  finished: number;
  players: MatchPlayer[];
}

export const MAX_ROUNDS = 10;

/** Sorteia a sequência: ninguém repete antes de todos saírem, nem na virada de um sorteio para o outro. */
export function drawRounds(pool: readonly MinigameId[], count: number, seed: string | number): MinigameId[] {
  const holder = { rng: hashSeed(`sorteio:${seed}`) };
  const rounds: MinigameId[] = [];
  let bag: MinigameId[] = [];
  while (rounds.length < count) {
    if (bag.length === 0) bag = [...pool];
    const last = rounds.at(-1);
    const free = bag.length > 1 ? bag.filter((id) => id !== last) : bag;
    const next = free[randInt(holder, 0, free.length - 1)]!;
    bag.splice(bag.indexOf(next), 1);
    rounds.push(next);
  }
  return rounds;
}

export function createMatch(playerIds: readonly string[], rounds: readonly MinigameId[]): MatchState {
  return {
    rounds: [...rounds],
    finished: 0,
    players: playerIds.map((id) => ({ id, xp: 0, wins: 0, lastPlace: 0 })),
  };
}

/** Todo minijogo vale o mesmo: 100 para quem vence, 10 para o último e o resto dividido entre os dois. */
export function xpForPlace(place: number, playerCount: number): number {
  if (place === 1) return 100;
  return Math.round((10 + (60 * (playerCount - place)) / (playerCount - 1)) / 5) * 5;
}

export function settleRound(match: MatchState, placements: readonly string[]): void {
  if (isMatchOver(match)) return;
  placements.forEach((id, index) => {
    const player = match.players.find((p) => p.id === id);
    if (!player) return;
    const place = index + 1;
    player.xp += xpForPlace(place, placements.length);
    player.lastPlace = place;
    if (place === 1) player.wins++;
  });
  match.finished++;
}

export function isMatchOver(match: MatchState): boolean {
  return match.finished >= match.rounds.length;
}

/** Desempate: mais vitórias, depois quem foi melhor na última rodada. */
export function standings(match: MatchState): MatchPlayer[] {
  return [...match.players].sort((a, b) => b.xp - a.xp || b.wins - a.wins || a.lastPlace - b.lastPlace);
}
