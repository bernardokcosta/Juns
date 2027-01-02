import { LINHA, type PlayerInput } from '@juns/engine';
import { MouseLock } from './mouseLock';

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};
const ACTION_KEYS = new Set(['Space', 'KeyJ']);
/** Empurrar. Onde o minijogo não tem o segundo botão, fazem o mesmo que o primeiro. */
const PUSH_KEYS = new Set(['KeyE', 'KeyK']);
/** Todas as teclas que o jogo usa. */
export const GAME_KEYS = [...Object.keys(MOVE_KEYS), ...ACTION_KEYS, ...PUSH_KEYS, 'Escape'];
/** Radianos por segundo da mira no teclado e no controle, e por pixel no mouse. */
const KEY_LOOK = 0.42;
const MOUSE_LOOK = 0.0009;
/** Com o cursor solto e encostado na borda, a mira continua girando. */
const EDGE = 0.035;
const EDGE_LOOK = 0.85;

export const findPad = () => navigator.getGamepads?.().find((g) => g?.connected);

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** Até onde o botão do direcional anda, em pixels, o começo que não conta e onde já se corre a toda. */
export const STICK_REACH = 46;
const STICK_DEAD = 7;
const STICK_FULL = 34;

export interface StickPush {
  /** O centro anda atrás do dedo: inverter a direção responde na hora, por mais longe que ele tenha ido. */
  base: { x: number; y: number };
  x: number;
  z: number;
}

export function pushStick(base: { x: number; y: number }, finger: { x: number; y: number }): StickPush {
  const dx = finger.x - base.x;
  const dy = finger.y - base.y;
  const d = Math.hypot(dx, dy);
  const force = clamp((d - STICK_DEAD) / (STICK_FULL - STICK_DEAD), 0, 1);
  const extra = d > STICK_REACH ? 1 - STICK_REACH / d : 0;
  return {
    base: { x: base.x + dx * extra, y: base.y + dy * extra },
    x: d > 0 ? (dx / d) * force : 0,
    z: d > 0 ? (dy / d) * force : 0,
  };
}

/**
 * Quanto a mira anda para cada pixel que a imagem andaria, pela velocidade do dedo em pixels por
 * milissegundo: devagar acerta de longe, depressa atravessa o pátio.
 */
export function dragGain(speed: number): number {
  return 1.2 + 1.4 * clamp((speed - 0.25) / 1.5, 0, 1);
}

/** Quanto a mira gira a mais, fora da tela, perto de cada borda: de -1 a 1. */
export function edgePush(v: number): number {
  return v < EDGE ? -1 + Math.max(0, v) / EDGE : v > 1 - EDGE ? 1 - Math.max(0, 1 - v) / EDGE : 0;
}

/** Teclado, mouse, controle e toque, todos virando o mesmo PlayerInput. */
export class InputHub {
  /** Preenchidos pelos controles de toque na tela. */
  readonly stick = { x: 0, z: 0 };
  onTouch: () => void = () => {};
  onKeyboard: () => void = () => {};
  onPad: () => void = () => {};
  onPause: () => void = () => {};
  /** Converte o cursor em direção no chão a partir do jogador. */
  aimAt: (clientX: number, clientY: number) => number | null = () => null;
  /** Radianos que um pixel da tela cobre agora: o dedo gira igual no celular e no tablet. */
  anglePerPixel: () => number = () => 0.0012;
  /** Com a luneta aproximada, teclado e mouse giram menos: na tela, a mira anda igual. */
  zoom: () => number = () => 1;

  /** Com o fuzil na mão, os mesmos controles movem a mira. */
  private aiming = false;
  private readonly look = { yaw: 0, tilt: -0.2 };
  private cursor: { x: number; y: number; px: number; py: number } | null = null;
  /** A última coisa que apontou foi um mouse, e não um dedo. */
  private mouse = false;
  private readonly lock: MouseLock;
  /** O próximo movimento do mouse solto não conta: o cursor saiu da tela. */
  private skip = false;
  /** Velocidade da mira escolhida nos ajustes: 1 é o normal. */
  speed = 1;
  /** Com o jogo pausado o mouse não mexe na mira. */
  paused = false;
  /** Este minijogo tem o botão de empurrar. */
  pushes = false;

  private readonly keys = new Set<string>();
  /** Toques de ação ainda não lidos pela simulação. */
  private presses: (number | null)[] = [];
  private released = true;
  private shoves = 0;
  private shoveReleased = true;
  private padAction = false;
  private padPush = false;
  private padPause = false;

