import { IDLE_INPUT, RulesRoom, suggestedPlan } from '@juns/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RoomClient } from '../net/client';
import { ApiError, type Bridge } from './bridge';
import { wav } from './callSfx';
import { CallDoor } from './door';
import { leaveCall } from './leave';

type Message = Record<string, unknown> & { type: string };

/** O Veyvox de mentira: uma porta por página, e o módulo das regras do outro lado, como no servidor. */
class Veyvox {
  readonly pages: Page[] = [];
  readonly rules = new RulesRoom({ host: 'conta-ana', seed: 's' }, (seat, reliable, bytes) => {
    const page = this.pages[seat];
    if (page?.online) page.port.tell({ type: 'host:realtime_message', from: 'game', channel: reliable ? 'reliable' : 'fast', data: bytes.slice().buffer });
  });
  features: object | undefined = { realtimePort: 1, realtimeSimulation: 1 };
  /** Código da recusa a quem pede o canal. */
  refusal: string | null = null;
  largest = { fast: 0, reliable: 0 };

  open(account: string, name: string): Page {
    const page = new Page(this, this.pages.length, account, name);
    this.pages.push(page);
    return page;
  }
}

class FakePort {
  onmessage: ((e: { data: Message }) => void) | null = null;
  closed = false;
  constructor(private readonly page: Page) {}
  tell(data: Message): void {
    if (!this.closed) this.onmessage?.({ data });
  }
  postMessage(message: Message, transfer: ArrayBuffer[] = []): void {
    if (this.closed || message.type !== 'game:realtime_send') return;
    // Fora de uma conexão nada chega, e o jogo não deve tentar.
    expect(this.page.online).toBe(true);
    const { to, channel, data } = message as unknown as { to: string; channel: 'fast' | 'reliable'; data: ArrayBuffer };
    expect(to).toBe('game');
    expect(transfer).toEqual([data]);
    this.page.veyvox.largest[channel] = Math.max(this.page.veyvox.largest[channel], data.byteLength);
    this.page.veyvox.rules.message(this.page.seat, channel === 'reliable', new Uint8Array(data));
  }
  close(): void {
    this.closed = true;
  }
}

class Page {
  port = new FakePort(this);
  online = false;
  readonly init;
  readonly posts: Message[] = [];
  private readonly listeners = new Map<string, (m: unknown, ports: unknown[]) => void>();

  constructor(readonly veyvox: Veyvox, readonly seat: number, readonly account: string, readonly name: string) {
    this.init = { roomId: 'sala', user: { id: account, displayName: name }, locale: 'pt', features: veyvox.features };
  }
  on(type: string, listener: (m: unknown, ports: unknown[]) => void): () => void {
    this.listeners.set(type, listener);
    return () => {};
  }
  post(type: string, m: object = {}): void {
    this.posts.push({ type, ...m });
    if (type !== 'realtime_open') return;
    const { requestId, port } = m as { requestId: string; port: boolean };
    expect(port).toBe(true);
    const { refusal } = this.veyvox;
    if (refusal) return this.listeners.get('realtime_opened')!({ requestId, ok: false, code: refusal }, []);
    this.port = new FakePort(this);
    this.listeners.get('realtime_opened')!({ requestId, ok: true }, [this.port]);
    // A porta existe antes da conexão.
    this.port.tell({ type: 'host:realtime_state', state: 'reconnecting', congested: false });
    setTimeout(() => this.connect(), 50);
  }
  /** O Veyvox volta sozinho, na mesma porta, ou diz que acabou. */
  private connect(): void {
    const { refusal, rules } = this.veyvox;
    if (refusal === 'game_room_not_found') return this.port.tell({ type: 'host:realtime_state', state: 'closed', congested: false });
    if (refusal) return void setTimeout(() => this.connect(), 500);
    this.online = true;
    rules.enter(this.seat, this.account);
    this.port.tell({ type: 'host:realtime_state', state: 'open', congested: false });
  }
  drop(): void {
    this.online = false;
    this.veyvox.rules.leave(this.seat);
    this.port.tell({ type: 'host:realtime_state', state: 'reconnecting', congested: false });
    setTimeout(() => this.connect(), 100);
  }
  async readRoom(): Promise<unknown> {
    if (this.veyvox.refusal) throw new ApiError(404, this.veyvox.refusal);
    return {};
  }
  async command(body: object): Promise<unknown> {
    this.posts.push(body as Message);
    return {};
  }
  get bridge(): Bridge {
    return this as unknown as Bridge;
  }
}

