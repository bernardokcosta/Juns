import {
  IDLE_INPUT,
  itemAt,
  MINIGAME_IDS,
  REEL_SECONDS,
  shooterOf,
  suggestedPlan,
  surgeAt,
  TRIAGEM,
  type AnyEvent,
  type EletroimaEvent,
  type EletroimaState,
  type LinhaEvent,
  type LinhaState,
  type MinigameId,
  type PlayerInput,
  type TriagemEvent,
  type TriagemState,
} from '@juns/engine';
import { floorFont, t, useLanguage, type TextKey } from '../i18n';
import { useHud, type HudPlayer, type HudState } from '../store';
import { RoomClient, type RoomEnd } from '../net/client';
import { guestDoor, TableDoor } from '../net/doors';
import { NetError, type Door } from '../net/link';
import { cleanName } from '../net/protocol';
import type { Graphics } from '../three/quality';
import { CallSfx } from '../veyvox/callSfx';
import { CallDoor } from '../veyvox/door';
import { leaveCall } from '../veyvox/leave';
import type { Veyvox } from '../veyvox/veyvox';
import { GameView } from '../three/view';
import { Sfx } from './audio';
import { findPad, InputHub } from './input';
import type { Look } from './look';
import { FramePace } from './pace';
import { PadMenu } from './padMenu';
import type { MatchPlan } from './plan';
import { buildRoster, COLORS } from './roster';
import { keepAwake } from './screen';
import { LocalSession, NetSession, type PlaySession } from './session';
import { remember, tabToken } from './storage';
import { aimFactor, savedCount, savedLook, savedPlan, saveLook } from './settings';
import { startTicker } from './ticker';

const END_NOTICES: Record<RoomEnd, TextKey> = {
  full: 'full',
  version: 'version',
  'host-left': 'hostLeft',
  lost: 'lost',
};

function netNotice(error: unknown): TextKey {
  const reason = error instanceof NetError ? error.reason : 'offline';
  return reason === 'no-room' ? 'noRoom' : reason === 'unsupported' ? 'unsupported' : 'offline';
}

/** A que distância do laser o corredor é avisado, e a que distância o aviso some. */
const AIMED_NEAR = 2.8;
const AIMED_FAR = 4.4;
/** Sem quadro por este tempo, o que se ouve e o placar da sala andam pelo relógio do worker. */
const STALLED_MS = 60;
/** O quadro mostra este tanto de segundos à frente do início dele: é o que já passou até ele ficar pronto. */
const FRAME_LEAD = 0.004;
const NEWS_SECONDS = 2.2;
/** Quanto o cartaz ainda fica depois de a cena aparecer atrás dele. */
const CURTAIN = 0.5;
const WRONG_SECONDS = 1.1;
/** Na chamada, a espera antes de tentar entrar de novo na sala. */
const RETRY_MS = 2500;

/** Junta simulação, desenho, som e controles, e resume tudo para o React. */
export class Game {
  readonly input: InputHub;
  readonly view: GameView;
  readonly sfx: Sfx;
  session: PlaySession;
  private room: RoomClient | null = null;
  private stopTicker: (() => void) | null = null;
  /** Chamados a cada quadro, para o que muda rápido demais para o React. */
  readonly onFrame = new Set<(game: Game) => void>();
  private readonly stopLanguage: () => void;
  private readonly stopAwake: () => void;
  private raf = 0;
  private last = 0;
  private readonly pace = new FramePace();
  private readonly padMenu = new PadMenu();
  /** Tempo que a partida andou desde o último desenho. */
  private undrawn = 0;
  private hudIn = 0;
  private nextDemoIn = 0;
  private demoOf: MinigameId = 'linha';
  private plan: MatchPlan | null = null;
  private news: { text: string; left: number } | null = null;
  private wasArmed = false;
  /** Linha de Tiro: a recarga em curso inteira. Ela encurta a cada tiro, e só as regras sabem quanto. */
  private fullReload = 0;
  /** Último erro seu na Triagem, enquanto está na tela. */
  private wrong: { kind: 'tool' | 'art'; left: number } | null = null;
  private surging = false;
  private aimedAt = false;
  private readonly dot = { x: 0, y: 0, z: 0 };
  private lastBeep = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  /** Minimizado na chamada, o jogo segue sem desenhar. */
  private shown = true;

