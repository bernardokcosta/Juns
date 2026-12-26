import { MINIGAME_IDS, SIM_DT, type MinigameId, type PlayerInput } from '@juns/engine';
import { afterEach, expect, it, vi } from 'vitest';
import { FakeNetwork } from './fakeNetwork';
import { GuestRoom } from './guest';
import { HostRoom } from './host';

/**
 * Quanto a tela dos convidados é corrigida e quanto o comando demora a valer, com redes de vários tipos.
 * `REPORT=1 pnpm test` mostra os números.
 */
const DT = 1 / 60;
/** Metros em um quadro que a pessoa vê como tranco. */
const JUMP = 0.12;
const NETS = {
  boa: { delay: 0.02, jitter: 0.01, loss: 0.005 },
  média: { delay: 0.045, jitter: 0.03, loss: 0.03 },
  ruim: { delay: 0.1, jitter: 0.08, loss: 0.12 },
};

afterEach(() => void vi.restoreAllMocks());

const at = (list: number[], k: number) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * k)] ?? 0;

async function play(game: MinigameId, people: number, options: (typeof NETS)['boa'], seconds: number) {
  vi.useFakeTimers();
  let seed = 7;
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((out) => {
    const list = out as Uint8Array;
    for (let i = 0; i < list.length; i++) list[i] = seed = (seed * 48271) % 2147483647;
    return out;
  });
  const network = new FakeNetwork(options);
  const watcher = { changed() {}, round() {} };
  const host = new HostRoom(network, 'Ana', null, 6, { pool: [game], rounds: { eletroima: 5, linha: 5, triagem: 5 } }, watcher);
  await host.open();
  const guests: GuestRoom[] = [];
  for (let i = 1; i < people; i++) {
    const guest = new GuestRoom(network, host.code, `P${i}`, null, `ficha-p${i}`, watcher);
    guests.push(guest);
    await guest.open();
  }
  const steps = new Map<object, number>();
  const hand = (who: object, phase: number) => (): PlayerInput => {
    const step = (steps.get(who) ?? 0) + 1;
    steps.set(who, step);
    const a = phase * 1.7 + Math.floor((step + phase * 11) / 40) * 1.9;
    return { moveX: Math.sin(a), moveZ: Math.max(-1, Math.cos(a) - 0.25), aim: Math.sin(step / 50 + phase) * 0.3, tilt: -0.25, action: step % 71 === phase };
  };

  const own: number[] = [];
  const others: number[] = [];
  const command: number[] = [];
  /** Quanto o desenho dos outros está fora do lugar previsto, a cada quadro. */
  const off: number[] = [];
  let jumps = 0;
  let frames = 0;
  let sentBefore = 0;
  let started = 0;
  /** Quando cada comando nasceu, por convidado. */
  const born = guests.map(() => new Map<number, number>());
  const acked = guests.map(() => 0);
  const before = guests.map((): { x: number; z: number }[] | null => null);
  const watched = new WeakSet<object>();
  for (let t = 0; t < seconds; t += DT) {
    if (t > 1 && host.phase === 'lobby') host.start();
    if (host.session && host.session.hold > 0) host.session.hold = 0;
    if (host.phase === 'round') host.nextRound();
    network.advance(DT);
    host.session?.advance(DT, hand(host, 0));
    host.update(DT);
    const going = host.session && host.session.state.tick > 60 && !host.session.settled;
    if (going && started === 0) [started, sentBefore] = [t, network.totalFast];
    const members = (host as unknown as { members: { id: string; queue: { ack: number } }[] }).members;
    guests.forEach((guest, g) => {
      const s = guest.session;
      const queue = members.find((m) => m.id === guest.youId)?.queue;
      if (s && queue && going) {
        for (let seq = Math.max(acked[g]! + 1, queue.ack - 8); seq <= queue.ack; seq++) {
          const when = born[g]!.get(seq);
          if (when !== undefined) command.push((t - when) * 1000);
        }
      }
      acked[g] = queue?.ack ?? 0;
      if (s && !watched.has(s)) {
        watched.add(s);
        born[g]!.clear();
        // O momento em que a previsão volta ao estado do anfitrião.
        const inside = s as unknown as { adopt(packet: unknown): void };
        const adopt = inside.adopt.bind(s);
        inside.adopt = (packet) => {
          const was = s.correction.map((p) => ({ ...p }));
          adopt(packet);
          if (s.state.tick < 60) return;
          const you = s.roster.findIndex((c) => c.you);
          s.correction.forEach((p, i) => {
            if (s.state.players[i]!.alive) (i === you ? own : others).push(Math.hypot(p.x - was[i]!.x, p.z - was[i]!.z));
          });
        };
      }
      const from = (s as unknown as { seq: number } | null)?.seq ?? 0;
      s?.advance(DT, hand(guest, g + 1));
      const to = (s as unknown as { seq: number } | null)?.seq ?? 0;
      for (let seq = from + 1; seq <= to; seq++) born[g]!.set(seq, t);
      guest.update(DT);
      if (!s || s.settled || s.state.tick < 60 || s.state.done) {
        before[g] = null;
        return;
      }
      const places = s.state.players.map((p, i) => {
        const a = s.previous[i]!;
        const c = s.correction[i]!;
        if (p.alive && !s.roster[i]!.you) off.push(Math.hypot(c.x, c.z));
        return { x: a.x + (p.x - a.x) * s.alpha + c.x, z: a.z + (p.z - a.z) * s.alpha + c.z };
      });
      frames++;
      const last = before[g];
      if (last) places.forEach((p, i) => {
        // O que andou além da própria velocidade veio de uma correção. Acima de 8 m é a troca de lugares entre as vezes.
        const q = s.state.players[i]! as { alive: boolean; walkX?: number; walkZ?: number; knockX?: number; knockZ?: number };
        const speed = Math.hypot((q.walkX ?? 0) + (q.knockX ?? 0), (q.walkZ ?? 0) + (q.knockZ ?? 0));
        const d = Math.hypot(p.x - last[i]!.x, p.z - last[i]!.z);
        if (q.alive && d - speed * DT > JUMP && d < 8) jumps++;
      });
      before[g] = places;
    });
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  return { own, others, command, off: off.reduce((a, b) => a + b, 0) / off.length, jumps: (jumps * 60) / (frames * DT), kB: (network.totalFast - sentBefore) / 1000 / (seconds - started) };
}

const CASES = MINIGAME_IDS.flatMap((game) => ([[2, 'boa'], [6, 'boa'], [4, 'média'], [6, 'ruim']] as const).map(([people, net]) => [game, people, net] as const));

it.each(CASES)('%s com %i pessoas em rede %s: correções pequenas e comando sem espera à toa', async (game, people, net) => {
  const { own, others, command, off, jumps, kB } = await play(game, people, NETS[net], 24);
  const three = (list: number[], digits: number) => [0.5, 0.95, 0.99].map((k) => at(list, k).toFixed(digits)).join(' ');
  if (process.env.REPORT) {
    console.log(`${game} ${people} ${net}: sua correção ${three(own, 3)} m, dos outros ${three(others, 3)} m, fora do lugar ${off.toFixed(3)} m, saltos por minuto ${jumps.toFixed(1)}, comando até o anfitrião ${three(command, 0)} ms, ${kB.toFixed(1)} kB/s`);
  }
  expect(command.length).toBeGreaterThan(300);
  const { delay, jitter } = NETS[net];
  // O caminho, o tremor da rede e poucos passos de folga.
  expect(at(command, 0.5)).toBeLessThan(1000 * (delay + jitter + 5 * SIM_DT));
  expect(at(own, 0.95)).toBeLessThan(net === 'ruim' ? 0.5 : 0.25);
}, 60_000);
