import { create } from 'zustand';
import type { MagnetPhase } from '@juns/engine';
import type { RoomInfo } from './net/protocol';

export type Screen = 'loading' | 'menu' | 'lobby' | 'play' | 'round' | 'final';
export type ActionHint = 'pickup' | 'throw' | 'shove' | null;

export interface HudPlayer {
  id: string;
  name: string;
  color: string;
  you: boolean;
  alive: boolean;
  metal: number;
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
  phase: MagnetPhase;
  targetId: string | null;
  locked: boolean;
  winnerId: string | null;
  round: number;
  totalRounds: number;
  hint: ActionHint;
  nearPost: boolean;
  holding: boolean;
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
  targetId: null,
  locked: false,
  winnerId: null,
  round: 1,
  totalRounds: 3,
  hint: null,
  nearPost: false,
  holding: false,
  touch: false,
  muted: false,
  room: null,
  joining: false,
  notice: null,
  unstable: false,
}));
