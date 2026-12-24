import { create } from 'zustand';
import type { MinigameId } from '@juns/engine';
import type { RoomInfo } from './net/protocol';

export type Screen = 'loading' | 'menu' | 'setup' | 'lobby' | 'play' | 'round' | 'final';

export interface HudPlayer {
  id: string;
  name: string;
  color: string;
  you: boolean;
  alive: boolean;
  /** XP somado na partida e o que veio desta rodada. */
  xp: number;
  gained: number;
  place: number;
  /** Colocação só nesta rodada, ou 0 enquanto ela não acaba. */
  roundPlace: number;
  /** Pontos dentro do minijogo, quando ele conta pontos. */
  score: number | null;
}

/** A sala como as telas a veem. */
export interface RoomView extends RoomInfo {
  youId: string;
  host: boolean;
  reconnecting: boolean;
}

export interface HudState {
  screen: Screen;
  paused: boolean;
  error: string | null;
  players: HudPlayer[];
  minigame: MinigameId;
  /** Minijogos desta partida, para o sorteio na tela. */
  drawn: MinigameId[];
  /** Cartaz do próximo minijogo à vista, e por quanto tempo ele começou. */
  poster: number | null;
  phase: string;
  /** Quem está em destaque: preso ao peso, ou com o fuzil. */
  holderId: string | null;
  winnerId: string | null;
  /** Linha de Tiro: vez atual, segundos que faltam, arma pronta e laser perto de você. */
  turn: number;
  turns: number;
  clock: number;
  armed: boolean;
  aimedAt: boolean;
  arrivedId: string | null;
  /** Você está com o olho na luneta. */
  scoped: boolean;
  /** Última notícia da rodada: quem caiu. */
  news: string | null;
  round: number;
  totalRounds: number;
  touch: boolean;
  muted: boolean;
  room: RoomView | null;
  /** Abrindo ou entrando em uma sala. */
  joining: boolean;
  /** Aviso no menu: por que a sala não abriu ou acabou. */
  notice: string | null;
  /** Sem notícias do anfitrião no meio da rodada. */
  unstable: boolean;
}

export const useHud = create<HudState>(() => ({
  screen: 'loading',
  paused: false,
  error: null,
  players: [],
  minigame: 'eletroima',
  drawn: [],
  poster: null,
  phase: 'intro',
  holderId: null,
  winnerId: null,
  turn: 1,
  turns: 1,
  clock: 0,
  armed: false,
  aimedAt: false,
  arrivedId: null,
  scoped: false,
  news: null,
  round: 1,
  totalRounds: 3,
  touch: false,
  muted: false,
  room: null,
  joining: false,
  notice: null,
  unstable: false,
}));
