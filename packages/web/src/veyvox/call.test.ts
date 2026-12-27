import { MINIGAME_IDS } from '@juns/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GuestRoom } from '../net/guest';
import { HostRoom, type GameResult, type RoomListener } from '../net/host';
import { ApiError, type Bridge, type CallState } from './bridge';
import { CallNetwork } from './callNetwork';
import { wav } from './callSfx';
import { CallSeat } from './seat';

const DT = 1 / 60;

/** Uma chamada de mentira: entrega na hora e guarda o tamanho de tudo que passa. */
class FakeCall {
  readonly people = new Map<string, FakeBridge>();
  fast = 0;
  reliable = 0;
  sent = { fast: 0, reliable: 0 };
  /** Quem o Veyvox conseguiu ligar direto. */
  direct = false;
  /** O servidor: quem é o anfitrião e o que ele ouviu. */
  hostId = 'ana';
  commands: Record<string, unknown>[] = [];
  queries: Record<string, string>[] = [];
  failing: ApiError | null = null;

  add(id: string, name = id): FakeBridge {
    const bridge = new FakeBridge(this, id, name);
    this.people.set(id, bridge);
    return bridge;
  }
  announce(): void {
    const peers = [...this.people.values()].map((p) => ({ userId: p.id, displayName: p.name, connected: p.online, direct: this.direct }));
    for (const p of this.people.values()) if (p.online) p.tell('realtime_peers', { peers: peers.filter((x) => x.userId !== p.id) });
  }
}

class FakeBridge {
  online = false;
  down = false;
  readonly init;
  private readonly listeners = new Map<string, Set<(m: unknown) => void>>();
  readonly posts: string[] = [];

  constructor(private readonly call: FakeCall, readonly id: string, readonly name: string) {
    this.init = { roomId: 'sala', user: { id, displayName: name }, locale: 'pt', audio: { deafened: false, sfxVolume: 1 }, visible: true };
  }
  on(type: string, listener: (m: unknown) => void): () => void {
    const set = this.listeners.get(type) ?? new Set();
    this.listeners.set(type, set.add(listener));
    return () => void set.delete(listener);
  }
  tell(type: string, message: object): void {
    for (const l of [...(this.listeners.get(type) ?? [])]) l(message);
  }
  state(state: CallState): void {
    this.online = state === 'open';
    this.tell('realtime_state', { state, congested: false });
    this.call.announce();
  }
  post(type: string, m: Record<string, unknown> = {}): void {
    this.posts.push(type);
    if (type === 'realtime_open') {
      if (this.down) return this.tell('realtime_opened', { requestId: m.requestId, ok: false, code: 'closed' });
      this.state('open');
      this.tell('realtime_opened', { requestId: m.requestId, ok: true });
    } else if (type === 'realtime_send') {
      const { to, channel, data } = m as { to: string[]; channel: 'fast' | 'reliable'; data: string | ArrayBuffer };
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data).length : data.byteLength;
      this.call[channel] = Math.max(this.call[channel], bytes);
      this.call.sent[channel]++;
      for (const id of to) {
        const target = this.call.people.get(id);
        queueMicrotask(() => target?.online && target.tell('realtime_message', { from: this.id, channel, data }));
      }
    }
  }
  async readRoom(query: Record<string, string>): Promise<unknown> {
    if (this.call.failing) throw this.call.failing;
    this.call.queries.push(query);
    return { hostId: this.call.hostId };
  }
  async command(body: Record<string, unknown>): Promise<unknown> {
    if (this.call.failing) throw this.call.failing;
    this.call.commands.push(body);
    return { hostId: this.call.hostId };
  }
  get real(): Bridge {
    return this as unknown as Bridge;
  }
}

