import { create } from 'zustand';
import type { ImaPhase } from '@juns/engine';
import type { RoomInfo } from './net/protocol';

export type Screen = 'loading' | 'menu' | 'lobby' | 'play' | 'round' | 'final';

export interface HudPlayer {
  id: string;
  name: string;
  color: string;
  you: boolean;
  alive: boolean;
  points: number;
  gained: number;
  place: number;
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
  phase: ImaPhase;
  /** Quem está preso ao peso, ou a vítima enquanto o ímã a leva. */
  holderId: string | null;
  winnerId: string | null;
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
  phase: 'intro',
  holderId: null,
  winnerId: null,
  round: 1,
  totalRounds: 3,
  touch: false,
  muted: false,
  room: null,
  joining: false,
  notice: null,
  unstable: false,
}));
