import { IDLE_INPUT, itemAt, itemZ, TRIAGEM, type AnyEvent, type MinigameId, type PlayerInput, type TriagemState } from '@juns/engine';
import { afterEach, expect, it, vi } from 'vitest';
import { FakeNetwork } from './fakeNetwork';
import { GuestRoom } from './guest';
import { HostRoom } from './host';

/**
 * O computador do anfitrião engasga de vez em quando, como em toda chamada de verdade. Ninguém pode ficar
 * atrasado por isso, saltar pela tela nem ver um quadro queimado voltar.
 */
const DT = 1 / 60;
const EVERY = 9;
const STALL = 0.4;

afterEach(() => vi.restoreAllMocks());

async function play(game: MinigameId, seconds: number) {
  vi.useFakeTimers();
  let seed = 7;
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((out) => {
    const list = out as Uint8Array;
    for (let i = 0; i < list.length; i++) list[i] = seed = (seed * 48271) % 2147483647;
    return out;
  });
  const network = new FakeNetwork({ delay: 0.05, jitter: 0.03, loss: 0.05 });
  const watcher = { changed() {}, round() {} };
  const host = new HostRoom(network, 'Ana', null, 4, { pool: [game], rounds: { eletroima: 1, linha: 1, triagem: 1 } }, watcher);
  await host.open();
  const guest = new GuestRoom(network, host.code, 'Bia', null, 'token-bia', watcher);
  await guest.open();

  let step = 0;
  const read = (): PlayerInput => {
    step++;
    const { state, roster } = guest.session!;
    if (game === 'triagem') {
      const s = state as TriagemState;
      const me = s.players[roster.findIndex((c) => c.you)]!;
      return { ...IDLE_INPUT, action: itemAt(s.rng, me.next).burn && itemZ(s, me.next) > TRIAGEM.GATE.from + 0.02 && !me.prevAction };
    }
    const a = Math.floor(step / 40) * 1.9;
    return { moveX: Math.sin(a), moveZ: Math.cos(a), aim: Math.sin(step / 50) * 0.3, tilt: -0.25, action: step % 97 === 0 };
  };

  const out = { frames: 0, ahead: 0, jumps: 0, unburnt: 0, seen: [] as number[] };
  let last: { x: number; z: number }[] | null = null;
  let burnt = new Set<number>();
  const collect = (events: readonly AnyEvent[], you: number) => {
    for (const e of events) if (e.type === 'burn' && e.player === you) out.seen.push(e.item);
  };
  for (let t = 0; t < seconds; t += DT) {
    if (t > 1 && host.phase === 'lobby') host.start();
    network.advance(DT);
    const at = t % EVERY;
    const playing = host.session && host.session.hold <= 0 && host.session.state.tick > 60;
    if (!playing || at >= STALL) {
      host.session?.advance(playing && at < STALL + DT ? STALL : DT, () => IDLE_INPUT);
      host.update(DT);
    }
    const events = guest.session?.advance(DT, read) ?? [];
    guest.update(DT);
    for (let i = 0; i < 8; i++) await Promise.resolve();
    const s = guest.session;
    if (!s || s.settled || s.hold > 0 || s.state.tick < 60 || s.state.done) {
      last = null;
      continue;
    }
    const you = s.roster.findIndex((c) => c.you);
    collect(events, you);
    out.frames++;
    out.ahead += (s as unknown as { pending: unknown[] }).pending.length * DT;
    const poses = s.state.players.map((p, i) => {
      const a = s.previous[i]!;
      const c = s.correction[i]!;
      return { x: a.x + (p.x - a.x) * s.alpha + c.x, z: a.z + (p.z - a.z) * s.alpha + c.z };
    });
    if (game === 'triagem') {
      const state = s.state as TriagemState;
      const me = state.players[you]!;
      const now = new Set<number>();
      for (let b = 0; b < 8; b++) if ((me.burnt >> b) & 1) now.add(me.next - 1 - b);
      for (const k of burnt) if (!now.has(k) && k > me.next - 8) out.unburnt++;
      burnt = now;
    } else if (last) {
      poses.forEach((p, i) => {
        const d = Math.hypot(p.x - last![i]!.x, p.z - last![i]!.z);
        // Acima de 8 m é a troca de lugares de uma vez para outra.
        if (s.state.players[i]!.alive && d > 0.25 && d < 8) out.jumps++;
      });
    }
    last = poses;
  }
  return { ...out, ahead: out.ahead / out.frames };
}

it.each(['eletroima', 'linha'] as const)('%s: o engasgo do anfitrião não deixa atraso nem saltos', async (game) => {
  const { frames, ahead, jumps } = await play(game, 32);
  expect(frames).toBeGreaterThan(300);
  expect(ahead).toBeLessThan(0.28);
  expect(jumps).toBeLessThan(12);
}, 30_000);

it('triagem: quadro queimado não volta, mesmo com o anfitrião engasgando', async () => {
  const { frames, seen, unburnt } = await play('triagem', 32);
  expect(frames).toBeGreaterThan(300);
  expect(seen.length).toBeGreaterThan(3);
  expect(new Set(seen).size).toBe(seen.length);
  expect(unburnt).toBe(0);
}, 30_000);