let veyvox: Veyvox;
const rooms: RoomClient[] = [];
beforeEach(async () => {
  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(1000);
  veyvox = new Veyvox();
  rooms.length = 0;
});
afterEach(() => void vi.useRealTimers());

async function run(seconds: number, until: () => boolean = () => false): Promise<void> {
  for (let t = 0; t < seconds && !until(); t += 0.008) {
    await vi.advanceTimersByTimeAsync(8);
    const now = performance.now() / 1000;
    for (const room of rooms) {
      room.session?.advance(0.008, () => ({ ...IDLE_INPUT, moveX: 1 }), now);
      room.update(now);
      room.tellReady();
    }
    veyvox.rules.run(now);
  }
}

function sit(page: Page): [RoomClient, Promise<void>] {
  const room = new RoomClient(
    new CallDoor(page.bridge),
    { name: page.name, token: 'nao-importa', look: null, plan: suggestedPlan(), count: 6 },
    { changed: () => {}, round: () => {} },
  );
  rooms.push(room);
  return [room, room.open()];
}

async function seated(...openings: Promise<void>[]): Promise<void> {
  await vi.advanceTimersByTimeAsync(100);
  await Promise.all(openings);
}

it('entra na sala do servidor pela porta, e a rodada chega e anda', async () => {
  const [bia, one] = sit(veyvox.open('conta-bia', 'Bia'));
  const [ana, two] = sit(veyvox.open('conta-ana', 'Ana'));
  await seated(one, two);
  await run(0.1);
  // A sala é de quem a criou, mesmo chegando depois.
  expect([ana.leads, bia.leads]).toEqual([true, false]);
  ana.start();
  await run(8, () => (bia.session?.hold ?? 1) === 0);
  await run(3);
  expect(bia.session!.quiet).toBeLessThan(0.1);
  expect(bia.session!.state.t).toBeGreaterThan(0);
  expect(veyvox.largest.fast).toBeLessThan(200);
  expect(veyvox.largest.reliable).toBeLessThan(2048);
});

it('a conexão que cai volta sozinha, quantas vezes for, para o mesmo lugar', async () => {
  const page = veyvox.open('conta-ana', 'Ana');
  const [ana, opening] = sit(page);
  await seated(opening);
  const { youId } = ana;
  for (let i = 0; i < 3; i++) {
    veyvox.refusal = 'closed';
    page.drop();
    await run(3);
    expect(ana.status).toBe('reconnecting');
    veyvox.refusal = null;
    await run(3, () => ana.status === 'open');
    expect([ana.status, ana.youId]).toEqual(['open', youId]);
  }
  // Quem volta é o Veyvox: pedir outro canal desfaria a volta dele.
  expect(page.posts.filter((p) => p.type === 'realtime_open')).toHaveLength(1);
});

it('uma sala que acabou não é tentada para sempre', async () => {
  const page = veyvox.open('conta-ana', 'Ana');
  const [ana, opening] = sit(page);
  await seated(opening);
  veyvox.refusal = 'game_room_not_found';
  page.drop();
  await run(3);
  expect([ana.status, ana.end]).toEqual(['closed', 'lost']);
  const [, again] = sit(page);
  await expect(again).rejects.toMatchObject({ reason: 'no-room' });
});

it.each([undefined, {}, { realtimePort: 1 }])('um Veyvox que não calcula partidas é recusado com o próprio aviso: %j', async (features) => {
  veyvox.features = features;
  const [, opening] = sit(veyvox.open('conta-ana', 'Ana'));
  await expect(opening).rejects.toMatchObject({ reason: 'old-host' });
  expect(veyvox.pages[0]!.posts).toEqual([]);
});

it('sair avisa o servidor antes de o Veyvox fechar o jogo, e não espera para sempre', async () => {
  const page = veyvox.open('conta-ana', 'Ana');
  await leaveCall(page.bridge);
  expect(page.posts.map((p) => p.type)).toEqual(['leave', 'leave_room']);
  page.command = () => new Promise(() => {});
  const leaving = leaveCall(page.bridge);
  await vi.advanceTimersByTimeAsync(900);
  await leaving;
  expect(page.posts.at(-1)!.type).toBe('leave_room');
});

it('o som gravado é um WAV de um canal que não estoura', () => {
  const view = new DataView(wav(new Float32Array([0, 1, -1, 3]), 32_000));
  expect(view.byteLength).toBe(52);
  expect(view.getUint32(0)).toBe(0x52494646);
  expect(view.getUint32(24, true)).toBe(32_000);
  expect([0, 1, 2, 3].map((i) => view.getInt16(44 + 2 * i, true))).toEqual([0, 32767, -32767, 32767]);
});
