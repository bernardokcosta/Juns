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
/** Radianos por segundo da mira no teclado e no controle, e por pixel no toque. */
const KEY_LOOK = 0.42;
const DRAG_LOOK = 0.0019;

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/**
 * Mira pela posição do cursor: o meio da tela é fino e as bordas alcançam as laterais.
 * Não prende o mouse, porque dentro do Veyvox o iframe pode não deixar.
 */
export function lookAtCursor(x: number, y: number): { yaw: number; tilt: number } {
  const side = clamp(x * 2 - 1, -1, 1);
  const down = clamp(y, 0, 1);
  return {
    yaw: -(0.36 * side + (LINHA.YAW_LIMIT - 0.36) * side ** 3),
    tilt: LINHA.PITCH_MAX - 0.42 * down - (LINHA.PITCH_MAX - LINHA.PITCH_MIN - 0.42) * down ** 3,
  };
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
  private cursor: { x: number; y: number } | null = null;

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
  }

  /** Liga ou desliga a mira em primeira pessoa, partindo de onde a arma já aponta. */
  setAiming(on: boolean, yaw = 0, tilt = 0): void {
    if (on === this.aiming) return;
    this.aiming = on;
    this.presses = [];
    if (!on) return;
    Object.assign(this.look, this.cursor ? lookAtCursor(this.cursor.x, this.cursor.y) : { yaw, tilt });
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
    this.cursor = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    if (this.aiming) Object.assign(this.look, lookAtCursor(this.cursor.x, this.cursor.y));
  };

  private readonly pointerdown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      // No toque a mira é arrastada, não segue um cursor antigo.
      this.cursor = null;
      this.onTouch();
      return;
    }
    if (e.button === 0) this.press(this.aimAt(e.clientX, e.clientY));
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
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    window.removeEventListener('blur', this.clear);
    window.removeEventListener('pointermove', this.pointermove);
    this.surface.removeEventListener('pointerdown', this.pointerdown);
    this.surface.removeEventListener('contextmenu', this.block);
  }
}
