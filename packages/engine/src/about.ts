import { tools } from './module';
import type { AnyEvent, Block, Cover, MatchPlan, MinigameId } from './types';

interface Vec {
  x: number;
  z: number;
}

/** O que o módulo conta de si: nada daqui se repete em TypeScript. */
interface About {
  hz: number;
  protocol: number;
  minPlayers: number;
  maxPlayers: number;
  maxRounds: number;
  reelSeconds: number;
  events: [type: AnyEvent['type'], fields: string[]][];
  games: Record<MinigameId, { rounds: number; phases: string[] }>;
  eletroima: { ARENA: { halfX: number; halfZ: number }; BLOCKS: Block[]; CRUSHER: Vec };
  linha: {
    EYE: Vec & { y: number };
    COVERS: Cover[];
    GOAL_Z: number;
    YAW_LIMIT: number;
    PITCH_MIN: number;
    PITCH_MAX: number;
    DIVE_SECONDS: number;
    DOWN_SECONDS: number;
  };
  triagem: {
    BELT: { startZ: number; endZ: number; halfX: number; height: number };
    GATE: { from: number; to: number };
    LANE_WIDTH: number;
    MAX_ERRORS: number;
    SPACING: number;
    LOOKS: number;
  };
}

export const about = tools.readJson<About>(tools.go.page_about());

/** Passos por segundo. */
export const SIM_HZ = about.hz;
export const PROTOCOL = about.protocol;
export const MIN_PLAYERS = about.minPlayers;
export const MAX_PLAYERS = about.maxPlayers;
export const MAX_GAME_ROUNDS = about.maxRounds;
/** Tempo do sorteio na tela, antes de o cartaz mostrar a regra. */
export const REEL_SECONDS = about.reelSeconds;
/** Todos os minijogos, na ordem em que aparecem para escolher. */
export const MINIGAME_IDS = ['eletroima', 'linha', 'triagem'] as const satisfies readonly MinigameId[];

// Cada minijogo tem as próprias medidas, com nomes que se repetem entre eles.
export const IMA = about.eletroima;
export const LINHA = about.linha;
export const TRIAGEM = about.triagem;

/** Quantas rodadas equilibram a duração de cada minijogo com a dos outros. */
export function suggestedPlan(): MatchPlan {
  const { eletroima, linha, triagem } = about.games;
  return { pool: [...MINIGAME_IDS], rounds: { eletroima: eletroima.rounds, linha: linha.rounds, triagem: triagem.rounds } };
}
