import {
  eletroima,
  packInput,
  SIM_DT,
  unpackInput,
  type EletroimaEvent,
  type EletroimaState,
  type MatchState,
  type PackedInput,
  type PlayerInput,
} from '@juns/engine';
import type { Contestant } from '../game/roster';
import { posesOf, type PlaySession, type Pose } from '../game/session';
import { MAX_INPUTS_PER_PACKET, writeInputs, type SnapshotPacket } from './protocol';

/** Sem notícias do anfitrião, a previsão para depois deste tanto de passos. */
const MAX_AHEAD = 45;
const SEND_EVERY = 2;
/** Acima disto (em metros) a correção vai direto, sem deslizar. */
const SNAP_DISTANCE = 3;
const PHASE_ORDER = ['intro', 'pick', 'chase', 'strike', 'over'] as const;
/** O próprio bote aparece na hora, sem esperar a resposta do anfitrião. */
const isOwnNow = (e: EletroimaEvent, you: number) => e.type === 'lunge' && e.player === you;

interface Truth {
  alive: boolean[];
  winner: number;
  done: boolean;
}

/**
 * A partida vista por um convidado. Roda a mesma engine alguns passos à frente do
 * anfitrião, para o próprio boneco responder na hora. A cada retrato recebido, volta ao
 * estado oficial, refaz as próprias entradas pendentes e desliza até a posição corrigida.
 */
export class GuestSession implements PlaySession {
  state: EletroimaState;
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
  private live: boolean;
  private truth: Truth;
  private others: Record<string, PlayerInput> = {};
  private inbox: EletroimaEvent[] = [];
  private shift: Pose[];
  private phaseMark = 0;

  constructor(
    readonly round: number,
    readonly roster: readonly Contestant[],
    public match: MatchState,
    seed: string,
    /** Entrou com a rodada andando: espera o primeiro retrato para mostrar algo. */
    late: boolean,
    private readonly sendFast: (text: string) => void,
  ) {
    this.ids = roster.map((c) => c.id);
    this.you = roster.find((c) => c.you);
    this.state = eletroima.create(this.ids, seed);
    this.previous = posesOf(this.state);
    this.truth = this.truthOf(this.state);
    this.live = !late;
    this.shift = this.noShift();
  }

  private noShift(): Pose[] {
    return this.ids.map(() => ({ x: 0, z: 0 }));
  }

  private truthOf(state: EletroimaState): Truth {
    return { alive: state.players.map((p) => p.alive), winner: state.winner, done: state.done };
  }

  /** Um passo previsto. Troca de dono, mortes e vitória só valem quando o anfitrião confirma. */
  private predict(input: PlayerInput): EletroimaEvent[] {
    const { state, truth } = this;
    const inputs = this.you ? { ...this.others, [this.you.id]: input } : this.others;
    const events = eletroima.step(state, inputs);
    // Volta para quem passou, e não para o dono de antes do passo: na hora do sorteio ainda não havia dono.
    const pass = events.find((e) => e.type === 'pass');
    if (pass) state.holder = pass.player;
    state.players.forEach((p, i) => {
      if (!truth.alive[i] || p.alive) return;
      p.alive = true;
      p.place = 0;
    });
    if (truth.winner < 0 && state.winner >= 0) {
      state.players[state.winner]!.place = 0;
      state.winner = -1;
    }
    if (!truth.done) state.done = false;
    return events;
  }

  receiveEvents(events: readonly EletroimaEvent[]): void {
    const you = this.you ? this.roster.indexOf(this.you) : -1;
    for (const e of events) {
      if (!isOwnNow(e, you)) this.inbox.push(e);
    }
  }

  receiveSnapshot(packet: SnapshotPacket): void {
    if (this.settled) return;
    const state = eletroima.unpack(packet.state, this.ids);
    // O canal rápido pode entregar fora de ordem.
    if (state.tick <= this.lastTick) return;
    this.others = {};
    this.roster.forEach((c, i) => {
      const packed = packet.inputs[i];
      if (packed && !c.you) this.others[c.id] = { ...unpackInput(packed), action: false };
    });
    this.lastTick = state.tick;
    this.quiet = 0;
    const shown = this.live ? this.shown() : null;
    this.live = true;
    this.truth = this.truthOf(state);
    this.state = state;
    this.previous = posesOf(state);
    this.pending = this.pending.filter((p) => p.seq > packet.ack);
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
      return Math.hypot(s.x, s.z) > SNAP_DISTANCE ? { x: 0, z: 0 } : s;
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

  advance(dt: number, read: () => PlayerInput): EletroimaEvent[] {
    const out = this.inbox;
    this.inbox = [];
    this.quiet += dt;
    const fade = Math.exp(-dt * 12);
    for (const s of this.shift) {
      s.x *= fade;
      s.z *= fade;
    }
    if (this.settled) {
      this.alpha = 1;
      return out;
    }
    this.accumulator += Math.min(dt, 0.1);
    while (this.accumulator >= SIM_DT) {
      this.accumulator -= SIM_DT;
      if (this.pending.length >= MAX_AHEAD) {
        // Segue mandando o que já tem, para o anfitrião continuar de onde parou.
        this.accumulator = 0;
        this.flush();
        break;
      }
      // Arredonda igual ao que vai pela rede, senão a previsão nunca bate.
      const packed = packInput(read());
      const input = unpackInput(packed);
      this.pending.push({ seq: ++this.seq, input, packed });
      if (this.seq % SEND_EVERY === 0) this.flush();
      if (!this.live) continue;
      this.previous = posesOf(this.state);
      const you = this.you ? this.roster.indexOf(this.you) : -1;
      for (const e of this.predict(input)) {
        if (isOwnNow(e, you)) out.push(e);
      }
      this.markPhase(out);
    }
    this.alpha = Math.min(1, this.accumulator / SIM_DT);
    return out;
  }

  /** A correção pode pular ou repetir o passo da troca de fase; assim cada uma soa uma vez. */
  private markPhase(out: EletroimaEvent[]): void {
    const { phase, cycle } = this.state;
    const mark = cycle * PHASE_ORDER.length + PHASE_ORDER.indexOf(phase);
    if (mark <= this.phaseMark) return;
    this.phaseMark = mark;
    out.push({ type: 'phase', phase });
  }

  private flush(): void {
    const batch = this.pending.slice(-MAX_INPUTS_PER_PACKET);
    if (batch.length > 0) this.sendFast(writeInputs(this.round, batch[0]!.seq, batch.map((p) => p.packed)));
  }
}
