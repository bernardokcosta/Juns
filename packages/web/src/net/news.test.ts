import { SIM_DT, type AnyEvent, type MinigameId, type PlayerInput } from '@juns/engine';
import { afterEach, expect, it, vi } from 'vitest';
import { FakeNetwork } from './fakeNetwork';
import { GuestRoom } from './guest';
import { GuestSession } from './guestSession';
import { HostRoom } from './host';

/** Quanto tempo leva para a pessoa ver que alguém morreu ou recebeu o peso, com pacotes se perdendo. */
const NET = { delay: 0.05, jitter: 0.025, loss: 0.05 };
const DECISIVE = ['pass', 'caught', 'hit', 'boom', 'arrive', 'cleared', 'doom', 'win'];

afterEach(() => void vi.restoreAllMocks());

async function play(game: MinigameId, seconds: number) {
  vi.useFakeTimers();
  let seed = 11;
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((out) => {
    const list = out as Uint8Array;
    for (let i = 0; i < list.length; i++) list[i] = seed = (seed * 48271) % 2147483647;
    return out;
  });
  const network = new FakeNetwork(NET);
  const watcher = { changed() {}, round() {} };
  const host = new HostRoom(network, 'Ana', null, 6, { pool: [game], rounds: { eletroima: 5, linha: 5, triagem: 5 } }, watcher);
  await host.open();
  const guest = new GuestRoom(network, host.code, 'Bia', null, 'ficha-bia', watcher);
  await guest.open();
  const happened: { name: string; at: number }[] = [];
  const seen: { name: string; at: number }[] = [];
  const note = (list: typeof seen, events: readonly AnyEvent[], at: number) => {
    for (const e of events) if (DECISIVE.includes(e.type)) list.push({ name: `${e.type}${'player' in e ? e.player : ''}`, at });
  };
  let step = 0;
  const hand = (): PlayerInput => {
    const a = Math.floor(++step / 80) * 1.9;
    return { moveX: Math.sin(a), moveZ: Math.cos(a), aim: Math.sin(step / 50) * 0.3, tilt: -0.25, action: step % 97 === 0 };
  };
  for (let t = 0; t < seconds; t += SIM_DT) {
    if (t > 1 && host.phase === 'lobby') host.start();
    if (host.session && host.session.hold > 0) host.session.hold = 0;
    if (host.phase === 'round') host.nextRound();
    network.advance(SIM_DT);
    note(happened, host.session?.advance(SIM_DT, hand) ?? [], t);
    host.update(SIM_DT);
    note(seen, guest.session?.advance(SIM_DT, hand) ?? [], t);
    guest.update(SIM_DT);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  return { happened, waits: seen.map((s, i) => (s.at - happened[i]!.at) * 1000), seen };
}

const at = (list: number[], k: number) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * k)]!;

it.each(['eletroima', 'linha', 'triagem'] as const)('%s: um pacote perdido não atrasa a notícia, que chega uma vez só e em ordem', async (game) => {
  const now = await play(game, 150);
  const { receiveEvents } = GuestSession.prototype;
  // Só pelo canal garantido, como era antes.
  vi.spyOn(GuestSession.prototype, 'receiveEvents').mockImplementation(function (this: GuestSession, first, events, sure) {
    if (sure) receiveEvents.call(this, first, events, sure);
  });
  const before = await play(game, 150);
  const three = (list: number[]) => [0.5, 0.95, 1].map((k) => at(list, k).toFixed(0)).join(' ');
  if (process.env.REPORT) console.log(`${game}: notícia em ${three(now.waits)} ms; só pelo garantido, ${three(before.waits)} ms (${now.seen.length})`);
  expect(now.seen.length).toBeGreaterThan(5);
  // Só as últimas podem ainda estar a caminho.
  expect(now.happened.length - now.seen.length).toBeLessThan(3);
  expect(now.seen.map((s) => s.name)).toEqual(now.happened.slice(0, now.seen.length).map((s) => s.name));
  expect(at(now.waits, 1)).toBeLessThan(200);
}, 60_000);
