import { create } from 'zustand';
import type { MinigameId } from '@juns/engine';
import type { TextKey } from './i18n';
import type { RoomInfo } from './net/protocol';
import { savedAimSpeed, savedGraphics, savedVolume, savedMuted } from './game/settings';
import type { Graphics } from './three/quality';

export type Screen = 'loading' | 'menu' | 'setup' | 'lobby' | 'play' | 'round' | 'final';

export interface HudPlayer {
  id: string;
  name: string;
  color: string;
  you: boolean;
  alive: boolean;
  /** Linha de Tiro: já levou o primeiro tiro. */
  hurt: boolean;
  /** XP somado na partida e o que veio do minijogo que acabou de fechar. */
  xp: number;
  gained: number;
  /** Pontos no minijogo, rodada a rodada, e o que veio desta. */
  points: number;
  roundPoints: number;
  /** Na tela de resultado: do minijogo enquanto ele não fecha, da partida depois. */
  place: number;
  /** Colocação só nesta rodada e só neste minijogo, ou 0 enquanto não acabam. */
  roundPlace: number;
  gamePlace: number;
  /** Pontos dentro da rodada, quando o minijogo conta pontos. */
  score: number | null;
}

/** A sala como as telas a veem. */
export interface RoomView extends RoomInfo {
  /** Código para convidar, vazio na chamada. */
  code: string;
  youId: string;
  host: boolean;
  reconnecting: boolean;
}

export interface HudState {
  screen: Screen;
  paused: boolean;
  error: TextKey | null;
  players: HudPlayer[];
  minigame: MinigameId;
  /** Minijogos que ainda podem sair, para o sorteio na tela. */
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
  /** Quanto sobra do tempo da vez e quanto já carregou da arma, de 0 a 1. */
  timeLeft: number;
  loaded: number;
  armed: boolean;
  aimedAt: boolean;
  arrivedId: string | null;
  /** Você está com o olho na luneta. */
  scoped: boolean;
  /** O navegador soltou o mouse no meio da mira: falta um clique para prender de novo. */
  loose: boolean;
  /** Triagem: o que dizer agora sobre a sua esteira, e quantos erros você tem. */
  cue: 'burn' | 'let' | 'tool' | 'art' | 'faster' | null;
  errors: number;
  /** Última notícia da rodada: quem caiu. */
  news: string | null;
  /** Minijogo atual e total deles na partida; rodada atual e total dela no minijogo. */
  game: number;
  games: number;
  round: number;
  rounds: number;
  /** A última rodada fechou o minijogo e pagou XP. */
  closed: boolean;
  touch: boolean;
  /** A última coisa usada foi um controle. */
  pad: boolean;
  muted: boolean;
  volume: number;
  graphics: Graphics;
  /** Vestiário aberto, por cima do menu ou da sala. */
  dressing: boolean;
  /** Painel de ajustes aberto. */
  settings: boolean;
  /** Velocidade da mira no mouse e no dedo, de 0 a 1. */
  aimSpeed: number;
  room: RoomView | null;
  /** Dentro da chamada do Veyvox: a sala já existe, e não há menu. */
  call: boolean;
  /** Quem passou a mandar na sala no lugar do anfitrião que saiu. */
  heir: string | null;
  /** Abrindo ou entrando em uma sala. */
  joining: boolean;
  /** Aviso no menu: por que a sala não abriu ou acabou. */
  notice: TextKey | null;
  /** Sem notícias da sala no meio da rodada. */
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
  timeLeft: 0,
  loaded: 1,
  armed: false,
  aimedAt: false,
  arrivedId: null,
  scoped: false,
  loose: false,
  cue: null,
  errors: 0,
  news: null,
  game: 1,
  games: 1,
  round: 1,
  rounds: 1,
  closed: false,
  touch: false,
  pad: false,
  muted: savedMuted(),
  volume: savedVolume(),
  graphics: savedGraphics(),
  dressing: false,
  settings: false,
  aimSpeed: savedAimSpeed(),
  room: null,
  call: false,
  heir: null,
  joining: false,
  notice: null,
  unstable: false,
}));