  constructor(
    host: HTMLElement,
    /** Só na chamada do Veyvox. */
    readonly call: Veyvox | null = null,
  ) {
    this.sfx = call ? new CallSfx(call) : new Sfx();
    const { graphics, volume, muted } = useHud.getState();
    this.view = new GameView(host, graphics, 'eletroima');
    this.sfx.setVolume(muted ? 0 : volume);
    this.stopLanguage = useLanguage.subscribe((now, before) => {
      if (now.code !== before.code) void floorFont().finally(() => this.view.repaint());
    });
    this.input = new InputHub(this.view.canvas);
    this.input.aimAt = (x, y) => {
      const index = this.youIndex;
      return index < 0 ? null : this.view.aimFrom(index, x, y);
    };
    this.input.speed = aimFactor(useHud.getState().aimSpeed);
    this.input.anglePerPixel = () => this.view.anglePerPixel;
    this.input.zoom = () => this.view.zoom;
    this.input.onTouch = () => {
      this.holds(true, false);
    };
    this.input.onKeyboard = () => this.holds(false, false);
    this.input.onPad = () => this.holds(false, true);
    this.input.onPause = () => this.togglePause();
    // A tela pede um clique. Sozinho, perder o mouse também pausa; em sala a partida continua.
    this.input.onLoose = (loose, dropped) => {
      useHud.setState({ loose });
      if (dropped && !this.room) this.togglePause();
    };
    this.view.onBeat = (beat) => {
      if (!this.view.menu) this.sfx[beat]();
    };
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('pointerup', this.wakeSound);
    this.stopAwake = call ? () => {} : keepAwake();
    this.session = this.demo();
    useHud.setState({ screen: 'menu', touch: window.matchMedia('(pointer: coarse)').matches });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    if (!call) return;
    useHud.setState({ call: true, joining: true });
    this.shown = call.isVisible;
    // Perder o teclado a própria janela do jogo quase sempre percebe. O Veyvox avisa também ao ensurdecer e ao
    // reconectar, com o teclado ainda aqui: soltar as teclas pararia quem está correndo.
    call.on('focus', () => {
      const { focusLostTo } = call;
      if (focusLostTo === 'hidden' || focusLostTo === 'window' || focusLostTo === 'covered') this.input.clear();
    });
    call.on('visibility', (visible) => {
      this.shown = visible;
      if (!visible) this.input.clear();
    });
    this.sitDown();
  }

  /** O que a pessoa tem na mão: decide quais botões as telas ensinam. */
  private holds(touch: boolean, pad: boolean): void {
    const was = useHud.getState();
    if (was.touch !== touch || was.pad !== pad) useHud.setState({ touch, pad });
    document.documentElement.classList.toggle('with-pad', pad);
  }

  get youIndex(): number {
    return this.session.roster.findIndex((c) => c.you);
  }

  private readonly onHidden = (): void => {
    if (!document.hidden) {
      this.wakeSound();
      return;
    }
    this.input.clear();
    // Em sala a partida continua para os outros.
    const { screen, paused } = useHud.getState();
    if (!this.room && screen === 'play' && !paused) this.togglePause();
  };

  /** Ligação ou troca de aplicativo interrompe o som do celular, e ele não volta sozinho. */
  private readonly wakeSound = (): void => this.sfx.wake();

