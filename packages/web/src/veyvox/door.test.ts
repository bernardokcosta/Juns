import { IDLE_INPUT, RulesRoom, SIM_HZ, suggestedPlan } from '@juns/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RoomClient } from '../net/client';
import { readRanking } from './bridge';
import { wav } from './callSfx';
import { CallDoor } from './door';
import { leaveCall } from './leave';
import type { Line, Message, Rank, Ranking } from './veyvox';

/** A hora da sala não é a da página. */
const ROOM_AHEAD = 5_000;

/** O servidor de mentira: o módulo das regras do outro lado de uma conexão por pessoa. */
class Server {
  readonly pages: Page[] = [];
  readonly rules = new RulesRoom({ host: 'conta-ana', seed: 's' }, (seat, reliable, bytes) => {
    const line = this.pages[seat]?.line;
    if (line?.isOpen) line.tell('message', { data: bytes.slice().buffer, from: 'game', reliable });
  });
  /** Código da recusa a quem tenta entrar. */
  refusal: string | null = null;
  largest = { fast: 0, reliable: 0 };

  open(account: string, name: string): Page {
    const page = new Page(this, this.pages.length, account, name);
    this.pages.push(page);
    return page;
  }
}

/** O que `connect()` do Veyvox devolve, com uma rede que cai quando o teste quer. */
class FakeLine {
  isOpen = true;
  readonly roundTrip = 40;
  readonly jitter = 5;
  private readonly listeners = new Map<string, (value: never) => void>();

  constructor(private readonly page: Page) {}

  get time(): number {
    return performance.now() + ROOM_AHEAD;
  }
  on(type: string, listener: (value: never) => void): () => void {
    this.listeners.set(type, listener);
    return () => {};
  }
  tell(type: string, value?: Message | { code: string }): void {
    this.listeners.get(type)?.(value as never);
  }
  send(data: Uint8Array, { to = 'game', reliable = false } = {}): boolean {
    // Fora de uma conexão nada chega, e o jogo não deve tentar.
    expect([this.isOpen, to]).toEqual([true, 'game']);
    const { server, seat } = this.page;
    const way = reliable ? 'reliable' : 'fast';
    server.largest[way] = Math.max(server.largest[way], data.byteLength);
    server.rules.message(seat, reliable, data.slice());
    return true;
  }
  close(): void {
    this.isOpen = false;
  }
}

class Page {
  line: FakeLine | null = null;
  connections = 0;
  /** O que a página pediu ao Veyvox, por ordem. */
  readonly asked: string[] = [];

  constructor(readonly server: Server, readonly seat: number, private readonly account: string, readonly name: string) {}

  async connect(): Promise<Line> {
    this.connections++;
    await new Promise((resolve) => setTimeout(resolve, 50));
    if (this.server.refusal) throw Object.assign(new Error(), { code: this.server.refusal });
    this.line = new FakeLine(this);
    this.server.rules.enter(this.seat, this.account);
    return this.line as unknown as Line;
  }

  /** A rede cai. O Veyvox volta sozinho na mesma conexão, ou diz que acabou. */
  drop(): void {
    const line = this.line!;
    line.isOpen = false;
    this.server.rules.leave(this.seat);
    line.tell('away');
    const back = () => {
      const { refusal, rules } = this.server;
      if (refusal === 'game_room_not_found') return line.tell('close', { code: refusal });
      if (refusal) return void setTimeout(back, 500);
      line.isOpen = true;
      rules.enter(this.seat, this.account);
      line.tell('open');
    };
    setTimeout(back, 100);
  }

  async state<T>(): Promise<T> {
    if (this.server.refusal) throw Object.assign(new Error(), { code: this.server.refusal });
    return {} as T;
  }
  async command<T>(body: unknown): Promise<T> {
    this.asked.push((body as { type: string }).type);
    return {} as T;
  }
  leave(): void {
    this.asked.push('fechar');
  }
}

let server: Server;
const rooms: RoomClient[] = [];
beforeEach(async () => {
  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(1000);
  server = new Server();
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
    server.rules.run(now);
  }
}

