import {
  dread,
  drawRounds,
  IDLE_INPUT,
  isMatchOver,
  MINIGAME_IDS,
  rifleAim,
  shooterOf,
  standings,
  trace,
  xpForPlace,
  type AnyEvent,
  type EletroimaEvent,
  type EletroimaState,
  type LinhaEvent,
  type LinhaState,
  type MinigameId,
} from '@juns/engine';
import { useHud, type HudPlayer, type HudState } from '../store';
import { GuestRoom, type GuestEnd } from '../net/guest';
import type { GuestSession } from '../net/guestSession';
import { HostRoom, type RoomListener } from '../net/host';
import { NetError } from '../net/link';
import { peerNetwork } from '../net/peer';
import type { Quality } from '../three/arena';
import { GameView } from '../three/view';
import { Sfx } from './audio';
import { InputHub } from './input';
import type { MatchPlan } from './plan';
import { buildRoster } from './roster';
import { REEL_SECONDS, Session, type PlaySession } from './session';
import { tabToken } from './storage';
import { startTicker } from './ticker';

const END_NOTICES: Record<GuestEnd, string> = {
  full: 'A sala está cheia: cabem 6 pessoas.',
  version: 'Vocês estão em versões diferentes do jogo. Recarreguem a página e tentem de novo.',
  'host-left': 'Quem criou a sala saiu, então ela foi fechada.',
  lost: 'A conexão com a sala caiu e não voltou.',
};

function netNotice(error: unknown): string {
  const reason = error instanceof NetError ? error.reason : 'offline';
  if (reason === 'no-room') return 'Não existe sala com esse código. Confira as letras e tente de novo.';
  if (reason === 'unsupported') return 'Este navegador não permite conexão direta entre jogadores. Tente no Chrome, Edge ou Firefox.';
  return 'Não foi possível conectar. Confira a internet; redes de empresa ou escola podem bloquear a conexão.';
}

function guessQuality(): Quality {
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return cores <= 4 || memory <= 4 ? 'low' : 'high';
}

const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!;
/** A que distância do laser o corredor é avisado, e a que distância o aviso some. */
const AIMED_NEAR = 2.8;
const AIMED_FAR = 4.4;
const NEWS_SECONDS = 2.2;

/** Junta simulação, desenho, som e controles, e resume tudo para o React. */
export class Game {
  readonly input: InputHub;
  readonly view: GameView;
  readonly sfx = new Sfx();
  /** Computador fraco: o fundo do menu fica em um cenário só. */
  private readonly light: boolean;
  session: PlaySession;
  private room: HostRoom | GuestRoom | null = null;
  private stopTicker: (() => void) | null = null;
  /** Chamados a cada quadro, para o que muda rápido demais para o React. */
  readonly onFrame = new Set<(game: Game) => void>();
  private raf = 0;
  private last = 0;
  private hudIn = 0;
  private nextDemoIn = 0;
  private demoOf: MinigameId = 'linha';
  private plan: MatchPlan | null = null;
  private news: { text: string; left: number } | null = null;
  private wasArmed = false;
  private aimedAt = false;
  private lastBeep = 0;