  /** Fundo do menu: bots jogando sozinhos. */
  private demo(): LocalSession {
    // Computador fraco: o fundo fica em um cenário só.
    if (this.view.quality !== 'low' || this.demoOf !== 'eletroima') {
      this.demoOf = MINIGAME_IDS[(MINIGAME_IDS.indexOf(this.demoOf) + 1) % MINIGAME_IDS.length]!;
    }
    const session = new LocalSession(buildRoster(null, 5), { pool: [this.demoOf], rounds: { ...suggestedPlan().rounds, [this.demoOf]: 1 } });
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
    this.session = new LocalSession(buildRoster(name, count, savedLook()), plan, { poster: true });
    useHud.setState({ notice: null });
    this.beginRound();
  }

  openSetup(open: boolean): void {
    this.sfx.unlock();
    this.sfx.click();
    useHud.setState({ screen: open ? 'setup' : 'menu', notice: null });
  }

  // Vestiário

  openWardrobe(look: Look): void {
    this.sfx.unlock();
    this.sfx.click();
    this.show(look);
    useHud.setState({ dressing: true, settings: false, notice: null });
  }

  /** Experimenta e já guarda: não há o que confirmar. */
  wear(look: Look): void {
    this.sfx.click();
    saveLook(look);
    this.room?.setLook(look);
    this.show(look);
  }

  private show(look: Look): void {
    const { room } = useHud.getState();
    const seat = room?.members.find((m) => m.id === room.youId)?.seat ?? 0;
    this.view.dressUp(look, { color: COLORS[seat]!, number: seat + 1 });
  }

  closeWardrobe(): void {
    this.view.leaveWardrobe();
    useHud.setState({ dressing: false });
  }

  /** Quem joga sozinho não precisa esperar o cartaz. */
  skipPoster(): void {
    if (this.room || !(this.session instanceof LocalSession)) return;
    // Com a cena ainda por montar, um resto de cartaz espera por ela.
    this.session.setHold(this.view.ready ? 0 : 0.01);
    this.input.clear();
  }

  nextRound(): void {
    this.sfx.click();
    if (this.room) {
      this.room.nextRound();
      return;
    }
    if (!(this.session instanceof LocalSession)) return;
    this.session.startRound();
    this.beginRound();
  }

  rematch(): void {
    if (this.room) {
      this.startRoom();
      return;
    }
    const you = this.session.roster.find((c) => c.you);
    if (this.plan) this.start(you?.name ?? t('player'), this.session.roster.length, this.plan);
  }

  // Chamada do Veyvox

  /** A sala já existe no servidor: é só entrar. */
  private sitDown(): void {
    const call = this.call!;
    clearTimeout(this.retry);
    void this.enter(new CallDoor(call), cleanName(call.user.displayName, '?'), savedCount(), savedPlan());
  }

  /** Na chamada ninguém tem um botão de entrar: o jogo continua tentando. */
  private sitDownSoon(): void {
    clearTimeout(this.retry);
    if (this.call) this.retry = setTimeout(() => this.sitDown(), RETRY_MS);
  }

  // Sala

  private async enter(door: Door, name: string, count: number, plan: MatchPlan): Promise<void> {
    const room: RoomClient = new RoomClient(
      door,
      { name, count, plan, token: tabToken(), look: savedLook() },
      {
        changed: () => {
          if (this.room === room) this.syncRoom();
        },
        round: (session) => {
          if (this.room !== room) return;
          this.session = session;
          this.beginRound();
        },
      },
    );
    this.sfx.unlock();
    if (!this.call) this.sfx.click();
    this.leaveRoom();
    this.room = room;
    this.stopTicker = startTicker(this.tick);
    // Na chamada o aviso fica até a sala abrir: as tentativas se repetem sozinhas.
    useHud.setState(this.call ? { joining: true } : { joining: true, notice: null });
    try {
      await room.open();
    } catch (error) {
      if (this.room !== room) return;
      this.leaveRoom();
      const notice = netNotice(error);
      if (!this.call) useHud.setState({ notice });
      else if (error instanceof NetError && error.reason === 'no-room') useHud.setState({ notice: 'lost' });
      else {
        useHud.setState({ notice });
        this.sitDownSoon();
      }
    }
  }

