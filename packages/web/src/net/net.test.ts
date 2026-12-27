import {
  createMatch,
  IDLE_INPUT,
  MINIGAME_IDS,
  packInput,
  unpackInput,
  type AnyEvent,
  type EletroimaState,
  type MinigameId,
  type PlayerInput,
} from '@juns/engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packLook, PARTS, presetLook, randomLook, readLook, type Look } from '../game/look';
import type { PlaySession } from '../game/session';
import { decode, encode } from './bytes';
import { FakeNetwork, settle } from './fakeNetwork';
import { GuestRoom } from './guest';
import { GuestSession } from './guestSession';
import { HostRoom } from './host';
import { InputQueue } from './inputQueue';
import { cleanCode, cleanName, readInputs, readSeats, readSnapshot, readToHost, writeInputs, writeSnapshot } from './protocol';

const DT = 1 / 60;
const GOOD = { delay: 0.05, jitter: 0.03, loss: 0.05 };

/** Uma pessoa simulada: anda em círculos, mudando de direção, e aperta os botões. */
const walker = (phase: number) => {
  let step = 0;
  return (): PlayerInput => {
    step++;
    const a = phase + Math.floor(step / 40) * 1.9;
    return { moveX: Math.sin(a), moveZ: Math.max(-1, Math.cos(a) - 0.25), aim: Math.sin(step / 50) * 0.3, tilt: -0.25, action: step % 23 === 0 };
  };
};

class Table {
  readonly net: FakeNetwork;
  readonly host: HostRoom;
  readonly guests: GuestRoom[] = [];
  readonly events = new Map<object, AnyEvent[]>();
  private readonly reads = new Map<object, () => PlayerInput>();

  constructor(options: ConstructorParameters<typeof FakeNetwork>[0], count: number, pool: MinigameId[] = ['eletroima']) {
    this.net = new FakeNetwork(options);
    this.host = new HostRoom(this.net, 'Ana', null, count, { pool, rounds: { eletroima: 3, linha: 3, triagem: 3 } }, this.watch());
  }
  private watch() {
    return { changed: () => {}, round: (_: PlaySession) => {} };
  }
  async addGuest(name: string, token = `token-${name}`, look: Look | null = null): Promise<GuestRoom> {
    const guest = new GuestRoom(this.net, this.host.code, name, look, token, this.watch());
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
      await settle();
    }
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  // Partidas iguais em toda execução. SEED=n experimenta outras.
  let seed = Number(process.env.SEED ?? 1);
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((out) => {
    const list = out as Uint8Array;
    for (let i = 0; i < list.length; i++) list[i] = seed = (seed * 48271) % 2147483647;
    return out;
  });
});

