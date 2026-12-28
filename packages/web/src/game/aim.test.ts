import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InputHub } from './input';
import { Jumps } from './mouseLock';

/** Uma página de mentira: só eventos, e um navegador que prende o mouse ou recusa. */
class Page extends EventTarget {
  pointerLockElement: unknown = null;
  allowed = true;
  /** O sistema tem o movimento sem aceleração. */
  direct = true;
  /** A pessoa clicou há pouco. */
  active = true;
  asked = 0;
  getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500 });
  requestPointerLock = async (options?: { unadjustedMovement: boolean }) => {
    this.asked++;
    if (options?.unadjustedMovement && !this.direct) throw new Error('sem movimento direto');
    if (!this.allowed) throw new Error('recusado');
    this.lock(true);
  };
  exitPointerLock = () => this.lock(false);
  lock(on: boolean): void {
    this.pointerLockElement = on ? this : null;
    this.dispatchEvent(new Event('pointerlockchange'));
  }
  tell(type: string, fields: object): void {
    this.dispatchEvent(Object.assign(new Event(type), fields));
  }
}

let page: Page;
let input: InputHub;
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const move = (dx: number) => page.tell('pointermove', { pointerType: 'mouse', clientX: 500, clientY: 250, movementX: dx, movementY: 0, getCoalescedEvents: () => [] });
const click = async () => {
  page.tell('pointerdown', { pointerType: 'mouse', button: 0, clientX: 500, clientY: 250 });
  await settle();
};
const shots = () => [input.read(), input.read(), input.read()].filter((i) => i.action).length;

