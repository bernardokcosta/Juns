export type MinigameId = 'eletroima' | 'linha' | 'triagem';

/** O que uma pessoa está fazendo neste instante. */
export interface PlayerInput {
  /** Direção de movimento no plano do chão, módulo até 1. */
  moveX: number;
  moveZ: number;
  /** Direção da mira em radianos, ou null para usar a direção do corpo. */
  aim: number | null;
  /** Inclinação da mira em radianos, negativa para baixo. Só vale para quem mira em primeira pessoa. */
  tilt: number;
  /** O botão principal. Vale a borda de subida, como no outro. */
  action: boolean;
  /** Empurrar quem está perto. Só a Linha de Tiro usa. */
  push: boolean;
}

export const IDLE_INPUT: Readonly<PlayerInput> = { moveX: 0, moveZ: 0, aim: null, tilt: 0, action: false, push: false };

/** Um bloco no chão: centro e metade de cada lado. */
export interface Block {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
}

export interface Cover extends Block {
  height: number;
  kind: 'wall' | 'car' | 'container' | 'crates' | 'pipe';
}

/** O que toda pessoa tem, em qualquer minijogo. Tempos em segundos. */
interface Body {
  x: number;
  z: number;
  face: number;
  alive: boolean;
  /** Tempo até poder usar o botão principal de novo. */
  coolIn: number;
  prevAction: boolean;
}

interface Runner extends Body {
  /** Velocidade de corrida (já suavizada) e a de trombadas, que some sozinha. */
  walkX: number;
  walkZ: number;
  knockX: number;
  knockZ: number;
  stun: number;
}

export interface ImaPlayer extends Runner {
  /** Tempo de bote que ainda falta. */
  lunge: number;
  tired: number;
  /** Acabou de passar o peso: ainda não pode receber de volta. */
  safeIn: number;
  /** 0 enquanto vivo. */
  place: number;
}

export interface LinhaPlayer extends Runner {
  /** Já levou o primeiro tiro. */
  hurt: boolean;
  prevPush: boolean;
  /** 0 em pé, 1 abaixado. */
  low: number;
  /** Tempo de mergulho e de chão que ainda falta. */
  dive: number;
  down: number;
  pushIn: number;
  points: number;
}

export interface TriagemPlayer extends Body {
  errors: number;
  /** Próxima peça a chegar ao alçapão. */
  next: number;
  /** Um bit por peça recente que caiu, da mais nova para a mais antiga. */
  burnt: number;
  hits: number;
  wait: number;
}

interface State<Phase extends string, Player> {
  phase: Phase;
  /** Verdadeiro quando a rodada acabou e a animação final já passou. */
  done: boolean;
  /** Segundos dentro da fase e duração dela. */
  t: number;
  duration: number;
  winner: number;
  players: Player[];
}

export interface EletroimaState extends State<'intro' | 'pick' | 'chase' | 'strike' | 'over', ImaPlayer> {
  cycle: number;
  /** Quem está preso ao peso, ou -1. Continua apontando para a vítima no `strike`. */
  holder: number;
  /** O próximo sorteado, durante o `pick`. */
  picked: number;
  /** Quanto a tensão já subiu, de 0 a 1. Serve para luz e som sem entregar a hora certa. */
  dread: number;
}

export interface LinhaState extends State<'ready' | 'run' | 'end' | 'over', LinhaPlayer> {
  /** Quem atira em cada vez, e a vez atual. */
  order: number[];
  turn: number;
  yaw: number;
  pitch: number;
  /** Para onde o fuzil aponta de verdade, com o balanço da respiração. */
  aimYaw: number;
  aimPitch: number;
  reload: number;
  age: number;
  arrived: number;
}

export interface TriagemState extends State<'ready' | 'run' | 'over', TriagemPlayer> {
  /** Semente das peças. */
  rng: number;
  /** Quanto as esteiras já andaram: a sua, e a dos outros como eles aparecem. */
  travel: number;
  travelSeen: number;
}

export interface States {
  eletroima: EletroimaState;
  linha: LinhaState;
  triagem: TriagemState;
}
export type AnyState = States[MinigameId];

type Win = { type: 'win'; player: number };
type Phased<S extends { phase: string }> = { type: 'phase'; phase: S['phase'] };

export type EletroimaEvent =
  | Phased<EletroimaState>
  | Win
  | { type: 'chosen' | 'lunge' | 'caught'; player: number }
  | { type: 'pass' | 'shove'; player: number; target: number };

export type LinhaEvent =
  | Phased<LinhaState>
  | Win
  | { type: 'dive' | 'wound' | 'hit' | 'push' | 'boom' | 'arrive' | 'cleared'; player: number }
  | { type: 'shot'; player: number; x: number; y: number; z: number }
  | { type: 'shove'; player: number; target: number };

export type TriagemEvent =
  | Phased<TriagemState>
  | Win
  | { type: 'burn'; player: number; item: number; ok: boolean }
  | { type: 'miss'; player: number; item: number }
  | { type: 'pull' | 'doom'; player: number };

export type AnyEvent = EletroimaEvent | LinhaEvent | TriagemEvent;

/** O que quem monta a partida escolhe: quais minijogos entram e quantas rodadas cada um tem. */
export interface MatchPlan {
  pool: MinigameId[];
  rounds: Record<MinigameId, number>;
}

export interface Standing {
  xp: number;
  /** Minijogos vencidos. */
  wins: number;
  /** Pontos no minijogo atual, somados rodada a rodada. */
  points: number;
  /** Colocação na última rodada e os pontos que ela deu, ou 0 antes da primeira. */
  lastPlace: number;
  lastPoints: number;
  /** XP recebido no último minijogo terminado. */
  gained: number;
}

export interface Spot {
  game: number;
  round: number;
}

/** A partida inteira, com as contas já feitas. Pessoas são números na ordem dos lugares. */
export interface MatchView {
  games: { id: MinigameId; rounds: number }[];
  /** Rodadas já terminadas, somando todos os minijogos. */
  finished: number;
  players: Standing[];
  /** A rodada que vai ser jogada, e a última que terminou. */
  next: Spot;
  last: Spot;
  over: boolean;
  /** A última rodada fechou um minijogo e pagou XP. */
  closed: boolean;
  /** As pessoas do primeiro ao último lugar, no minijogo e na partida. */
  inGame: number[];
  table: number[];
}