function sit(page: Page): [RoomClient, Promise<void>] {
  const room = new RoomClient(
    new CallDoor(page),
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

it('entra na sala do servidor, e a rodada chega e anda', async () => {
  const [bia, one] = sit(server.open('conta-bia', 'Bia'));
  const [ana, two] = sit(server.open('conta-ana', 'Ana'));
  await seated(one, two);
  await run(0.1);
  // A sala é de quem a criou, mesmo chegando depois.
  expect([ana.leads, bia.leads]).toEqual([true, false]);
  ana.start();
  await run(8, () => (bia.session?.hold ?? 1) === 0);
  await run(3);
  expect(bia.session!.quiet).toBeLessThan(0.1);
  expect(bia.session!.state.t).toBeGreaterThan(0);
  expect(server.largest.fast).toBeLessThan(200);
  expect(server.largest.reliable).toBeLessThan(2048);
});

it('a hora e a distância do servidor vêm da conexão', async () => {
  const door = new CallDoor(server.open('conta-ana', 'Ana'));
  expect(door.lead()).toBeNull();
  const opening = door.open();
  await vi.advanceTimersByTimeAsync(100);
  await opening;
  expect(door.now()).toBeCloseTo((performance.now() + ROOM_AHEAD) / 1000);
  // Ida e volta, duas vezes o tremor e um passo.
  expect(door.lead()).toBeCloseTo(0.05 + 1 / SIM_HZ);
});

it('a conexão que cai volta sozinha, quantas vezes for, para o mesmo lugar', async () => {
  const page = server.open('conta-ana', 'Ana');
  const [ana, opening] = sit(page);
  await seated(opening);
  const { youId } = ana;
  for (let i = 0; i < 3; i++) {
    server.refusal = 'closed';
    page.drop();
    await run(3);
    expect(ana.status).toBe('reconnecting');
    server.refusal = null;
    await run(3, () => ana.status === 'open');
    expect([ana.status, ana.youId]).toEqual(['open', youId]);
  }
  // Quem volta é o Veyvox: pedir outra conexão desfaria a volta dele.
  expect(page.connections).toBe(1);
});

it('uma sala que acabou não é tentada para sempre', async () => {
  const page = server.open('conta-ana', 'Ana');
  const [ana, opening] = sit(page);
  await seated(opening);
  server.refusal = 'game_room_not_found';
  page.drop();
  await run(3);
  expect([ana.status, ana.end]).toEqual(['closed', 'lost']);
  const [, again] = sit(page);
  const refused = expect(again).rejects.toMatchObject({ reason: 'no-room' });
  await vi.advanceTimersByTimeAsync(100);
  await refused;
});

it('sem conexão a tempo avisa que está fora do ar, e fecha a que chegar depois de desistir', async () => {
  const page = server.open('conta-ana', 'Ana');
  const line = new FakeLine(page);
  page.connect = () => new Promise((resolve) => void setTimeout(() => resolve(line as unknown as Line), 20_000));
  const door = new CallDoor(page);
  const refused = expect(door.open()).rejects.toMatchObject({ reason: 'offline' });
  await vi.advanceTimersByTimeAsync(9_000);
  await refused;
  door.close();
  await vi.advanceTimersByTimeAsync(12_000);
  expect(line.isOpen).toBe(false);
});

it('sair avisa o servidor antes de o Veyvox fechar o jogo, e não espera para sempre', async () => {
  const page = server.open('conta-ana', 'Ana');
  await leaveCall(page);
  expect(page.asked).toEqual(['leave', 'fechar']);
  page.command = () => new Promise(() => {});
  const leaving = leaveCall(page);
  await vi.advanceTimersByTimeAsync(900);
  await leaving;
  expect(page.asked).toEqual(['leave', 'fechar', 'fechar']);
});

it('quem não está entre os primeiros do ranking aparece no fim, se já jogou', async () => {
  const ranked = (userId: string, rank: number, totalXp: number, nickname: string | null = null): Rank => ({
    rank, totalXp, wins: 0, completedRounds: 1,
    user: { userId, username: userId, displayName: `Nome ${userId}`, nickname, avatarUrl: null, avatarColor: '#888' },
  });
  const entries = [ranked('bia', 1, 90, 'Bibi'), ranked('caio', 2, 80)];
  const page = { gameId: 'juns', spaceId: 's', limit: 2, offset: 0, total: 3, entries };
  const read = (me: Rank) => readRanking({ ranking: async (): Promise<Ranking> => ({ ...page, me }) }, 2);
  expect((await read(ranked('ana', 7, 10))).map((e) => [e.rank, e.name])).toEqual([[1, 'Bibi'], [2, 'Nome caio'], [7, 'Nome ana']]);
  expect(await read(ranked('ana', 9, 0))).toHaveLength(2);
  expect(await read(entries[1]!)).toHaveLength(2);
});

it('o som gravado é um WAV de um canal que não estoura', () => {
  const view = new DataView(wav(new Float32Array([0, 1, -1, 3]), 32_000));
  expect(view.byteLength).toBe(52);
  expect(view.getUint32(0)).toBe(0x52494646);
  expect(view.getUint32(24, true)).toBe(32_000);
  expect([0, 1, 2, 3].map((i) => view.getInt16(44 + 2 * i, true))).toEqual([0, 32767, -32767, 32767]);
});