beforeEach(async () => {
  vi.useFakeTimers();
  page = new Page();
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', page);
  vi.stubGlobal('navigator', {
    getGamepads: () => [],
    get userActivation() {
      return { isActive: page.active };
    },
  });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLButtonElement', class {});
  input = new InputHub(page as unknown as HTMLElement);
  move(0);
  input.setAiming(true);
  await settle();
  move(0);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('o movimento do mouse já está na mira no mesmo instante, sem esperar passo nem rede', () => {
  const before = input.sight!.yaw;
  move(-100);
  expect(input.sight!.yaw - before).toBeCloseTo(0.09);
});

it('a mesma distância na mesa gira o mesmo tanto a 30, 60, 144 e 300 quadros', () => {
  const turned = [30, 60, 144, 300].map((hz) => {
    const from = input.sight!.yaw;
    // O navegador entrega o movimento junto com o quadro.
    for (let i = 0; i < hz; i++) {
      move(-240 / hz);
      input.steer(1 / hz);
      input.read();
    }
    const by = input.sight!.yaw - from;
    for (let i = 0; i < 10; i++) move(24);
    return by;
  });
  for (const by of turned) expect(by).toBeCloseTo(0.216, 5);
});

it('mouse solto pelo navegador avisa, não volta sozinho, e o clique que prende não é um tiro', async () => {
  const told = vi.fn();
  input.onLoose = told;
  page.lock(false);
  expect(told).toHaveBeenLastCalledWith(true, true);
  const { asked } = page;
  vi.advanceTimersByTime(5000);
  move(3);
  page.tell('keydown', { code: 'KeyW', repeat: false, preventDefault() {} });
  await settle();
  expect(page.asked).toBe(asked);
  await click();
  expect(told).toHaveBeenLastCalledWith(false, false);
  expect(shots()).toBe(0);
  await click();
  expect(shots()).toBe(1);
});

it('depois de um Escape o navegador recusa por um segundo: um clique só basta, sem erro nem tiro', async () => {
  page.lock(false);
  page.allowed = false;
  await click();
  await vi.advanceTimersByTimeAsync(1000);
  expect(input.loose).toBe(true);
  page.allowed = true;
  await vi.advanceTimersByTimeAsync(200);
  expect([input.loose, page.pointerLockElement]).toEqual([false, page]);
  expect(shots()).toBe(0);
});

it('se o navegador não deixar mais prender, os cliques voltam a atirar', async () => {
  page.lock(false);
  page.allowed = false;
  for (let i = 0; i < 2; i++) {
    expect(input.loose).toBe(true);
    await click();
    await vi.advanceTimersByTimeAsync(2000);
  }
  expect(input.loose).toBe(false);
  expect(shots()).toBe(0);
  await click();
  expect(shots()).toBe(1);
});

it('onde o navegador nunca deixou, o primeiro clique descobre e os outros atiram', async () => {
  input.dispose();
  page.pointerLockElement = null;
  page.allowed = false;
  page.active = false;
  input = new InputHub(page as unknown as HTMLElement);
  move(0);
  input.setAiming(true);
  await settle();
  // Sem um clique antes, a recusa não quer dizer nada: a tela pede um.
  expect(input.loose).toBe(true);
  page.active = true;
  await click();
  expect(input.loose).toBe(false);
  expect(shots()).toBe(0);
  await click();
  expect(shots()).toBe(1);
});

it('sem o movimento direto do aparelho, prende do jeito comum', async () => {
  page.lock(false);
  page.direct = false;
  await click();
  expect(page.pointerLockElement).toBe(page);
  // O primeiro movimento é o cursor indo para o meio.
  const from = input.sight!.yaw;
  move(-300);
  expect(input.sight!.yaw).toBe(from);
  move(-100);
  expect(input.sight!.yaw - from).toBeCloseTo(0.09);
});

it('conta uma vez só o movimento que o navegador avisa cedo e depois repete no quadro', () => {
  const from = input.sight!.yaw;
  const steps = Array.from({ length: 8 }, () => ({ movementX: -10, movementY: 0 }));
  for (const step of steps) page.tell('pointerrawupdate', { pointerType: 'mouse', ...step });
  expect(input.sight!.yaw - from).toBeCloseTo(0.072);
  page.tell('pointermove', { pointerType: 'mouse', clientX: 500, clientY: 250, movementX: -80, movementY: 0, getCoalescedEvents: () => steps });
  expect(input.sight!.yaw - from).toBeCloseTo(0.072);
});

it('um navegador que avisa cedo sem dizer quanto o mouse andou não perde o movimento', () => {
  const from = input.sight!.yaw;
  page.tell('pointerrawupdate', { pointerType: 'mouse', movementX: 0, movementY: 0 });
  move(-100);
  expect(input.sight!.yaw - from).toBeCloseTo(0.09);
});

it('perder a janela solta as teclas, e o fim da vez some com o aviso', () => {
  input.setAiming(false);
  page.tell('keydown', { code: 'KeyW', repeat: false, preventDefault() {} });
  expect(input.read().moveZ).toBe(-1);
  page.tell('blur', {});
  expect(input.read().moveZ).toBe(0);
  input.setAiming(true);
  page.lock(true);
  page.lock(false);
  expect(input.loose).toBe(true);
  input.setAiming(false);
  expect(input.loose).toBe(false);
});

/** O que sobra de uma sequência de movimentos na horizontal. */
function kept(...moves: number[]): number {
  const jumps = new Jumps();
  let sum = 0;
  for (const x of moves) jumps.take(x, 0, (dx) => (sum += dx));
  return sum;
}

it('o salto falso, sozinho entre movimentos pequenos, não gira a mira', () => {
  expect(kept(3, 5, 960, 4, 2)).toBe(14);
  expect(kept(-3, -960, 5)).toBe(2);
  expect(kept(960)).toBe(0);
});

it('um giro rápido de verdade vale inteiro, até de um mouse que avisa pouco', () => {
  expect(kept(10, 60, 300, 900, 1400, 1100, 500, 80, 5)).toBe(4355);
  // Parado, e já depressa no primeiro aviso.
  expect(kept(2, 700, 1300, 600)).toBe(2602);
});