describe('sala', () => {
  it('convidados entram, recebem lugar próprio e veem a mesma lista', async () => {
    const t = new Table(GOOD, 4);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    // Um pacote perdido atrasaria a apresentação dela, e quem se apresenta primeiro senta primeiro.
    await t.run(1);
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

  it('cada um aparece para todos com a própria aparência', async () => {
    const t = new Table(GOOD, 4);
    await t.host.open();
    const mine = { ...presetLook(3), hat: 6, print: 5 };
    const bia = await t.addGuest('Bia', undefined, mine);
    const caio = await t.addGuest('Caio');
    await t.run(1);
    const changed = { ...mine, mask: 10 };
    bia.setLook(changed);
    t.host.setLook(presetLook(8));
    await t.run(1);
    t.host.start();
    await t.run(1);
    for (const room of [t.host, bia, caio]) {
      const { roster } = room.session!;
      expect(roster.find((c) => c.name === 'Bia')!.look).toEqual(changed);
      expect(roster.find((c) => c.name === 'Ana')!.look).toEqual(presetLook(8));
      // Quem nunca montou a sua usa a do lugar na mesa.
      const plain = roster.find((c) => c.name === 'Caio')!;
      expect(plain.look).toEqual(presetLook(plain.seat));
    }
  });

  it('entrar em sala que não existe falha', async () => {
    const t = new Table(GOOD, 4);
    const guest = new GuestRoom(t.net, 'NADA1', 'Bia', null, 'token-bia', { changed() {}, round() {} });
    await expect(guest.open()).rejects.toMatchObject({ reason: 'no-room' });
  });
});

describe('partida pela rede', () => {
  const BAD = { delay: 0.12, jitter: 0.08, loss: 0.2 };
  // 56 kbps, menos de metade do que a partida usa numa rede boa.
  const SLOW = { delay: 0.1, jitter: 0.05, loss: 0.02, bandwidth: 7000 };
  it.each([
    ['eletroima', 'boa', GOOD],
    ['eletroima', 'ruim', BAD],
    ['eletroima', 'lenta', SLOW],
    ['linha', 'boa', GOOD],
    ['linha', 'ruim', BAD],
    ['linha', 'lenta', SLOW],
    ['linha', 'ruim, pelo servidor da chamada', { ...BAD, relayed: true }],
    ['triagem', 'boa', GOOD],
    ['triagem', 'ruim', BAD],
    ['triagem', 'lenta', SLOW],
  ] as const)('%s em rede %s: o convidado vê a mesma partida até o placar final', async (minigame, _, options) => {
    const t = new Table(options, 4, [minigame]);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    await t.run(1);
    t.host.start();
    await t.run(1);
    expect(bia.session!.minigame).toBe(minigame);

    const you = bia.session!.roster.findIndex((c) => c.you);
    expect(bia.session!.roster[you]!.name).toBe('Bia');
    let sum = 0;
    let samples = 0;
    let pendingChecks: { round: number; tick: number; x: number; z: number }[] = [];
    let early = 0;
    let round = 0;
    let behind = 0;
    const history: { x: number; z: number }[][] = [];
    await t.run(
      900,
      () => bia.phase === 'final' && bia.session!.settled,
      () => {
        if (t.host.phase === 'round') t.host.nextRound();
        const s = bia.session!;
        const h = t.host.session!;
        if (s.round !== round) {
          round = s.round;
          history.length = 0;
        }
        if (s.round === t.host.round && !s.settled && h.state.tick > 120) behind = Math.max(behind, h.state.tick - s.state.tick);
        history[h.state.tick] = h.state.players.map((p) => ({ x: p.x, z: p.z }));
        // Compara o previsto com o que o anfitrião de fato teve naquele mesmo passo.
        const seen = pendingChecks.filter((c) => c.round === round && history[c.tick]);
        for (const c of seen) {
          const real = history[c.tick]![you]!;
          const d = Math.hypot(real.x - c.x, real.z - c.z);
          // Troca de vez: um já está na torre e o outro ainda não.
          if (d > 8) continue;
          sum += d;
          samples++;
        }
        pendingChecks = pendingChecks.filter((c) => c.round === round && !history[c.tick]);
        const me = s.state.players[you]!;
        if (me.alive && !s.settled) pendingChecks.push({ round, tick: s.state.tick, x: me.x, z: me.z });
        s.state.players.forEach((p, i) => {
          // Morte nunca aparece no convidado antes de acontecer no anfitrião.
          if (minigame !== 'linha' && !p.alive && h.match.finished === s.match.finished && !s.settled && h.state.players[i]!.alive) early++;
        });
      },
    );
    if (process.env.REPORT) console.log(`${minigame}: erro médio ${(sum / samples).toFixed(3)} m, ${samples} amostras, pacote ${t.net.fastBytes} B, ${(t.net.totalFast / t.net.now / 1000).toFixed(1)} kB/s nos dois sentidos, atraso máximo ${behind} passos`);
    expect(bia.phase).toBe('final');
    expect(bia.session!.match).toEqual(t.host.session!.match);
    expect(samples).toBeGreaterThan(500);
    // Rede lenta perde retratos, mas não acumula atraso.
    expect(behind).toBeLessThan(30);
    // Média de poucos centímetros: o próprio boneco quase nunca é corrigido.
    expect(sum / samples).toBeLessThan(options === GOOD ? 0.12 : options === BAD ? 0.35 : 0.5);
    // O canal rápido precisa caber no limite de um pacote de rede comum, com folga.
    expect(t.net.fastBytes).toBeLessThan(1200);
    // Mortes e vitória chegam ao convidado exatamente uma vez.
    const count = (room: object, type: string) => t.events.get(room)!.filter((e) => e.type === type).length;
    const decisive = { eletroima: ['pass', 'caught', 'win'], linha: ['hit', 'wound', 'shove', 'boom', 'arrive', 'cleared', 'win'], triagem: ['doom', 'win'] }[minigame];
    for (const type of decisive) expect([type, count(bia, type)]).toEqual([type, count(t.host, type)]);
    expect(count(bia, decisive[0]!)).toBeGreaterThan(5);
    expect(count(bia, 'phase')).toBe(count(t.host, 'phase'));
    expect(early).toBe(0);
    if (minigame === 'triagem') {
      // O que o convidado viu cair no fogo ao apertar é o que o anfitrião queimou.
      const burnt = (room: object) => t.events.get(room)!.flatMap((e) => (e.type === 'burn' && e.player === you ? [e.item] : []));
      const [seen, real] = [burnt(bia), burnt(t.host)];
      const same = seen.filter((item) => real.includes(item)).length;
      if (process.env.REPORT) console.log(`triagem: ${same} de ${seen.length} queimas iguais nos dois lados, ${real.length} no anfitrião`);
      expect(real.length).toBeGreaterThan(3);
      expect(same / seen.length).toBeGreaterThan(options === GOOD ? 0.95 : 0.8);
    }
  }, 60_000);

  it('o plano do anfitrião vale para todos, e o sorteio passa por todos os minijogos', async () => {
    const t = new Table(GOOD, 2, [...MINIGAME_IDS]);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    await t.run(1);
    const plan = { pool: [...MINIGAME_IDS], rounds: { eletroima: 1, linha: 4, triagem: 2 } };
    t.host.setPlan(plan);
    await t.run(0.5);
    expect(bia.room!.plan).toEqual(plan);
    t.host.start();
    await t.run(1);
    const { games } = bia.session!.match;
    expect(games.map((g) => g.id).sort()).toEqual([...MINIGAME_IDS].sort());
    for (const g of games) expect(g.rounds).toBe(plan.rounds[g.id]);
    // O cartaz segura a partida nos dois lados pelo mesmo tempo.
    expect(t.host.session!.state.tick).toBe(0);
    expect(Math.abs(bia.session!.hold - t.host.session!.hold)).toBeLessThan(0.2);
    await t.run(8, () => t.host.session!.state.tick > 60);
    expect(bia.session!.minigame).toBe(t.host.session!.minigame);
    expect(Math.abs(bia.session!.state.tick - t.host.session!.state.tick)).toBeLessThan(30);
  });

  it('quem cai vira bot e retoma o mesmo lugar ao voltar', async () => {
    const t = new Table(GOOD, 4);
    await t.host.open();
    const bia = await t.addGuest('Bia');
    await t.run(1);
    t.host.start();
    await t.run(10);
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
    await t.run(11);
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
    const many = Array(500).fill([0, 0, null, 0, 0]);
    for (const junk of [encode(), encode([]), encode(1, 1, [[9999, 0, null, 0]]), encode(1, -5, []), encode(1, 1, many), encode(1, 1, many).slice(0, 90), Uint8Array.of(0x84, 255, 255, 255, 127)]) {
      link.sendFast(junk);
    }
    await t.run(4);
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
    expect(readInputs(encode(1, 1, [[0, 0, null, 1, 0]]))?.inputs).toEqual([{ ...IDLE_INPUT, action: true }]);
    expect(readSnapshot(encode(1, 2), 'p1')).toBeNull();
    expect(readSnapshot('[1,2]', 'p1')).toBeNull();
    const packet = writeSnapshot(3, [{ id: 'p1', ack: 40 }, { id: 'p12', ack: 7 }], [], [1.5], 9, [encode({ type: 'win', player: 2 })]);
    expect(readSnapshot(packet, 'p12')).toEqual({ round: 3, ack: 7, inputs: [], state: [1.5], first: 9, events: [{ type: 'win', player: 2 }] });
    expect(readSnapshot(packet, 'p2')).toBeNull();
  });

  it('aparência inválida é trocada pela do lugar', () => {
    const good = packLook(presetLook(2));
    expect(readLook(good)).toEqual(presetLook(2));
    for (let i = 0; i < 50; i++) expect(readLook(packLook(randomLook()))).not.toBeNull();
    for (const bad of [null, 'x', [], good.slice(1), [...good, 0], good.map(() => -1), good.map(() => 1.5), good.map(() => '1'), good.map(() => PARTS.main)]) {
      expect(readLook(bad)).toBeNull();
      expect(readToHost({ type: 'look', look: bad })).toBeNull();
      expect(readToHost({ type: 'hello', version: 1, token: 'comprido', name: 'x', look: bad })).toMatchObject({ look: null });
      const seats = [0, 1].map((seat) => ({ id: `p${seat}`, name: 'x', seat, bot: false, look: bad }));
      expect(readSeats(seats)?.map((s) => s.look)).toEqual([presetLook(0), presetLook(1)]);
    }
  });

  it('entradas repetidas viajam encolhidas e voltam iguais', () => {
    const go = packInput({ ...IDLE_INPUT, moveX: 1 });
    const hit = packInput({ ...IDLE_INPUT, moveX: 1, action: true });
    const sent = [go, go, go, hit, go, go];
    const bytes = writeInputs(2, 7, sent);
    expect(decode(bytes)).toEqual([2, 7, [go, 2, hit, go, 1]]);
    expect(readInputs(bytes)).toEqual({ round: 2, first: 7, inputs: sent.map(unpackInput) });
    expect(readInputs(encode(1, 1, [[0, 0, null, 0, 0], 30]))).toBeNull();
    expect(readInputs(encode(1, 1, [5]))?.inputs).toEqual([]);
  });
});

it('prever o sorteio com alguém encostado não deixa o peso sem dono', () => {
  const roster = ['a', 'b'].map((id, i) => ({ id, name: id, color: '#fff', seat: i, look: presetLook(i), bot: false, you: i === 0 }));
  const s = new GuestSession(1, 'eletroima', roster, createMatch(['a', 'b'], [{ id: 'eletroima', rounds: 1 }]), 'x', false, 0, { send: () => true, direct: () => true });
  Object.assign(s.state, { phase: 'pick', picked: 1, t: 1, duration: 1.05 });
  s.state.players.forEach((p, i) => Object.assign(p, { x: i * 0.85, z: 0 }));
  for (let i = 0; i < 20; i++) s.advance(DT, () => IDLE_INPUT);
  expect(s.state.phase).toBe('chase');
  expect((s.state as EletroimaState).holder).toBe(1);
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

  it('encolhe a folga sem perder o empurrão', () => {
    const q = new InputQueue();
    q.push(1, Array.from({ length: 60 }, (_, i) => ({ ...press(false), push: i === 5 })));
    let pushed = 0;
    for (let i = 0; i < 40; i++) if (q.take().push) pushed++;
    expect(pushed).toBeGreaterThan(0);
    expect(q.ack).toBe(60);
  });
});