  createRoom(name: string, count: number, plan: MatchPlan): Promise<void> {
    return this.enter(new TableDoor(), name, count, plan);
  }

  joinRoom(name: string, code: string): Promise<void> {
    return this.enter(guestDoor(code), name, savedCount(), savedPlan());
  }

  startRoom(): void {
    this.sfx.click();
    this.room?.start();
  }

  setRoomCount(count: number): void {
    this.room?.setCount(count);
  }

  setRoomPlan(plan: MatchPlan): void {
    this.room?.setPlan(plan);
  }

  backToLobby(): void {
    this.sfx.click();
    this.room?.toLobby();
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
    if (room.status === 'closed') {
      const notice = room.end && END_NOTICES[room.end];
      this.clear(true);
      useHud.setState({ notice });
      // Alguém pode sair e abrir o lugar.
      if (room.end === 'full') this.sitDownSoon();
      return;
    }
    const { info } = room;
    if (!info || room.status === 'connecting') return;
    const { room: before, screen } = useHud.getState();
    useHud.setState({
      joining: false,
      notice: null,
      room: { ...info, code: room.code, youId: room.youId, host: room.leads, reconnecting: room.status === 'reconnecting' },
    });
    // Quem mandava na sala saiu: ela diz quem é agora.
    if (before && before.hostId !== info.hostId) useHud.setState({ heir: info.members.find((m) => m.id === info.hostId)?.name ?? null });
    if (info.phase === 'lobby') {
      if (screen === 'lobby') return;
      this.sfx.quiet();
      if (!this.view.menu) this.session = this.demo();
      useHud.setState({ screen: 'lobby', paused: false });
    }
  }