  constructor(private readonly surface: HTMLElement) {
    this.lock = new MouseLock(surface);
    this.lock.wanted = () => this.aiming && !this.paused && this.mouse;
    this.lock.onTurn = (dx, dy) => this.sweep(dx, dy);
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
    window.addEventListener('blur', this.clear);
    window.addEventListener('pointermove', this.pointermove);
    window.addEventListener('pointerdown', this.device, true);
    surface.addEventListener('pointerdown', this.pointerdown);
    surface.addEventListener('pointerleave', this.pointerleave);
    surface.addEventListener('contextmenu', this.block);
  }

  /** Mirando com o mouse solto, à espera de um clique. */
  get loose(): boolean {
    return this.lock.loose;
  }
  /** `dropped`: o mouse estava preso e escapou agora. */
  set onLoose(listener: (loose: boolean, dropped: boolean) => void) {
    this.lock.onLoose = listener;
  }

  /** Prende o mouse depois de a pessoa fechar um menu com um clique. */
  grab(): void {
    this.lock.ask(true);
  }
  /** Solta o mouse para usar os botões da tela. */
  free(): void {
    this.lock.release();
  }

  /** Liga ou desliga a mira em primeira pessoa, partindo de onde a arma já aponta. */
  setAiming(on: boolean, yaw = 0, tilt = 0): void {
    if (on === this.aiming) return;
    this.aiming = on;
    this.presses = [];
    this.shoves = 0;
    this.lock.renew();
    if (on) {
      Object.assign(this.look, { yaw, tilt });
      // Já na chegada da vez, sem esperar o primeiro clique, que seria um tiro com o mouse ainda solto.
      this.lock.ask();
    } else this.lock.release();
  }

  /** Para onde a pessoa aponta agora, ou null sem o fuzil na mão. */
  get sight(): Readonly<{ yaw: number; tilt: number }> | null {
    return this.aiming ? this.look : null;
  }

  /** Teclado, controle e borda da tela giram a mira a cada quadro, para ela andar lisa em qualquer monitor. */
  steer(dt: number): void {
    if (!this.aiming || this.paused) return;
    const { x, z } = this.push();
    const k = this.zoom() * dt;
    this.turn(-x * KEY_LOOK * k, -z * KEY_LOOK * k);
    if (this.cursor && !this.lock.locked) this.turn(-edgePush(this.cursor.x) * EDGE_LOOK * k, -edgePush(this.cursor.y) * EDGE_LOOK * k);
  }

  /** Arrastar o dedo na tela, em pixels e milissegundos. */
  drag(dx: number, dy: number, ms: number): void {
    if (this.paused) return;
    const k = this.anglePerPixel() * dragGain(Math.hypot(dx, dy) / Math.max(1, ms)) * this.speed;
    this.turn(-dx * k, -dy * k);
  }

  /** O mouse andou estes pixels. Vale na hora, e o quadro seguinte já desenha com eles. */
  private sweep(dx: number, dy: number): void {
    const k = MOUSE_LOOK * this.speed * this.zoom();
    this.turn(-dx * k, -dy * k);
  }

  private turn(yaw: number, tilt: number): void {
    this.look.yaw = clamp(this.look.yaw + yaw, -LINHA.YAW_LIMIT, LINHA.YAW_LIMIT);
    this.look.tilt = clamp(this.look.tilt + tilt, LINHA.PITCH_MIN, LINHA.PITCH_MAX);
  }

  press(aim: number | null = null): void {
    if (this.presses.length < 2) this.presses.push(aim);
  }

  /** O segundo botão. */
  shove(): void {
    if (!this.pushes) this.press();
    else if (!this.aiming) this.shoves = 1;
  }

  readonly clear = (): void => {
    this.keys.clear();
    this.presses = [];
    this.shoves = 0;
    this.stick.x = this.stick.z = 0;
    // Com o foco em outro lugar, um cursor parado na borda não pode continuar girando a mira.
    this.cursor = null;
  };

  private readonly block = (e: Event): void => e.preventDefault();