const network = (bridge: FakeBridge, hostId = 'ana') => Object.assign(new CallNetwork(bridge.real), { hostId });
const quiet: RoomListener = { changed: () => {}, round: () => {} };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function table(guests: string[], pool = [...MINIGAME_IDS], rounds = 1) {
  const call = new FakeCall();
  const results: GameResult[] = [];
  const plan = { pool, rounds: { eletroima: rounds, linha: rounds, triagem: rounds } };
  const host = new HostRoom(network(call.add('ana', 'Ana')), 'Ana', null, 6, plan, { ...quiet, closed: (r) => results.push(r) });
  await host.open();
  const rooms: GuestRoom[] = [];
  const run = async (seconds: number, until = () => false) => {
    for (let t = 0; t < seconds && !until(); t += DT) {
      for (const room of [host, ...rooms]) {
        room.session?.advance(DT, () => ({ moveX: 0, moveZ: 0, aim: 0, tilt: 0, action: false, push: false }));
        room.update(DT);
      }
      if (host.phase === 'round') host.nextRound();
      await vi.advanceTimersByTimeAsync(1000 * DT);
    }
  };
  for (const name of guests) {
    const room = new GuestRoom(network(call.add(name.toLowerCase(), name)), '', 'outro nome', null, `ficha-${name}`, quiet);
    rooms.push(room);
    const opening = room.open();
    await run(0.2);
    await opening;
  }
  await run(0.5);
  return { call, host, rooms, results, run };
}

describe('rede da chamada', () => {
  it('todos entram, com o nome que têm no Veyvox', async () => {
    const { host, rooms } = await table(['Bia', 'Caio']);
    expect(host.info.members.map((m) => m.name)).toEqual(['Ana', 'Bia', 'Caio']);
    expect(rooms.every((r) => r.status === 'open')).toBe(true);
  });

  it('com seis pessoas, em todos os minijogos, nada passa do limite do canal', async () => {
    const { call, host, rooms, results, run } = await table(['Bia', 'Caio', 'Duda', 'Edu', 'Fabi']);
    host.start();
    await run(900, () => host.phase === 'final');
    expect(host.phase).toBe('final');
    expect(results).toHaveLength(MINIGAME_IDS.length);
    expect(rooms.every((r) => r.status === 'open')).toBe(true);
    expect(call.fast).toBeGreaterThan(0);
    expect(call.fast).toBeLessThanOrEqual(1200);
    expect(call.reliable).toBeLessThanOrEqual(14 * 1024);
  }, 60_000);

  it.each([[false, 30], [true, 60]])('um retrato só serve a todos (direto: %s)', async (direct, rate) => {
    const { call, host, rooms, run } = await table(['Bia', 'Caio', 'Duda', 'Edu', 'Fabi'], ['eletroima'], 3);
    call.direct = direct;
    call.announce();
    host.start();
    await run(12, () => host.session!.state.tick > 60);
    call.sent.fast = 0;
    await run(2);
    // Os retratos do anfitrião e as entradas dos cinco convidados. Antes eram 150 e 300 por segundo.
    expect(call.sent.fast / 2).toBeGreaterThan(rate * 6 * 0.9);
    expect(call.sent.fast / 2).toBeLessThan(rate * 6 * 1.15);
    for (const room of rooms) expect(Math.abs(room.session!.state.tick - host.session!.state.tick)).toBeLessThan(8);
  });

  it('o resultado leva as contas de quem jogou, e uma chave diferente por minijogo', async () => {
    const { host, results, run } = await table(['Bia'], ['eletroima', 'triagem']);
    host.start();
    await run(600, () => host.phase === 'final');
    expect(results.map((r) => r.places.map(([who]) => who).sort())).toEqual([['ana', 'bia'], ['ana', 'bia']]);
    expect(results.every((r) => r.count === 6)).toBe(true);
    expect(new Set(results.map((r) => r.key)).size).toBe(2);
  }, 60_000);

  it('quem cai volta para o próprio lugar', async () => {
    const { call, host, rooms, run } = await table(['Bia']);
    host.start();
    await run(12);
    const bia = call.people.get('bia')!;
    bia.down = true;
    bia.state('reconnecting');
    await run(3);
    expect(rooms[0]!.status).toBe('reconnecting');
    bia.down = false;
    bia.state('open');
    await run(6, () => rooms[0]!.status === 'open');
    expect(rooms[0]!.status).toBe('open');
    expect(host.info.members.map((m) => m.name)).toEqual(['Ana', 'Bia']);
  });

  it('mensagem quebrada ou de quem não está na sala é ignorada', async () => {
    const { call, host, run } = await table(['Bia']);
    const ana = call.people.get('ana')!;
    for (const data of [null, 7, '', '{', '[]', '["msg"]', '["open",3]', '["msg","00000000",{}]', new ArrayBuffer(0), Uint8Array.of(200, 1).buffer, Uint8Array.of(1, 0, 0, 0, 0, 9).buffer]) {
      ana.tell('realtime_message', { from: 'intruso', channel: 'reliable', data });
      ana.tell('realtime_message', { from: 'intruso', channel: 'fast', data });
    }
    await run(1);
    expect(host.info.members).toHaveLength(2);
  });

  it('sem anfitrião na chamada, entrar falha em vez de esperar para sempre', async () => {
    const call = new FakeCall();
    const joining = network(call.add('bia')).join().catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await joining).toBeInstanceOf(Error);
  });
});

