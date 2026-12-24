import { createMatch, IDLE_INPUT, type EletroimaEvent, type PlayerInput } from '@juns/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaySession } from '../game/session';
import { FakeNetwork } from './fakeNetwork';
import { GuestRoom } from './guest';
import { GuestSession } from './guestSession';
import { HostRoom } from './host';
import { InputQueue } from './inputQueue';
import { cleanCode, cleanName, readInputs, readSnapshot, readToHost } from './protocol';

const DT = 1 / 60;
const GOOD = { delay: 0.05, jitter: 0.03, loss: 0.05 };
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** Uma pessoa simulada: anda em círculos, mudando de direção, e aperta os botões. */
const walker = (phase: number) => {
  let step = 0;
  return (): PlayerInput => {
    step++;
    const a = phase + Math.floor(step / 40) * 1.9;
    return { moveX: Math.sin(a), moveZ: Math.cos(a), aim: null, action: step % 23 === 0 };
  };
};

class Table {
  readonly net: FakeNetwork;
  readonly host: HostRoom;
  readonly guests: GuestRoom[] = [];
  readonly events = new Map<object, EletroimaEvent[]>();
  private readonly reads = new Map<object, () => PlayerInput>();

  constructor(options: ConstructorParameters<typeof FakeNetwork>[0], count: number) {
    this.net = new FakeNetwork(options);
    this.host = new HostRoom(this.net, 'Ana', count, this.watch());
  }
  private watch() {
    return { changed: () => {}, round: (_: PlaySession) => {} };
  }
  async addGuest(name: string, token = `token-${name}`): Promise<GuestRoom> {
    const guest = new GuestRoom(this.net, this.host.code, name, token, this.watch());
    this.guests.push(guest);
    await guest.open();
    return guest;
  }
  private tick(room: HostRoom | GuestRoom, dt: number): void {
    let read = this.reads.get(room);
    if (!read) this.reads.set(room, (read = walker(this.reads.size)));
    const events = room.session?.advance(dt, read) ?? [];
    this.events.set(room, [...(this.events.get(room) ?? []), ...events]);
    room.update(dt);
  }
  async run(seconds: number, until: () => boolean = () => false, each: () => void = () => {}): Promise<void> {
    for (let t = 0; t < seconds && !until(); t += DT) {
      this.net.advance(DT);
      this.tick(this.host, DT);
      for (const g of this.guests) this.tick(g, DT);
      each();
      await flush();
    }
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

describe('sala', () => {
  it('convidados entram, recebem lugar próprio e veem a mesma lista', async () => {
    const t = new Table(GOOD, 4);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    const caio = await t.addGuest('Caio');
    await t.run(1);
    expect(t.host.info.members.map((m) => m.name)).toEqual(['Ana', 'Bia', 'Caio']);
    expect(bia.room).toEqual(t.host.info);
    expect(caio.room).toEqual(t.host.info);
    expect(new Set(t.host.info.members.map((m) => m.seat)).size).toBe(3);
  });

  it('a sétima pessoa é recusada', async () => {
    const t = new Table(GOOD, 2);
    await t.host.open();
    for (let i = 0; i < 6; i++) {
      await t.addGuest(`Gente${i}`);
      await t.run(0.5);
    }
    expect(t.host.count).toBe(6);
    expect(t.guests[5]!.end).toBe('full');
    expect(t.guests[4]!.status).toBe('open');
  });

  it('sair antes da partida libera o lugar; o anfitrião sair encerra para todos', async () => {
    const t = new Table(GOOD, 4);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    const caio = await t.addGuest('Caio');
    await t.run(1);
    bia.close();
    await t.run(1);
    expect(t.host.info.members.map((m) => m.name)).toEqual(['Ana', 'Caio']);
    t.host.close();
    await t.run(1);
    expect(caio.end).toBe('host-left');
  });

  it('entrar em sala que não existe falha', async () => {
    const t = new Table(GOOD, 4);
    const guest = new GuestRoom(t.net, 'NADA1', 'Bia', 'token-bia', { changed() {}, round() {} });
    await expect(guest.open()).rejects.toMatchObject({ reason: 'no-room' });
  });
});

describe('partida pela rede', () => {
  it.each([
    ['boa', GOOD],
    ['ruim', { delay: 0.12, jitter: 0.08, loss: 0.2 }],
  ])('rede %s: o convidado vê a mesma partida até o placar final', async (_, options) => {
    const t = new Table(options, 4);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    await t.run(1);
    t.host.start();
    await t.run(1);

    const you = bia.session!.roster.findIndex((c) => c.you);
    expect(bia.session!.roster[you]!.name).toBe('Bia');
    let sum = 0;
    let samples = 0;
    let pendingChecks: { round: number; tick: number; x: number; z: number }[] = [];
    let early = 0;
    let round = 0;
    const history: { x: number; z: number }[][] = [];
    await t.run(
      600,
      () => bia.phase === 'final' && bia.session!.settled,
      () => {
        if (t.host.phase === 'round') t.host.nextRound();
        const s = bia.session!;
        const h = t.host.session!;
        if (s.round !== round) {
          round = s.round;
          history.length = 0;
        }
        history[h.state.tick] = h.state.players.map((p) => ({ x: p.x, z: p.z }));
        // Compara o previsto com o que o anfitrião de fato teve naquele mesmo passo.
        const seen = pendingChecks.filter((c) => c.round === round && history[c.tick]);
        for (const c of seen) {
          const real = history[c.tick]![you]!;
          const d = Math.hypot(real.x - c.x, real.z - c.z);
          sum += d;
          samples++;
        }
        pendingChecks = pendingChecks.filter((c) => c.round === round && !history[c.tick]);
        const me = s.state.players[you]!;
        if (me.alive && !s.settled) pendingChecks.push({ round, tick: s.state.tick, x: me.x, z: me.z });
        s.state.players.forEach((p, i) => {
          // Morte nunca aparece no convidado antes de acontecer no anfitrião.
          if (!p.alive && h.match.finished === s.match.finished && !s.settled && h.state.players[i]!.alive) early++;
        });
      },
    );
    if (process.env.REPORT) console.log(`erro médio ${(sum / samples).toFixed(3)} m, ${samples} amostras, pacote ${t.net.fastBytes} B`);
    expect(bia.phase).toBe('final');
    expect(bia.session!.match).toEqual(t.host.session!.match);
    expect(samples).toBeGreaterThan(500);
    // Média de poucos centímetros: o próprio boneco quase nunca é corrigido.
    expect(sum / samples).toBeLessThan(options === GOOD ? 0.12 : 0.35);
    // O canal rápido precisa caber no limite de um pacote de rede comum, com folga.
    expect(t.net.fastBytes).toBeLessThan(1200);
    // Mortes e vitória chegam ao convidado exatamente uma vez.
    const count = (room: object, type: string) => t.events.get(room)!.filter((e) => e.type === type).length;
    expect(count(bia, 'pass')).toBe(count(t.host, 'pass'));
    expect(count(bia, 'pass')).toBeGreaterThan(5);
    expect(count(bia, 'caught')).toBe(count(t.host, 'caught'));
    expect(count(bia, 'win')).toBe(count(t.host, 'win'));
    expect(early).toBe(0);
  }, 60_000);

  it('quem cai vira bot e retoma o mesmo lugar ao voltar', async () => {
    const t = new Table(GOOD, 4);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    await t.run(1);
    t.host.start();
    await t.run(5);
    const seat = () => t.host.session!.roster.find((c) => c.name === 'Bia')!;
    expect(seat().bot).toBe(false);
    t.net.cut(t.net.links[0]!);
    await t.run(12, () => bia.status === 'reconnecting');
    expect(bia.status).toBe('reconnecting');
    await t.run(4, () => bia.status === 'open');
    await t.run(1);
    expect(bia.status).toBe('open');
    expect(seat().bot).toBe(false);
    expect(t.host.info.members.filter((m) => m.name === 'Bia')).toHaveLength(1);
    // De volta e andando junto com o anfitrião.
    if (t.host.phase === 'play') expect(bia.session!.quiet).toBeLessThan(0.5);
  });

  it('quem some no meio da partida não trava os outros', async () => {
    const t = new Table(GOOD, 3);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    const caio = await t.addGuest('Caio');
    await t.run(1);
    t.host.start();
    await t.run(4);
    bia.close();
    t.guests.shift();
    await t.run(1);
    expect(t.host.session!.roster.find((c) => c.name === 'Bia')!.bot).toBe(true);
    await t.run(400, () => caio.phase === 'round');
    expect(caio.phase).toBe('round');
  }, 30_000);

  it('quem chega no meio assiste e entra na próxima partida', async () => {
    const t = new Table(GOOD, 3);
    await t.host.open();
    await t.addGuest('Bia');
    await t.run(1);
    t.host.start();
    await t.run(6);
    const caio = await t.addGuest('Caio');
    await t.run(1);
    expect(caio.session!.roster.some((c) => c.you)).toBe(false);
    expect(Math.abs(caio.session!.state.tick - t.host.session!.state.tick)).toBeLessThan(30);
    t.host.toLobby();
    t.host.start();
    await t.run(1);
    expect(caio.session!.roster.find((c) => c.you)?.name).toBe('Caio');
  });
});

describe('dados que chegam de fora', () => {
  it('lixo não derruba o anfitrião', async () => {
    const t = new Table(GOOD, 3);
    await t.host.open();
    await t.addGuest('Bia');
    await t.run(1);
    t.host.start();
    await t.run(1);
    const link = t.net.links[0]!;
    for (const junk of [null, 5, 'x', [], {}, { type: 'hello' }, { type: 'start' }, { type: 'hello', version: 1, token: 'x'.repeat(999), name: {} }]) {
      link.send(junk);
    }
    for (const junk of ['', '{', '[]', '[1,1,[[9999,0,null,0]]]', '[1,-5,[]]', JSON.stringify([1, 1, Array(500).fill([0, 0, null, 0])])]) {
      link.sendFast(junk);
    }
    const before = t.host.session!.state.tick;
    await t.run(2);
    expect(t.host.session!.state.tick).toBeGreaterThan(before + 100);
    expect(t.host.session!.state.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z))).toBe(true);
  });

  it('nomes, códigos e pacotes são limpos', () => {
    expect(cleanName('  Zé\u0000\u202E  da   Silva Sauro Neto ', 'Visita')).toBe('Zé da Silva Sa');
    expect(cleanName('   ', 'Visita')).toBe('Visita');
    expect(cleanCode(' ab-c2 3x')).toBe('ABC23');
    expect(readToHost({ type: 'hello', version: 1, token: 'curto', name: 'x' })).toBeNull();
    expect(readInputs('[1,1,[[0,0,null,1]]]')?.inputs).toEqual([{ ...IDLE_INPUT, action: true }]);
    expect(readSnapshot('[1,2]')).toBeNull();
  });
});