  private readonly keydown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Escape' && !e.repeat) this.onPause();
    const known = e.code in MOVE_KEYS || ACTION_KEYS.has(e.code) || PUSH_KEYS.has(e.code);
    if (!known) return;
    // Nos menus, espaço e setas continuam navegando pelos botões.
    if (!(e.target instanceof HTMLButtonElement)) e.preventDefault();
    if (!e.repeat && ACTION_KEYS.has(e.code)) this.press();
    if (!e.repeat && PUSH_KEYS.has(e.code)) this.shove();
    this.keys.add(e.code);
    this.onKeyboard();
    if (!e.repeat) this.lock.ask();
  };

  private readonly keyup = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly pointermove = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    this.mouse = true;
    const rect = this.surface.getBoundingClientRect();
    const before = this.cursor;
    this.cursor = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height, px: e.clientX, py: e.clientY };
    if (!this.aiming || this.paused || this.lock.locked) return;
    this.lock.askAgain();
    if (this.skip) {
      this.skip = false;
      return;
    }
    // Sempre o quanto o mouse andou, nunca onde ele está: a mira responde igual em qualquer canto.
    if (before) this.sweep(e.clientX - before.px, e.clientY - before.py);
  };

  private readonly pointerleave = (): void => {
    this.skip = true;
  };

  /** Dedo ou mouse, em qualquer lugar da página: decide quais controles aparecem. A caneta conta como dedo. */
  private readonly device = (e: PointerEvent): void => {
    this.mouse = e.pointerType === 'mouse';
    if (this.mouse) {
      this.onKeyboard();
      return;
    }
    // No toque a mira é arrastada, não segue um cursor antigo.
    this.cursor = null;
    this.lock.setLoose(false);
    this.onTouch();
  };

  private readonly pointerdown = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    // O clique que prende o mouse de novo não é um tiro.
    if (e.button === 0 && !(this.aiming && this.lock.takesClick)) this.press(this.aiming ? null : this.aimAt(e.clientX, e.clientY));
    if (e.button === 2 && this.pushes) this.shove();
    this.lock.ask(true);
  };

  /** Direção pedida agora, somando toque, teclado e alavanca. */
  private push(pad = findPad()): { x: number; z: number } {
    let { x, z } = this.stick;
    for (const key of this.keys) {
      const move = MOVE_KEYS[key];
      if (move) {
        x += move[0];
        z += move[1];
      }
    }
    const [ax = 0, ay = 0] = pad?.axes ?? [];
    if (Math.hypot(ax, ay) > 0.2) {
      x += ax;
      z += ay;
    }
    return { x, z };
  }

  /** Anota os botões do controle que já estão apertados: o A que fechou um menu não vale também na partida. */
  holdPad(pad: Gamepad): void {
    this.padAction = Boolean(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed);
    this.padPush = Boolean(pad.buttons[1]?.pressed || pad.buttons[5]?.pressed);
    this.padPause = Boolean(pad.buttons[9]?.pressed);
  }

  read(): PlayerInput {
    const pad = findPad();
    if (pad) {
      const { padAction, padPush, padPause } = this;
      this.holdPad(pad);
      if (this.padAction && !padAction) this.press();
      if (this.padPush && !padPush && this.pushes) this.shove();
      if (this.padPause && !padPause) this.onPause();
      const [ax = 0, ay = 0] = pad.axes;
      if (this.padAction || this.padPush || Math.hypot(ax, ay) > 0.5) this.onPad();
    }
    // A simulação conta a borda de subida: solta por um passo entre dois toques.
    let action = false;
    let aim: number | null = null;
    if (this.released && this.presses.length > 0) {
      aim = this.presses.shift() ?? null;
      action = true;
    }
    this.released = !action;
    const push = this.shoveReleased && this.shoves > 0;
    if (push) this.shoves = 0;
    this.shoveReleased = !push;
    if (this.aiming) return { moveX: 0, moveZ: 0, aim: this.look.yaw, tilt: this.look.tilt, action, push: false };
    let { x, z } = this.push(pad);
    const length = Math.hypot(x, z);
    if (length > 1) {
      x /= length;
      z /= length;
    }
    return { moveX: x, moveZ: z, aim, tilt: 0, action, push };
  }

  dispose(): void {
    this.lock.dispose();
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    window.removeEventListener('blur', this.clear);
    window.removeEventListener('pointermove', this.pointermove);
    window.removeEventListener('pointerdown', this.device, true);
    this.surface.removeEventListener('pointerdown', this.pointerdown);
    this.surface.removeEventListener('pointerleave', this.pointerleave);
    this.surface.removeEventListener('contextmenu', this.block);
  }
}