  private beginRound(): void {
    const { session } = this;
    this.closeWardrobe();
    this.view.reset(session, false);
    this.input.clear();
    this.sfx.quiet();
    this.news = null;
    this.wasArmed = false;
    this.wrong = null;
    this.surging = false;
    const { games, next } = session.match;
    const drawn = games.slice(next.game).map((g) => g.id);
    if (session.hold > 0) {
      const spins = drawn.length > 1;
      if (spins) this.sfx.reel(REEL_SECONDS);
      this.sfx.poster(spins ? REEL_SECONDS : 0.05);
    }
    useHud.setState({
      screen: 'play',
      paused: false,
      heir: null,
      winnerId: null,
      holderId: null,
      unstable: false,
      news: null,
      minigame: session.minigame,
      drawn,
      poster: session.hold > 0 ? session.hold : null,
    });
    this.publish();
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** Sai da sala. Na chamada não há menu para onde voltar: o Veyvox fecha o jogo. */
  toMenu(): void {
    this.sfx.click();
    clearTimeout(this.retry);
    this.clear();
    if (this.call) void leaveCall(this.call);
  }

  /** `dressing` mantém o vestiário aberto quando só a sala por trás dele mudou. */
  private clear(dressing = false): void {
    useHud.setState({ settings: false });
    if (!dressing) this.closeWardrobe();
    this.leaveRoom();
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
    this.input.paused = !paused;
    if (paused) this.input.grab();
    else this.input.free();
  }

  /** Sozinho, abrir os ajustes no meio do jogo também pausa. */
  openSettings(open: boolean): void {
    const { screen, paused } = useHud.getState();
    if (open && screen === 'play' && !paused) this.togglePause();
    useHud.setState({ settings: open });
  }

  setGraphics(graphics: Graphics): void {
    remember('graphics', graphics);
    useHud.setState({ graphics });
    this.view.setGraphics(graphics);
  }

  setAimSpeed(speed: number): void {
    remember('aim', String(speed));
    useHud.setState({ aimSpeed: speed });
    this.input.speed = aimFactor(speed);
  }

  setVolume(volume: number): void {
    this.sfx.unlock();
    this.sfx.setVolume(volume);
    remember('volume', String(volume));
    remember('muted', '0');
    useHud.setState({ volume, muted: false });
  }

  toggleMute(): void {
    this.sfx.unlock();
    const { muted: was, volume } = useHud.getState();
    if (volume === 0) {
      // Zerado no controle: ligar o som precisa devolver algum volume.
      this.setVolume(1);
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    const muted = !was;
    this.sfx.setVolume(muted ? 0 : volume);
    remember('muted', muted ? '1' : '0');
    useHud.setState({ muted });
    // Sem isto, o próximo Espaço apertaria este botão de novo.
    (document.activeElement as HTMLElement | null)?.blur();
  }

  private readonly read = (): Readonly<PlayerInput> => (useHud.getState().paused ? IDLE_INPUT : this.input.read());

  /** Os passos da sala não esperam o desenho: vão na hora, a 30 ou a 240 quadros, e com a aba escondida. */
  private readonly tick = (): void => {
    const now = performance.now();
    this.room?.update(now / 1000);
    if (this.session instanceof NetSession) this.session.pump(this.read);
    if (now - this.last > STALLED_MS || document.hidden) this.advance(now, false);
  };

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (!this.view.ready) this.pace.forget();
    this.steerMenu(now);
    if (this.pace.due(now, this.behind, this.input.sight !== null)) this.advance(now, this.shown);
  };

  /** A cena está atrás de um menu, da pausa de quem joga sozinho ou do cartaz: não precisa de todos os quadros. */
  private get behind(): boolean {
    return this.view.menu || this.session.hold > 0 || (!this.room && useHud.getState().paused);
  }

  private steerMenu(now: number): void {
    const pad = findPad();
    if (!pad) return;
    const { screen, paused, settings, poster } = useHud.getState();
    if (screen === 'play' && !paused && !settings && poster === null) return this.padMenu.rest(pad);
    if (this.padMenu.update(pad, now)) this.input.onPad();
    this.input.holdPad(pad);
  }

  private advance(now: number, draw: boolean): void {
    const dt = Math.max(0, Math.min(0.25, (now - this.last) / 1000));
    this.last = now;
    const { paused, screen } = useHud.getState();
    if (paused && !this.room) {
      if (draw) this.view.render(this.session, 0);
      return;
    }
    this.updateAim();
    this.input.steer(dt);
    // Atrás do vestiário ninguém vê a partida de demonstração: ela espera.
    const waiting = this.view.menu && useHud.getState().dressing;
    // O cartaz espera a cena de quem roda a partida: num computador lento ela começaria sem nada na tela.
    if (this.session instanceof LocalSession && this.session.hold > 0 && !this.view.ready) this.session.setHold(Math.max(this.session.hold, CURTAIN + dt));
    this.room?.update(now / 1000);
    if (this.view.ready) this.room?.tellReady();
    const events = waiting ? [] : this.session.advance(dt, this.read, now / 1000 + FRAME_LEAD);
    this.gatherNews(events, dt);
    this.view.handle(events, this.session);
    if (!this.view.menu) this.playSounds(events, dt);
    // O relógio do worker anda com a partida entre dois desenhos: sem somar, o corpo ficaria em câmera lenta
    // e um computador lento pareceria rápido para quem escolhe os gráficos.
    this.undrawn = Math.min(0.25, this.undrawn + dt);
    if (draw) {
      this.view.sight(this.input.sight);
      this.view.wanted = 1 / (this.pace.period * this.pace.every(this.behind, this.input.sight !== null));
      this.view.render(this.session, this.undrawn);
      this.undrawn = 0;
      for (const listener of this.onFrame) listener(this);
    }

    if (this.view.menu) {
      if (this.session.state.done && !waiting) {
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
      useHud.setState({ screen: this.session.match.over ? 'final' : 'round', paused: false });
    }
  }

  /** Com o fuzil na mão, mouse e direcional movem a mira. */
  private updateAim(): void {
    const { session } = this;
    this.input.pushes = session.minigame === 'linha' && !this.view.menu;
    let on = false;
    // Com o cartaz na tela o mouse fica solto, para o botão de pular.
    if (session.minigame === 'linha' && !this.view.menu && session.hold <= 0) {
      const state = session.state as LinhaState;
      on = shooterOf(state) === this.youIndex && (state.phase === 'ready' || state.phase === 'run') && !session.settled;
      // Sem mouse, começa olhando para o meio do pátio.
      this.input.setAiming(on, state.yaw, state.pitch);
    } else this.input.setAiming(false);
    const cursor = on && !useHud.getState().paused && !this.input.loose ? 'none' : '';
    if (this.view.canvas.style.cursor !== cursor) this.view.canvas.style.cursor = cursor;
  }

  private gatherNews(events: readonly AnyEvent[], dt: number): void {
    if (this.news && (this.news.left -= dt) <= 0) this.news = null;
    if (this.wrong && (this.wrong.left -= dt) <= 0) this.wrong = null;
    const name = (i: number) => this.session.roster[i]?.name ?? '';
    if (this.session.minigame === 'triagem') {
      for (const e of events as readonly TriagemEvent[]) {
        if (e.type === 'doom') {
          if (e.player !== this.youIndex) this.news = { text: t('roasted', { name: name(e.player) }), left: NEWS_SECONDS };
        } else if ((e.type === 'burn' && !e.ok) || e.type === 'miss') {
          if (e.player === this.youIndex) this.wrong = { kind: e.type === 'burn' ? 'tool' : 'art', left: WRONG_SECONDS };
        }
      }
      return;
    }
    if (this.session.minigame !== 'linha') return;
    for (const e of events as readonly LinhaEvent[]) {
      if (e.type === 'wound') this.news = { text: t('wasShot', { name: name(e.player) }), left: NEWS_SECONDS };
      else if (e.type === 'hit') this.news = { text: t('isGone', { name: name(e.player) }), left: NEWS_SECONDS };
      else if (e.type === 'shove' && e.target === this.youIndex) this.news = { text: t('pushedYou', { name: name(e.player) }), left: NEWS_SECONDS };
      else if (e.type === 'phase' && e.phase === 'ready') this.news = null;
    }
  }

  private playSounds(events: readonly AnyEvent[], dt: number): void {
    if (this.session.minigame === 'linha') this.linhaSounds(events as readonly LinhaEvent[], dt);
    else if (this.session.minigame === 'triagem') this.triSounds(events as readonly TriagemEvent[], dt);
    else this.imaSounds(events as readonly EletroimaEvent[], dt);
  }

  private linhaSounds(events: readonly LinhaEvent[], dt: number): void {
    const state = this.session.state as LinhaState;
    const s = this.sfx;
    const you = this.youIndex;
    for (const e of events) {
      if (e.type === 'phase' && e.phase === 'run') s.siren();
      else if (e.type === 'dive' || e.type === 'push') s.lunge();
      else if (e.type === 'shove') s.shove();
      else if (e.type === 'shot') s.shot(e.player === you);
      else if (e.type === 'hit' || e.type === 'wound') s.hit();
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

  private triSounds(events: readonly TriagemEvent[], dt: number): void {
    const state = this.session.state as TriagemState;
    const s = this.sfx;
    const you = this.youIndex;
    const me = state.players[you];
    for (const e of events) {
      if (e.type === 'phase' && e.phase === 'run') s.power();
      else if (e.type === 'win') s.survive();
      else if (e.type === 'phase' || e.type === 'doom') continue;
      // Seis esteiras ao mesmo tempo viram barulho: a dos outros só se ouve quando a sua parou.
      else if (e.player === you || !me?.alive) {
        const near = e.player === you ? 1 : 0.3;
        if (e.type !== 'miss') s.trapdoor(near);
        if (e.type === 'burn') s.ignite(near, itemAt(state.rng, e.item).burn);
        if (e.player === you && (e.type === 'miss' || (e.type === 'burn' && !e.ok))) s.wrong();
      }
    }
    const running = state.phase === 'run';
    const surging = running && surgeAt(state.t) > 0;
    if (surging && !this.surging) s.siren();
    this.surging = surging;
    const fear = me?.alive ? me.errors / TRIAGEM.MAX_ERRORS : 0;
    s.ambience(dt, { dread: running ? Math.min(1, 0.4 + state.t / 90 + fear * 0.3) : 0.2, chain: 0, heart: running ? fear : 0 });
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
      dread: state.dread,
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
    if (session.minigame === 'triagem') {
      const state = session.state as TriagemState;
      const me = state.players[this.youIndex];
      const next = me?.next ?? 0;
      const cue = this.wrong?.kind ?? (next === 0 ? 'burn' : next === 1 ? 'let' : surgeAt(state.t) > 0 ? 'faster' : null);
      return {
        holderId: null,
        scoped: false,
        armed: false,
        aimedAt: false,
        arrivedId: null,
        turns: 1,
        clock: 0,
        cue: state.phase === 'run' ? cue : null,
        errors: me?.errors ?? 0,
      };
    }
    const state = session.state as LinhaState;
    const shooter = shooterOf(state);
    const you = this.youIndex;
    const armed = state.phase === 'run' && state.reload <= 0;
    this.fullReload = state.reload <= 0 ? 0 : Math.max(this.fullReload, state.reload);
    const me = state.players[you];
    let near = Infinity;
    if (armed && me?.alive && you !== shooter) {
      const { dot } = this;
      session.trace(state.aimYaw, state.aimPitch, dot);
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
      timeLeft: Math.max(0, 1 - state.t / state.duration),
      loaded: this.fullReload > 0 ? 1 - state.reload / this.fullReload : 1,
    };
  }

  private publish(): void {
    const { session } = this;
    const { state, match } = session;
    const closed = session.settled && match.closed;
    const table = closed ? match.table : match.inGame;
    const at = session.settled ? match.last : match.next;
    const { players: before } = useHud.getState();
    const now: HudPlayer[] = session.roster.map((c, i) => {
      const p = state.players[i]!;
      const m = match.players[i]!;
      const roundPlace = session.settled ? m.lastPlace : 0;
      return {
        id: c.id,
        name: c.name,
        color: c.color,
        you: c.you,
        alive: p.alive || (session.minigame === 'linha' && state.phase === 'over'),
        hurt: 'hurt' in p && p.hurt === true && state.phase !== 'over',
        xp: m.xp,
        gained: closed ? m.gained : 0,
        // Os pontos do minijogo anterior ficam guardados até a próxima rodada terminar.
        points: at.round === 0 && !session.settled ? 0 : m.points,
        roundPoints: roundPlace > 0 ? m.lastPoints : 0,
        place: table.indexOf(i) + 1,
        roundPlace,
        gamePlace: closed ? match.inGame.indexOf(i) + 1 : 0,
        score: 'points' in p ? p.points : null,
      };
    });
    // Nada mudou para ninguém: a mesma lista de antes poupa as telas de se refazerem.
    const same = before.length === now.length && now.every((p, i) => (Object.keys(p) as (keyof HudPlayer)[]).every((k) => p[k] === before[i]![k]));
    const players = same ? before : now;
    useHud.setState({
      players,
      closed,
      game: at.game + 1,
      games: match.games.length,
      round: at.round + 1,
      rounds: match.games[at.game]!.rounds,
      phase: state.phase,
      ...this.extras(),
      poster: session.hold > 0 ? (useHud.getState().poster ?? session.hold) : null,
      news: this.news?.text ?? null,
      winnerId: session.roster[state.winner]?.id ?? null,
      unstable: !session.settled && session.quiet > 0.5,
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.retry);
    this.stopLanguage();
    this.stopAwake();
    this.leaveRoom();
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('pointerup', this.wakeSound);
    this.input.dispose();
    this.view.dispose();
    this.sfx.dispose();
  }
}
