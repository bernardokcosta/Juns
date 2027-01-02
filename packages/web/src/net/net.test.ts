import { IDLE_INPUT, MINIGAME_IDS, PROTOCOL, suggestedPlan } from '@juns/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { presetLook } from '../game/look';
import type { NetSession } from '../game/session';
import { RoomClient } from './client';
import { pageClock, type Door, type Link } from './link';
import { cleanName, readMatch, readRoom, readRound } from './protocol';
import { pair, Table } from './table';

/** Uma sala nesta página e várias pessoas ligadas nela, com o relógio na mão do teste. */
class Party {
  readonly table = new Table('semente');
  readonly people: { room: RoomClient; rounds: NetSession[]; links: Link[] }[] = [];
  /** A sala não atende mais ninguém. */
  down = false;

  async join(name: string, token = `ficha-${name}`): Promise<RoomClient> {
    const links: Link[] = [];
    const door: Door = {
      ...pageClock,
      code: 'TESTE',
      patience: 25,
      open: async () => {
        if (this.down) throw new Error('fora do ar');
        const [here, there] = pair();
        links.push(here, there);
        this.table.accept(there);
        return here;
      },
      update: () => {},
      close: () => {},
    };
    const rounds: NetSession[] = [];
    const room = new RoomClient(door, { name, token, look: null, plan: suggestedPlan(), count: 5 }, { changed: () => {}, round: (s) => rounds.push(s) });
    const who = { room, rounds, links };
    this.people.push(who);
    const opening = room.open();
    await this.run(0.1);
    await opening;
    return room;
  }

  /** A rede de alguém cai: os dois lados percebem. */
  cut(index: number): void {
    const [here, there] = this.people[index]!.links.slice(-2) as [Link, Link];
    here.close();
    there.close();
    here.onClose();
  }

  async run(seconds: number, until: () => boolean = () => false): Promise<void> {
    for (let t = 0; t < seconds && !until(); t += 0.016) {
      await vi.advanceTimersByTimeAsync(16);
      const now = performance.now() / 1000;
      for (const { room } of this.people) {
        room.session?.advance(0.016, () => IDLE_INPUT, now);
        room.update(now);
        room.tellReady();
      }
      this.table.run(now);
    }
  }
}

let party: Party;
beforeEach(async () => {
  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(1000);
  party = new Party();
});
afterEach(() => void vi.useRealTimers());

describe('sala nesta página', () => {
  it('quem abre manda nela, com as próprias escolhas, e os outros veem quem está', async () => {
    const ana = await party.join('Ana');
    const bia = await party.join('Bia');
    expect([ana.leads, bia.leads]).toEqual([true, false]);
    expect(bia.info).toMatchObject({ phase: 'lobby', count: 5, hostId: ana.youId });
    expect(bia.info!.members.map((m) => m.name)).toEqual(['Ana', 'Bia']);
    bia.setCount(2);
    ana.setCount(3);
    await party.run(0.1);
    expect(bia.info!.count).toBe(3);
  });

  it('uma partida inteira chega ao fim, e todos veem o mesmo resultado', async () => {
    const ana = await party.join('Ana');
    const bia = await party.join('Bia');
    ana.setPlan({ pool: ['eletroima', 'triagem'], rounds: { eletroima: 1, linha: 1, triagem: 1 } });
    ana.start();
    await party.run(5, () => bia.session !== null);
    expect(bia.session!.roster.map((c) => c.you)).toEqual([false, true, false, false, false]);
    // Os bots têm o mesmo nome para todos, sem repetir.
    const names = [ana, bia].map((r) => r.session!.roster.map((c) => c.name));
    expect(names[0]).toEqual(names[1]);
    expect(new Set(names[0]).size).toBe(5);
    for (let round = 0; round < 2; round++) {
      const { session } = ana;
      await party.run(400, () => session!.settled);
      expect(session!.settled).toBe(true);
      if (round === 0) ana.nextRound();
      await party.run(0.2);
    }
    expect(ana.info!.phase).toBe('final');
    expect(ana.session!.match.over).toBe(true);
    expect(bia.session!.match).toEqual(ana.session!.match);
    ana.toLobby();
    await party.run(0.1);
    expect([bia.info!.phase, bia.session]).toEqual(['lobby', null]);
  }, 60_000);

  it('quem cai no meio volta para o próprio lugar, e a cena dele continua', async () => {
    const ana = await party.join('Ana');
    const bia = await party.join('Bia');
    ana.start();
    await party.run(9);
    const { rounds } = party.people[1]!;
    const { session } = bia;
    party.down = true;
    party.cut(1);
    await party.run(3);
    expect(bia.status).toBe('reconnecting');
    expect(ana.info!.members[1]!.online).toBe(false);
    party.down = false;
    await party.run(4, () => bia.status === 'open');
    await party.run(0.5);
    expect(bia.session).toBe(session);
    expect(rounds).toHaveLength(1);
    expect(session!.quiet).toBeLessThan(0.2);
    expect(ana.info!.members.map((m) => [m.name, m.online])).toEqual([['Ana', true], ['Bia', true]]);
  });

  it('uma conexão que morre calada no meio da rodada é refeita', async () => {
    const ana = await party.join('Ana');
    const bia = await party.join('Bia');
    ana.start();
    await party.run(1);
    const { links } = party.people[1]!;
    const mute = links.at(-1)!;
    mute.send = mute.sendFast = () => {};
    await party.run(9);
    expect(links.length).toBeGreaterThan(2);
    expect([bia.status, bia.session!.quiet < 0.2]).toEqual(['open', true]);
  });

  it('sem resposta por muito tempo, desiste e diz por quê', async () => {
    const ana = await party.join('Ana');
    party.down = true;
    party.cut(0);
    await party.run(20);
    expect(ana.status).toBe('reconnecting');
    await party.run(10);
    expect([ana.status, ana.end]).toEqual(['closed', 'lost']);
  });

  it('a sala que fecha avisa, e a cheia recusa', async () => {
    const rooms = [];
    for (const name of ['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gil']) rooms.push(await party.join(name));
    expect(rooms.map((r) => r.end)).toEqual([null, null, null, null, null, null, 'full']);
    party.table.close();
    await party.run(0.5);
    expect(rooms[3]!.end).toBe('host-left');
  });

  it('recusa quem tem outra versão e não ouve quem não se apresentou', async () => {
    await party.join('Ana');
    const [here, there] = pair();
    const heard: unknown[] = [];
    here.onMessage = (m) => heard.push(m);
    party.table.accept(there);
    for (const junk of [null, 7, 'x', {}, { type: 'start' }, { type: 'hello', token: 3 }]) here.send(junk as object);
    here.sendFast(Uint8Array.of(1, 2, 3));
    here.send({ type: 'hello', version: PROTOCOL - 1, token: 'ficha-velha', name: 'Velho' });
    await party.run(0.1);
    expect(heard).toEqual([{ type: 'reject', reason: 'version' }]);
    expect(party.people[0]!.room.info!.members).toHaveLength(1);
  });

  it('quem se conecta e fica calado sai', async () => {
    await party.join('Ana');
    const [here, there] = pair();
    const closed = vi.fn();
    here.onClose = closed;
    party.table.accept(there);
    await party.run(9);
    expect(closed).toHaveBeenCalled();
  });
});