describe('lugar na sala', () => {
  const sit = async (call: FakeCall, id: string) => {
    const net = network(call.add(id), '');
    const hosts: [boolean, boolean][] = [];
    const gone = vi.fn();
    const seat = new CallSeat(call.people.get(id)!.real, net, (you, first) => hosts.push([you, first]), gone);
    await vi.advanceTimersByTimeAsync(10);
    return { seat, net, hosts, gone };
  };

  it('diz quem é o anfitrião ao entrar e quando ele muda', async () => {
    const call = new FakeCall();
    const { net, hosts } = await sit(call, 'bia');
    expect([net.hostId, hosts]).toEqual(['ana', [[false, true]]]);
    call.hostId = 'bia';
    await vi.advanceTimersByTimeAsync(3000);
    expect([net.hostId, hosts[1]]).toEqual(['bia', [true, false]]);
  });

  it('avisa o servidor que o anfitrião sumiu da chamada', async () => {
    const call = new FakeCall();
    const { net } = await sit(call, 'bia');
    void net.join().catch(() => {});
    await vi.advanceTimersByTimeAsync(3100);
    expect(call.queries.at(-1)).toEqual({ missing: 'ana' });
  });

  it('só sai da sala quando o servidor diz que ela acabou', async () => {
    const call = new FakeCall();
    const { gone } = await sit(call, 'bia');
    call.failing = new ApiError(0, 'timeout');
    await vi.advanceTimersByTimeAsync(6000);
    expect(gone).not.toHaveBeenCalled();
    call.failing = new ApiError(404, 'game_room_not_found');
    await vi.advanceTimersByTimeAsync(3000);
    expect(gone).toHaveBeenCalledOnce();
  });

  it('repete o resultado que não chegou e não manda partida de uma pessoa só', async () => {
    const call = new FakeCall();
    const { seat } = await sit(call, 'ana');
    void seat.tellResult({ key: 'a', count: 4, places: [['ana', 1]] });
    call.failing = new ApiError(503, 'timeout');
    void seat.tellResult({ key: 'b', count: 4, places: [['ana', 1], ['bia', 2]] });
    await vi.advanceTimersByTimeAsync(1000);
    call.failing = null;
    await vi.advanceTimersByTimeAsync(5000);
    expect(call.commands).toEqual([{ type: 'result', key: 'b', count: 4, results: [{ userId: 'ana', place: 1 }, { userId: 'bia', place: 2 }] }]);
  });
});

it('o som gravado é um WAV de um canal que não estoura', () => {
  const view = new DataView(wav(new Float32Array([0, 1, -1, 3]), 32_000));
  expect(view.byteLength).toBe(52);
  expect(view.getUint32(0)).toBe(0x52494646);
  expect(view.getUint32(24, true)).toBe(32_000);
  expect([0, 1, 2, 3].map((i) => view.getInt16(44 + 2 * i, true))).toEqual([0, 32767, -32767, 32767]);
});
