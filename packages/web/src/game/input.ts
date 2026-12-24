import { LINHA, SIM_DT, type PlayerInput } from '@juns/engine';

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
const ACTION_KEYS = new Set(['Space', 'KeyJ', 'KeyE']);
/** Todas as teclas que o jogo usa. */
export const GAME_KEYS = [...Object.keys(MOVE_KEYS), ...ACTION_KEYS, 'Escape'];
/** Radianos por segundo da mira no teclado e no controle, e por pixel no toque e no mouse. */
const KEY_LOOK = 0.42;
const DRAG_LOOK = 0.0019;
const MOUSE_LOOK = 0.0009;
/** Com o cursor solto e encostado na borda, a mira continua girando. */
const EDGE = 0.035;
const EDGE_LOOK = 0.85;

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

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
  onPause: () => void = () => {};
  /** Converte o cursor em direção no chão a partir do jogador. */
  aimAt: (clientX: number, clientY: number) => number | null = () => null;

  /** Com o fuzil na mão, os mesmos controles movem a mira. */
  private aiming = false;
  private readonly look = { yaw: 0, tilt: -0.2 };
  private cursor: { x: number; y: number; px: number; py: number } | null = null;
  private locked = false;
  /** Velocidade da mira escolhida nos ajustes: 1 é o normal. */
  speed = 1;
  /** Com o jogo pausado o mouse não mexe na mira. */
  paused = false;

  private readonly keys = new Set<string>();
  /** Toques de ação ainda não lidos pela simulação. */
  private presses: (number | null)[] = [];
  private released = true;
  private padAction = false;
  private padPause = false;

  constructor(private readonly surface: HTMLElement) {
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
    window.addEventListener('blur', this.clear);
    window.addEventListener('pointermove', this.pointermove);
    surface.addEventListener('pointerdown', this.pointerdown);
    surface.addEventListener('contextmenu', this.block);
    document.addEventListener('pointerlockchange', this.lockchange);
  }

  /** Prende o mouse na tela para a mira não ter borda. Onde não for permitido, segue solto. */
  grab(): void {
    if (!this.aiming || this.locked || !this.cursor) return;
    try {
      void Promise.resolve(this.surface.requestPointerLock?.()).catch(() => {});
    } catch {
      // O iframe pode não deixar: a borda da tela continua girando a mira.
    }
  }

  private readonly lockchange = (): void => {
    const was = this.locked;
    this.locked = document.pointerLockElement === this.surface;
    // Escape com o mouse preso só solta o mouse: a pausa precisa vir junto.
    if (was && !this.locked && this.aiming && !this.paused) this.onPause();
  };
  /** Solta o mouse para usar os botões da tela. */
  free(): void {
    this.release();
  }
  private release(): void {
    if (this.locked) document.exitPointerLock();
  }

  /** Liga ou desliga a mira em primeira pessoa, partindo de onde a arma já aponta. */
  setAiming(on: boolean, yaw = 0, tilt = 0): void {
    if (on === this.aiming) return;
    this.aiming = on;
    this.presses = [];
    if (on) Object.assign(this.look, { yaw, tilt });
    else this.release();
  }

  /** Arrastar o dedo na tela. */
  drag(dx: number, dy: number): void {
    this.turn(-dx * DRAG_LOOK, -dy * DRAG_LOOK);
  }

  private turn(yaw: number, tilt: number): void {
    this.look.yaw = clamp(this.look.yaw + yaw, -LINHA.YAW_LIMIT, LINHA.YAW_LIMIT);
    this.look.tilt = clamp(this.look.tilt + tilt, LINHA.PITCH_MIN, LINHA.PITCH_MAX);
  }

  press(aim: number | null = null): void {
    if (this.presses.length < 2) this.presses.push(aim);
  }

  readonly clear = (): void => {
    this.keys.clear();
    this.presses = [];
    this.stick.x = this.stick.z = 0;
  };

  private readonly block = (e: Event): void => e.preventDefault();

  private readonly keydown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Escape' && !e.repeat) this.onPause();
    const known = e.code in MOVE_KEYS || ACTION_KEYS.has(e.code);
    if (!known) return;
    // Nos menus, espaço e setas continuam navegando pelos botões.
    if (!(e.target instanceof HTMLButtonElement)) e.preventDefault();
    if (!e.repeat && ACTION_KEYS.has(e.code)) this.press();
    this.keys.add(e.code);
    this.onKeyboard();
  };

  private readonly keyup = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly pointermove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    const rect = this.surface.getBoundingClientRect();
    const before = this.cursor;
    this.cursor = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height, px: e.clientX, py: e.clientY };
    if (!this.aiming || this.paused) return;
    // Sempre o quanto o mouse andou, nunca onde ele está: a mira responde igual em qualquer canto.
    const dx = this.locked ? e.movementX : before ? e.clientX - before.px : 0;
    const dy = this.locked ? e.movementY : before ? e.clientY - before.py : 0;
    // Alguns navegadores soltam um salto falso ao prender o mouse.
    if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
    this.turn(-dx * MOUSE_LOOK * this.speed, -dy * MOUSE_LOOK * this.speed);
  };

  private readonly pointerdown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      // No toque a mira é arrastada, não segue um cursor antigo.
      this.cursor = null;
      this.onTouch();
      return;
    }
    if (e.button === 0) this.press(this.aiming ? null : this.aimAt(e.clientX, e.clientY));
    this.grab();
    this.onKeyboard();
  };

  read(): PlayerInput {
    let x = this.stick.x;
    let z = this.stick.z;
    for (const key of this.keys) {
      const move = MOVE_KEYS[key];
      if (move) {
        x += move[0];
        z += move[1];
      }
    }
    const pad = navigator.getGamepads?.().find((g) => g?.connected);
    if (pad) {
      const [ax = 0, ay = 0] = pad.axes;
      if (Math.hypot(ax, ay) > 0.2) {
        x += ax;
        z += ay;
      }
      const down = Boolean(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed);
      if (down && !this.padAction) this.press();
      this.padAction = down;
      const pause = Boolean(pad.buttons[9]?.pressed);
      if (pause && !this.padPause) this.onPause();
      this.padPause = pause;
    }
    // A simulação conta a borda de subida: solta por um passo entre dois toques.
    let action = false;
    let aim: number | null = null;
    if (this.released && this.presses.length > 0) {
      aim = this.presses.shift() ?? null;
      action = true;
    }
    this.released = !action;
    if (this.aiming) {
      this.turn(-x * KEY_LOOK * SIM_DT, -z * KEY_LOOK * SIM_DT);
      if (this.cursor && !this.locked) this.turn(-edgePush(this.cursor.x) * EDGE_LOOK * SIM_DT, -edgePush(this.cursor.y) * EDGE_LOOK * SIM_DT);
      return { moveX: 0, moveZ: 0, aim: this.look.yaw, tilt: this.look.tilt, action };
    }
    const length = Math.hypot(x, z);
    if (length > 1) {
      x /= length;
      z /= length;
    }
    return { moveX: x, moveZ: z, aim, tilt: 0, action };
  }

  dispose(): void {
    this.release();
    document.removeEventListener('pointerlockchange', this.lockchange);
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    window.removeEventListener('blur', this.clear);
    window.removeEventListener('pointermove', this.pointermove);
    this.surface.removeEventListener('pointerdown', this.pointerdown);
    this.surface.removeEventListener('contextmenu', this.block);
  }
}
