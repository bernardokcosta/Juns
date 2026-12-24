import type { PlayerInput } from '@juns/engine';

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
const HOLD_KEYS = new Set(['ShiftLeft', 'ShiftRight', 'KeyK']);
const ACTION_KEYS = new Set(['Space', 'KeyJ', 'KeyE']);

/** Teclado, mouse, controle e toque, todos virando o mesmo PlayerInput. */
export class InputHub {
  /** Preenchidos pelos controles de toque na tela. */
  readonly stick = { x: 0, z: 0 };
  touchHold = false;
  onTouch: () => void = () => {};
  onKeyboard: () => void = () => {};
  onPause: () => void = () => {};
  /** Converte o cursor em direção no chão a partir do jogador. */
  aimAt: (clientX: number, clientY: number) => number | null = () => null;

  private readonly keys = new Set<string>();
  private mouseHold = false;
  /** Toques de ação ainda não lidos pela simulação. */
  private presses: (number | null)[] = [];
  private released = true;
  private padAction = false;
  private padPause = false;

  constructor(private readonly surface: HTMLElement) {
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
    window.addEventListener('blur', this.clear);
    surface.addEventListener('pointerdown', this.pointerdown);
    window.addEventListener('pointerup', this.pointerup);
    surface.addEventListener('contextmenu', this.block);
  }

  press(aim: number | null = null): void {
    if (this.presses.length < 2) this.presses.push(aim);
  }

  readonly clear = (): void => {
    this.keys.clear();
    this.mouseHold = false;
    this.touchHold = false;
    this.presses = [];
    this.stick.x = this.stick.z = 0;
  };

  private readonly block = (e: Event): void => e.preventDefault();

  private readonly keydown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Escape' && !e.repeat) this.onPause();
    const known = e.code in MOVE_KEYS || HOLD_KEYS.has(e.code) || ACTION_KEYS.has(e.code);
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

  private readonly pointerdown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') {
      this.onTouch();
      return;
    }
    if (e.button === 0) this.press(this.aimAt(e.clientX, e.clientY));
    if (e.button === 2) this.mouseHold = true;
    this.onKeyboard();
  };

  private readonly pointerup = (e: PointerEvent): void => {
    if (e.button === 2) this.mouseHold = false;
  };

  read(): PlayerInput {
    let x = this.stick.x;
    let z = this.stick.z;
    let hold = this.touchHold || this.mouseHold;
    for (const key of this.keys) {
      const move = MOVE_KEYS[key];
      if (move) {
        x += move[0];
        z += move[1];
      }
      if (HOLD_KEYS.has(key)) hold = true;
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
      if (pad.buttons[1]?.pressed || pad.buttons[7]?.pressed || pad.buttons[5]?.pressed) hold = true;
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
    const length = Math.hypot(x, z);
    if (length > 1) {
      x /= length;
      z /= length;
    }
    return { moveX: x, moveZ: z, aim, action, hold };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    window.removeEventListener('blur', this.clear);
    this.surface.removeEventListener('pointerdown', this.pointerdown);
    window.removeEventListener('pointerup', this.pointerup);
    this.surface.removeEventListener('contextmenu', this.block);
  }
}