it('prever o sorteio com alguém encostado não deixa o peso sem dono', () => {
  const roster = ['a', 'b'].map((id, i) => ({ id, name: id, color: '#fff', hat: i, bot: false, you: i === 0 }));
  const s = new GuestSession(1, roster, createMatch(['a', 'b'], 3), 'x', false, () => {});
  Object.assign(s.state, { phase: 'pick', picked: 1, t: 1, duration: 1.05 });
  s.state.players.forEach((p, i) => Object.assign(p, { x: i * 0.85, z: 0 }));
  for (let i = 0; i < 20; i++) s.advance(DT, () => IDLE_INPUT);
  expect(s.state.phase).toBe('chase');
  expect(s.state.holder).toBe(1);
});

describe('fila de entradas', () => {
  const press = (action: boolean): PlayerInput => ({ ...IDLE_INPUT, moveX: 1, action });

  it('ignora repetidas, mantém a ordem e confirma a última usada', () => {
    const q = new InputQueue();
    q.push(1, [press(false), press(true)]);
    q.push(1, [press(false), press(true), press(false)]);
    expect([q.take(), q.take(), q.take()].map((i) => i.action)).toEqual([false, true, false]);
    expect(q.ack).toBe(3);
  });

  it('sem pacotes repete o movimento por pouco tempo e depois solta', () => {
    const q = new InputQueue();
    q.push(1, [press(true)]);
    q.take();
    expect(q.take()).toEqual(press(false));
    for (let i = 0; i < 20; i++) q.take();
    expect(q.take().moveX).toBe(0);
  });

  it('encolhe a folga depois de uma rajada sem perder o toque de botão', () => {
    const q = new InputQueue();
    q.push(1, Array.from({ length: 60 }, (_, i) => press(i === 5)));
    let pressed = false;
    for (let i = 0; i < 40; i++) pressed = q.take().action || pressed;
    expect(pressed).toBe(true);
    expect(q.ack).toBe(60);
  });
});