  constructor(host: HTMLElement) {
    this.light = guessQuality() === 'low';
    this.view = new GameView(host, guessQuality(), 'eletroima');
    this.input = new InputHub(this.view.canvas);
    this.input.aimAt = (x, y) => {
      const index = this.youIndex;
      return index < 0 ? null : this.view.aimFrom(index, x, y);
    };
    this.input.onTouch = () => useHud.setState({ touch: true });
    this.input.onKeyboard = () => {
      if (useHud.getState().touch) useHud.setState({ touch: false });
    };
    this.input.onPause = () => this.togglePause();
    this.view.onBeat = (beat) => {
      if (!this.view.menu) this.sfx[beat]();
    };
    document.addEventListener('visibilitychange', this.onHidden);
    this.session = this.demo();
    useHud.setState({ screen: 'menu', touch: window.matchMedia('(pointer: coarse)').matches });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  get youIndex(): number {
    return this.session.roster.findIndex((c) => c.you);
  }

  private readonly onHidden = (): void => {
    if (!document.hidden) return;
    this.input.clear();
    // Em sala a partida continua para os outros.
    if (!this.room && useHud.getState().screen === 'play') useHud.setState({ paused: true });
  };

  /** Fundo do menu: bots jogando sozinhos. */
  private demo(): Session {
    if (!this.light || this.demoOf !== 'eletroima') {
      this.demoOf = MINIGAME_IDS[(MINIGAME_IDS.indexOf(this.demoOf) + 1) % MINIGAME_IDS.length]!;
    }
    const session = new Session(buildRoster(null, 5), [this.demoOf], newSeed());
    this.view.reset(session, true);
    this.input.setAiming(false);
    this.view.canvas.style.cursor = '';
    this.nextDemoIn = 1.5;
    return session;
  }

  start(name: string, count: number, plan: MatchPlan): void {
    this.sfx.unlock();
    this.sfx.click();
    this.plan = plan;
    const seed = newSeed();
    this.session = new Session(buildRoster(name, count), drawRounds(plan.pool, plan.rounds, seed), seed, { poster: true });
    useHud.setState({ notice: null });
    this.beginRound();
  }

  openSetup(open: boolean): void {
    this.sfx.unlock();
    this.sfx.click();
    useHud.setState({ screen: open ? 'setup' : 'menu', notice: null });
  }

  /** Quem joga sozinho não precisa esperar o cartaz. */
  skipPoster(): void {
    if (this.room || !(this.session instanceof Session)) return;
    this.session.hold = 0;
    this.input.clear();
  }

  nextRound(): void {
    this.sfx.click();
    if (this.room) {
      if (this.room.role === 'host') this.room.nextRound();
      return;
    }
    if (!(this.session instanceof Session)) return;
    this.session.startRound();
    this.beginRound();
  }

  rematch(): void {
    if (this.room) {
      this.startRoom();
      return;
    }
    const you = this.session.roster.find((c) => c.you);
    if (this.plan) this.start(you?.name ?? 'Você', this.session.roster.length, this.plan);
  }

  // Sala

  private listener(isCurrent: () => boolean): RoomListener {
    return {
      changed: () => {
        if (isCurrent()) this.syncRoom();
      },
      round: (session) => {
        if (!isCurrent()) return;
        this.session = session;
        this.beginRound();
      },
    };
  }

  private async enter(room: HostRoom | GuestRoom): Promise<void> {
    this.sfx.unlock();
    this.sfx.click();
    this.leaveRoom();
    this.room = room;
    this.stopTicker = startTicker(this.backgroundTick);
    useHud.setState({ joining: true, notice: null });
    try {
      await room.open();
    } catch (error) {
      if (this.room !== room) return;
      this.leaveRoom();
      useHud.setState({ notice: netNotice(error) });
    }
  }

  createRoom(name: string, count: number, plan: MatchPlan): Promise<void> {
    const room: HostRoom = new HostRoom(peerNetwork, name, count, plan, this.listener(() => this.room === room));
    return this.enter(room);
  }

  joinRoom(name: string, code: string): Promise<void> {
    const room: GuestRoom = new GuestRoom(peerNetwork, code, name, tabToken(), this.listener(() => this.room === room));
    return this.enter(room);
  }

  startRoom(): void {
    this.sfx.click();
    if (this.room?.role === 'host') this.room.start();
  }

  setRoomCount(count: number): void {
    if (this.room?.role === 'host') this.room.setCount(count);
  }

  setRoomPlan(plan: MatchPlan): void {
    if (this.room?.role === 'host') this.room.setPlan(plan);
  }

  backToLobby(): void {
    this.sfx.click();
    if (this.room?.role === 'host') this.room.toLobby();
  }

  private leaveRoom(): void {
    const { room } = this;
    this.room = null;
    room?.close();
    this.stopTicker?.();
    this.stopTicker = null;
    useHud.setState({ room: null, joining: false, unstable: false });
  }

  /** Leva o estado da sala para as telas. */
  private syncRoom(): void {
    const { room } = this;
    if (!room) return;
    if (room.role === 'guest' && room.status === 'closed') {
      const notice = room.end ? END_NOTICES[room.end] : null;
      this.toMenu();
      useHud.setState({ notice });
      return;
    }
    const { info } = room;
    if (!info?.code || (room.role === 'guest' && room.status === 'connecting')) return;
    useHud.setState({
      joining: false,
      room: {
        ...info,
        youId: room.youId,
        host: room.role === 'host',
        reconnecting: room.role === 'guest' && room.status === 'reconnecting',
      },
    });
    const { screen } = useHud.getState();
    if (info.phase === 'lobby') {
      if (screen === 'lobby') return;
      this.sfx.quiet();
      if (!this.view.menu) this.session = this.demo();
      useHud.setState({ screen: 'lobby', paused: false });
    }
  }

  private beginRound(): void {
    const { session } = this;
    const { rounds, finished } = session.match;
    this.view.reset(session, false);
    this.input.clear();
    this.sfx.quiet();
    this.news = null;
    this.wasArmed = false;
    const drawn = [...new Set(rounds)];
    if (session.hold > 0) {
      const spins = drawn.length > 1;
      if (spins) this.sfx.reel(REEL_SECONDS);
      this.sfx.poster(spins ? REEL_SECONDS : 0.05);
    }
    useHud.setState({
      screen: 'play',
      paused: false,
      winnerId: null,
      holderId: null,
      unstable: false,
      news: null,
      minigame: session.minigame,
      drawn,
      poster: session.hold > 0 ? session.hold : null,
      round: Math.min(rounds.length, finished + 1),
      totalRounds: rounds.length,
    });
    this.publish();
    (document.activeElement as HTMLElement | null)?.blur();
  }

  toMenu(): void {
    this.leaveRoom();
    this.sfx.click();
    this.sfx.quiet();
    this.session = this.demo();
    useHud.setState({ screen: 'menu', paused: false, notice: null });
  }

  togglePause(): void {
    const { screen, paused } = useHud.getState();
    if (screen !== 'play') return;
    this.input.clear();
    this.sfx.quiet();
    useHud.setState({ paused: !paused });
  }

  toggleMute(): void {
    this.sfx.unlock();
    const muted = !useHud.getState().muted;
    this.sfx.setMuted(muted);
    useHud.setState({ muted });
    // Sem isto, o próximo Espaço apertaria este botão de novo.
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Com a aba escondida ou coberta os quadros param; a partida da sala, não. */
  private readonly backgroundTick = (): void => {
    const now = performance.now();
    if (now - this.last > 100 || document.hidden) this.advance(now, false);
  };

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    this.advance(now, true);
  };

  private advance(now: number, draw: boolean): void {
    const dt = Math.max(0, Math.min(0.25, (now - this.last) / 1000));
    this.last = now;
    const { paused, screen } = useHud.getState();
    if (paused && !this.room) {
      this.view.render(this.session, 0);
      return;
    }
    this.updateAim();
    const events = this.session.advance(dt, () => (paused ? IDLE_INPUT : this.input.read()));
    this.gatherNews(events, dt);
    this.view.handle(events, this.session);
    if (!this.view.menu) this.playSounds(events, dt);
    this.room?.update(dt);
    if (draw) {
      this.view.render(this.session, dt);
      for (const listener of this.onFrame) listener(this);
    }

    if (this.view.menu) {
      if (this.session.state.done) {
        this.nextDemoIn -= dt;
        if (this.nextDemoIn <= 0) this.session = this.demo();
      }
      return;
    }
    this.hudIn -= dt;
    if (this.hudIn <= 0 || events.length > 0) {
      this.hudIn = 0.08;
      this.publish();
    }
    if (screen === 'play' && this.session.settled) {
      this.publish();
      useHud.setState({ screen: isMatchOver(this.session.match) ? 'final' : 'round', paused: false });
    }
  }

  /** Com o fuzil na mão, mouse e direcional movem a mira. */
  private updateAim(): void {
    const { session } = this;
    let on = false;
    if (session.minigame === 'linha' && !this.view.menu) {
      const state = session.state as LinhaState;
      on = shooterOf(state) === this.youIndex && (state.phase === 'ready' || state.phase === 'run') && !session.settled;
      // Sem mouse, começa olhando para o meio do pátio.
      this.input.setAiming(on, state.yaw, Math.min(state.pitch, -0.24));
    } else this.input.setAiming(false);
    const cursor = on && session.hold <= 0 && !useHud.getState().paused ? 'none' : '';
    if (this.view.canvas.style.cursor !== cursor) this.view.canvas.style.cursor = cursor;
  }

  private gatherNews(events: readonly AnyEvent[], dt: number): void {
    if (this.news && (this.news.left -= dt) <= 0) this.news = null;
    if (this.session.minigame !== 'linha') return;
    const name = (i: number) => this.session.roster[i]?.name ?? '';
    for (const e of events as readonly LinhaEvent[]) {
      if (e.type === 'hit') this.news = { text: `${name(e.player)} levou um tiro`, left: NEWS_SECONDS };
      else if (e.type === 'phase' && e.phase === 'ready') this.news = null;
    }
  }

  private playSounds(events: readonly AnyEvent[], dt: number): void {
    if (this.session.minigame === 'linha') this.linhaSounds(events as readonly LinhaEvent[], dt);
    else this.imaSounds(events as readonly EletroimaEvent[], dt);
  }

  private linhaSounds(events: readonly LinhaEvent[], dt: number): void {
    const state = this.session.state as LinhaState;
    const s = this.sfx;
    const you = this.youIndex;
    for (const e of events) {
      if (e.type === 'phase' && e.phase === 'run') s.siren();
      else if (e.type === 'dive') s.lunge();
      else if (e.type === 'shot') s.shot(e.player === you);
      else if (e.type === 'hit') s.hit();
      else if (e.type === 'boom') s.boom();
      else if (e.type === 'win') s.survive();
    }
    const running = state.phase === 'run' && this.session.hold <= 0;
    const armed = running && state.reload <= 0;
    if (armed && !this.wasArmed) s.bolt();
    this.wasArmed = armed;
    const left = state.duration - state.t;
    const beat = Math.ceil(left * (left < 5 ? 2 : 1));
    if (running && left < 10 && beat !== this.lastBeep) s.beep();
    this.lastBeep = beat;
    const inside = running && state.players[you]?.alive;
    s.ambience(dt, {
      dread: inside ? (this.aimedAt ? 0.75 : 0.3 + (left < 10 ? 0.25 : 0)) : 0.12,
      chain: 0,
      heart: inside && you !== shooterOf(state) ? (this.aimedAt ? 1 : 0.35) : 0,
    });
  }

  private imaSounds(events: readonly EletroimaEvent[], dt: number): void {
    const state = this.session.state as EletroimaState;
    const s = this.sfx;
    const you = this.youIndex;
    for (const e of events) {
      if (e.type === 'phase' && e.phase === 'pick') s.draw();
      else if (e.type === 'chosen') s.lock(e.player === you);
      else if (e.type === 'pass') s.lock(e.target === you);
      else if (e.type === 'lunge') s.lunge();
      else if (e.type === 'shove') s.shove();
      else if (e.type === 'caught') s.power();
      else if (e.type === 'win') s.survive();
    }
    const chasing = state.phase === 'chase';
    s.ambience(dt, {
      dread: dread(state),
      chain: this.view.chainNoise,
      // O coração só dispara para quem está com o peso.
      heart: chasing && state.holder === you ? 1 : chasing && state.players[you]?.alive ? 0.35 : 0,
    });
  }

  /** O que só existe em cada minijogo, resumido para as telas. */
  private extras(): Partial<HudState> {
    const { session } = this;
    const id = (i: number) => session.roster[i]?.id ?? null;
    if (session.minigame === 'eletroima') {
      const state = session.state as EletroimaState;
      const holder = state.phase === 'chase' || state.phase === 'strike' ? state.holder : -1;
      return { holderId: id(holder), scoped: false, armed: false, aimedAt: false, arrivedId: null, turns: 1 };
    }
    const state = session.state as LinhaState;
    const shooter = shooterOf(state);
    const you = this.youIndex;
    const armed = state.phase === 'run' && state.reload <= 0;
    const me = state.players[you];
    let near = Infinity;
    if (armed && me?.alive && you !== shooter) {
      const { yaw, pitch } = rifleAim(state);
      const dot = trace(state, yaw, pitch);
      near = Math.hypot(dot.x - me.x, dot.z - me.z);
    }
    this.aimedAt = near < (this.aimedAt ? AIMED_FAR : AIMED_NEAR);
    return {
      holderId: state.phase === 'over' ? null : id(shooter),
      scoped: you === shooter && (state.phase === 'ready' || state.phase === 'run'),
      armed,
      aimedAt: this.aimedAt,
      arrivedId: id(state.arrived),
      turn: state.turn + 1,
      turns: state.order.length,
      clock: state.phase === 'run' ? Math.max(0, Math.ceil(state.duration - state.t)) : 0,
    };
  }

  private publish(): void {
    const { session } = this;
    const { state, match } = session;
    const table = standings(match);
    const players: HudPlayer[] = session.roster.map((c, i) => {
      const p = state.players[i]!;
      const m = match.players.find((q) => q.id === c.id)!;
      const roundPlace = session.settled ? m.lastPlace : 0;
      return {
        id: c.id,
        name: c.name,
        color: c.color,
        you: c.you,
        alive: p.alive || (session.minigame === 'linha' && state.phase === 'over'),
        xp: m.xp,
        gained: roundPlace > 0 ? xpForPlace(roundPlace, state.players.length) : 0,
        place: table.indexOf(m) + 1,
        roundPlace,
        score: 'points' in p ? p.points : null,
      };
    });
    useHud.setState({
      players,
      phase: state.phase,
      ...this.extras(),
      poster: session.hold > 0 ? (useHud.getState().poster ?? session.hold) : null,
      news: this.news?.text ?? null,
      winnerId: session.roster[state.winner]?.id ?? null,
      unstable: this.room?.role === 'guest' && !session.settled && (session as GuestSession).quiet > 0.7,
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.leaveRoom();
    document.removeEventListener('visibilitychange', this.onHidden);
    this.input.dispose();
    this.view.dispose();
    this.sfx.dispose();
  }
}