describe('mensagens de outra pessoa', () => {
  const room = { phase: 'play', count: 3, plan: suggestedPlan(), hostId: 'p0', members: [{ id: 'p0', name: 'Ana', seat: 0, online: true }] };
  const match = {
    games: [{ id: 'linha', rounds: 2 }],
    finished: 0,
    players: [0, 1].map(() => ({ xp: 0, wins: 0, points: 0, lastPlace: 0, lastPoints: 0, gained: 0 })),
    next: { game: 0, round: 0 },
    last: { game: 0, round: 0 },
    over: false,
    closed: false,
    inGame: [0, 1],
    table: [1, 0],
  };
  const seats = [{ id: 'p0', name: 'Ana', seat: 0, bot: false, look: null }, { id: 'bot-1', name: '', seat: 1, bot: true, look: [1, 2] }];
  const round = { round: 1, minigame: 'linha', hold: 4, seats, match };

  it('aceita as certas', () => {
    expect(readRoom(room)).toEqual(room);
    expect(readMatch(match, 2)).toEqual(match);
    // Uma aparência que não serve vira a do lugar.
    expect(readRound(round)!.seats.map((s) => s.look)).toEqual([presetLook(0), presetLook(1)]);
  });

  it.each([
    ['fase', { ...room, phase: 'x' }],
    ['lugares demais', { ...room, count: 7 }],
    ['ninguém', { ...room, members: [] }],
    ['nada', null],
  ])('recusa uma sala com erro: %s', (_, raw) => void expect(readRoom(raw)).toBeNull());

  it.each([
    ['um minijogo que não existe', { ...round, minigame: 'xadrez' }],
    ['uma pessoa só', { ...round, seats: seats.slice(1) }],
    ['ordem repetida', { ...round, match: { ...match, table: [1, 1] } }],
    ['rodada fora da partida', { ...round, match: { ...match, next: { game: 1, round: 0 } } }],
    ['pontos absurdos', { ...round, match: { ...match, players: [{}, {}] } }],
  ])('recusa uma rodada com erro: %s', (_, raw) => void expect(readRound(raw)).toBeNull());

  it('limpa nomes', () => {
    expect(cleanName('  Ana\u0000\u202e  Maria ', '?')).toBe('Ana Maria');
    expect(cleanName('👩‍🚀'.repeat(20), '?').length).toBeLessThan(60);
    expect(cleanName(3, '?')).toBe('?');
    expect(MINIGAME_IDS).toHaveLength(3);
  });
});
