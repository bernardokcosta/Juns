/** Partida: uma sequência de rodadas com pontos por colocação. */

export interface MatchPlayer {
  id: string;
  points: number;
  wins: number;
  lastPlace: number;
}

export interface MatchState {
  totalRounds: number;
  /** Rodadas já terminadas. */
  finished: number;
  players: MatchPlayer[];
}

export function createMatch(playerIds: readonly string[], totalRounds: number): MatchState {
  return {
    totalRounds,
    finished: 0,
    players: playerIds.map((id) => ({ id, points: 0, wins: 0, lastPlace: 0 })),
  };
}

/** A dois a rodada acaba na primeira presa, então a partida tem mais rodadas. */
export function roundsFor(playerCount: number): number {
  return playerCount === 2 ? 5 : 3;
}

/** Quem fica em último não pontua; vencer vale um ponto a mais. */
export function pointsForPlace(place: number, playerCount: number): number {
  return playerCount - place + (place === 1 ? 1 : 0);
}

export function settleRound(match: MatchState, placements: readonly string[]): void {
  if (isMatchOver(match)) return;
  placements.forEach((id, index) => {
    const player = match.players.find((p) => p.id === id);
    if (!player) return;
    const place = index + 1;
    player.points += pointsForPlace(place, placements.length);
    player.lastPlace = place;
    if (place === 1) player.wins++;
  });
  match.finished++;
}

export function isMatchOver(match: MatchState): boolean {
  return match.finished >= match.totalRounds;
}

/** Desempate: mais vitórias, depois quem foi melhor na última rodada. */
export function standings(match: MatchState): MatchPlayer[] {
  return [...match.players].sort(
    (a, b) => b.points - a.points || b.wins - a.wins || a.lastPlace - b.lastPlace,
  );
}
