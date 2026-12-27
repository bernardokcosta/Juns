import {
  MINIGAMES,
  packInput,
  SIM_DT,
  unpackInput,
  type AnyEvent,
  type AnyState,
  type MatchState,
  type MinigameId,
  type PackedInput,
  type PlayerInput,
} from '@juns/engine';
import type { Contestant } from '../game/roster';
import { LONGEST_FRAME, posesOf, type PlaySession, type Pose } from '../game/session';
import type { Bytes } from './bytes';
import { MAX_INPUTS_PER_PACKET, writeInputs, type SnapshotPacket } from './protocol';

/** Sem notícias do anfitrião, a previsão para depois deste tanto de passos. */
const MAX_AHEAD = 45;
/** Acima disto (em metros) a correção vai direto, sem deslizar. */
const SNAP_DISTANCE = 3;
/** Quanto da sua correção some por segundo. */
const OWN_FADE = 12;
/** Força da mola que leva os outros ao lugar certo. */
const OTHERS_SPRING = 8;
/** Passos em que se supõe que os outros seguem na mesma direção. Depois disso param, em vez de sair correndo. */
const TRUST_OTHERS = 10;

/** O caminho das entradas até o anfitrião. */
export interface Uplink {
  send(bytes: Bytes): boolean;
  /** Falso pelo servidor da chamada: lá, menos pacotes chegam mais cedo. */
  direct(): boolean;
}

function fade(shift: Pose, dt: number): void {
  const k = Math.exp(-dt * OWN_FADE);
  shift.x *= k;
  shift.z *= k;
}

/** Mola sem balanço: a correção acelera e freia como quem anda, em vez de arrancar de uma vez. */
function settle(shift: Pose, speed: Pose, dt: number): void {
  const k = Math.exp(-OTHERS_SPRING * dt);
  for (const axis of ['x', 'z'] as const) {
    const pull = speed[axis] + OTHERS_SPRING * shift[axis];
    shift[axis] = (shift[axis] + pull * dt) * k;
    speed[axis] = (speed[axis] - OTHERS_SPRING * pull * dt) * k;
  }
}

/**
 * A partida vista por um convidado. Roda a mesma engine alguns passos à frente do
 * anfitrião, para o próprio boneco responder na hora. A cada retrato recebido, volta ao
 * estado oficial, refaz as próprias entradas pendentes e desliza até a posição corrigida.
 */
export class GuestSession implements PlaySession {
  state: AnyState;
  previous: Pose[];
  alpha = 0;
  settled = false;
  /** Segundos sem receber retrato. */
  quiet = 0;
  private readonly ids: string[];
  private readonly you: Contestant | undefined;
  private pending: { seq: number; input: PlayerInput; packed: PackedInput }[] = [];
  private seq = 0;
  private accumulator = 0;
  private lastTick = -1;
  /** O retrato mais novo, à espera do próximo quadro: refazer a previsão para cada um de uma rajada seria à toa. */
  private arrived: { state: AnyState; ack: number; inputs: readonly PackedInput[] } | null = null;
  private live: boolean;
  private others: Record<string, PlayerInput> = {};
  /** Os outros, quando o último retrato já é velho demais para adivinhar por onde andam. */
  private othersStill: Record<string, PlayerInput> = {};
  private inbox: AnyEvent[] = [];
  private shift: Pose[];
  /** Velocidade com que a correção de cada um dos outros desliza. */
  private readonly drift: Pose[];
  /** Número do último acontecimento já recebido, por qualquer dos dois canais. */
  private heard = 0;
  private phaseMark = 0;

  constructor(
    readonly round: number,
    readonly minigame: MinigameId,
    readonly roster: readonly Contestant[],
    public match: MatchState,
    seed: string,
    /** Entrou com a rodada andando: espera o primeiro retrato para mostrar algo. */
    late: boolean,
    public hold: number,
    private readonly uplink: Uplink,
  ) {
    this.ids = roster.map((c) => c.id);
    this.you = roster.find((c) => c.you);
    this.state = MINIGAMES[this.minigame].create(this.ids, seed);
    this.previous = posesOf(this.state);
    this.live = !late;
    this.shift = this.noShift();
    this.drift = this.noShift();
  }

  private noShift(): Pose[] {
    return this.ids.map(() => ({ x: 0, z: 0 }));
  }

  /** Um passo previsto: o que decide a partida só vale quando o anfitrião confirma. */
  private predict(input: PlayerInput): AnyEvent[] {
    const others = this.state.tick - this.lastTick > TRUST_OTHERS ? this.othersStill : this.others;
    const inputs = this.you ? { ...others, [this.you.id]: input } : others;
    return MINIGAMES[this.minigame].predict(this.state, inputs);
  }

  private isOwnNow(event: AnyEvent): boolean {
    return this.you !== undefined && MINIGAMES[this.minigame].isOwnNow(event, this.roster.indexOf(this.you));
  }

  /**
   * O que aconteceu chega pelos dois canais, e vale o primeiro. O garantido nunca pula nada; se o rápido trouxer um
   * trecho adiante do que já se sabe, espera pelo garantido. `null` é um acontecimento que não deu para ler.
   */
  receiveEvents(first: number, events: readonly (AnyEvent | null)[], sure: boolean): void {
    if (!sure && first > this.heard + 1) return;
    events.forEach((e, i) => {
      if (first + i <= this.heard) return;
      this.heard = first + i;
      if (e && !this.isOwnNow(e)) this.inbox.push(e);
    });
  }

