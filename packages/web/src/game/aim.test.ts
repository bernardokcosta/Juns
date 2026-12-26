import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InputHub } from './input';

/** Uma página de mentira: só eventos, e um navegador que prende o mouse ou recusa. */
class Page extends EventTarget {
  pointerLockElement: unknown = null;
  allowed = true;
  asked = 0;
  getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500 });
  requestPointerLock = async () => {
    this.asked++;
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
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
const move = (dx: number) => page.tell('pointermove', { pointerType: 'mouse', clientX: 500, clientY: 250, movementX: dx, movementY: 0, getCoalescedEvents: () => [] });
const click = async () => {
  page.tell('pointerdown', { pointerType: 'mouse', button: 0, clientX: 500, clientY: 250 });
  await settle();
};
const shots = () => [input.read(), input.read(), input.read()].filter((i) => i.action).length;

beforeEach(async () => {
  page = new Page();
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', page);
  vi.stubGlobal('navigator', { getGamepads: () => [], userActivation: { isActive: true } });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLButtonElement', class {});
  input = new InputHub(page as unknown as HTMLElement);
  move(0);
  input.setAiming(true);
  await settle();
  move(0);
});
afterEach(() => void vi.unstubAllGlobals());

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
  vi.spyOn(performance, 'now').mockReturnValue(1e6);
  move(3);
  page.tell('keydown', { code: 'KeyW', repeat: false });
  await settle();
  expect(page.asked).toBe(asked);
  await click();
  expect(told).toHaveBeenLastCalledWith(false, false);
  expect(shots()).toBe(0);
  await click();
  expect(shots()).toBe(1);
});

it('se o navegador não deixar mais prender, os cliques voltam a atirar', async () => {
  page.lock(false);
  page.allowed = false;
  for (let i = 0; i < 6 && input.loose; i++) await click();
  expect(input.loose).toBe(false);
  await click();
  expect(shots()).toBeGreaterThan(0);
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