  receiveSnapshot(packet: SnapshotPacket): void {
    if (this.settled) return;
    const state = MINIGAMES[this.minigame].unpack(packet.state, this.ids);
    // O canal rápido pode entregar fora de ordem.
    if (state.tick <= Math.max(this.lastTick, this.arrived?.state.tick ?? -1)) return;
    this.arrived = { state, ack: packet.ack, inputs: packet.inputs };
    this.quiet = 0;
  }

  /** Volta ao estado do anfitrião e refaz por cima dele o que ele ainda não viu. */
  private adopt({ state, ack, inputs }: NonNullable<GuestSession['arrived']>): void {
    this.arrived = null;
    this.others = {};
    this.othersStill = {};
    this.roster.forEach((c, i) => {
      const packed = inputs[i];
      if (!packed || c.you) return;
      const input = { ...unpackInput(packed), action: false, push: false };
      this.others[c.id] = input;
      this.othersStill[c.id] = { ...input, moveX: 0, moveZ: 0 };
    });
    this.lastTick = state.tick;
    // O anfitrião já começou.
    this.hold = 0;
    const shown = this.live ? this.shown() : null;
    this.live = true;
    this.state = state;
    this.previous = posesOf(state);
    this.pending = this.pending.filter((p) => p.seq > ack);
    this.pending.forEach((p, i) => {
      if (i === this.pending.length - 1) this.previous = posesOf(this.state);
      this.predict(p.input);
    });
    this.shift = shown ? this.shiftFrom(shown) : this.noShift();
  }

  /** Posição sem a correção que ainda está deslizando. */
  private raw(): Pose[] {
    const k = this.alpha;
    return posesOf(this.state).map((p, i) => {
      const a = this.previous[i] ?? p;
      return { x: a.x + (p.x - a.x) * k, z: a.z + (p.z - a.z) * k };
    });
  }

  private shown(): Pose[] {
    return this.raw().map((p, i) => ({ x: p.x + this.shift[i]!.x, z: p.z + this.shift[i]!.z }));
  }

  private shiftFrom(shown: readonly Pose[]): Pose[] {
    return this.raw().map((p, i) => {
      const s = { x: shown[i]!.x - p.x, z: shown[i]!.z - p.z };
      if (Math.hypot(s.x, s.z) <= SNAP_DISTANCE) return s;
      Object.assign(this.drift[i]!, { x: 0, z: 0 });
      return { x: 0, z: 0 };
    });
  }

  /** Correções ainda por deslizar, somadas pelo desenho. */
  get correction(): readonly Pose[] {
    return this.shift;
  }

  finish(match: MatchState): void {
    this.match = match;
    this.settled = true;
    this.state.done = true;
  }

  advance(dt: number, read: () => PlayerInput): AnyEvent[] {
    const out = this.inbox;
    this.inbox = [];
    this.quiet += dt;
    if (this.arrived && !this.settled) this.adopt(this.arrived);
    this.shift.forEach((s, i) => (this.roster[i] === this.you ? fade(s, dt) : settle(s, this.drift[i]!, dt)));
    if (this.settled) {
      this.alpha = 1;
      return out;
    }
    if (this.hold > 0) {
      this.hold = Math.max(0, this.hold - dt);
      return out;
    }
    this.accumulator += Math.min(dt, LONGEST_FRAME);
    while (this.accumulator >= SIM_DT) {
      this.accumulator -= SIM_DT;
      if (this.pending.length >= MAX_AHEAD) {
        // Segue mandando o que já tem, para o anfitrião continuar de onde parou.
        this.accumulator = 0;
        this.flush();
        break;
      }
      // Arredonda igual ao que vai pela rede, senão a previsão nunca bate.
      const packed = packInput(this.claimed(read()));
      const input = unpackInput(packed);
      this.pending.push({ seq: ++this.seq, input, packed });
      // Um pacote por passo, cada um com os anteriores: a menos de 60 quadros, a cópia salva o que se perder.
      // Pelo servidor, um a cada dois; um botão que acabou de ser apertado não espera.
      if (this.uplink.direct() || this.seq % 2 === 0 || this.pressed(input)) this.flush();
      if (!this.live) continue;
      this.previous = posesOf(this.state);
      for (const e of this.predict(input)) {
        if (this.isOwnNow(e) && !this.repeated(e)) out.push(e);
      }
      this.markPhase(out);
    }
    this.alpha = Math.min(1, this.accumulator / SIM_DT);
    return out;
  }

  private claimed(input: PlayerInput): PlayerInput {
    if (!this.you || !this.live) return input;
    return MINIGAMES[this.minigame].claim?.(this.state, this.roster.indexOf(this.you), input) ?? input;
  }

  /** Depois de uma correção, a mesma peça pode cair de novo na previsão: ela só cai uma vez na tela. */
  private repeated(event: AnyEvent): boolean {
    if (event.type !== 'burn') return false;
    if (this.burnt.has(event.item)) return true;
    this.burnt.add(event.item);
    return false;
  }
  private readonly burnt = new Set<number>();

  /** A correção pode pular ou repetir o passo da troca de fase; assim cada uma soa uma vez. */
  private markPhase(out: AnyEvent[]): void {
    const mark = MINIGAMES[this.minigame].mark(this.state);
    if (mark <= this.phaseMark) return;
    this.phaseMark = mark;
    out.push({ type: 'phase', phase: this.state.phase } as AnyEvent);
  }

  /** Se um botão desceu neste passo. */
  private pressed({ action, push }: PlayerInput): boolean {
    const before = this.pending.at(-2)?.input;
    return (action && !before?.action) || (push && !before?.push);
  }

  private flush(): void {
    const batch = this.pending.slice(-MAX_INPUTS_PER_PACKET);
    if (batch.length > 0) this.uplink.send(writeInputs(this.round, batch[0]!.seq, batch.map((p) => p.packed)));
  }
}
