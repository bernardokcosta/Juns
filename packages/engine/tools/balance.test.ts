import { it } from 'vitest';
import { eletroima, SIM_HZ } from '../src';

/** Relatório de equilíbrio: pnpm --filter @juns/engine balance */
it.each([2, 3, 4, 6].filter((n) => !process.env.N || Number(process.env.N) === n))('equilíbrio com %i', (n) => {
  const runs = 150;
  const secs: number[] = [];
  const count: Record<string, number> = {};
  let cycles = 0;
  let firstDies = 0;
  let untouched = 0;
  const holds: number[] = [];
  for (let seed = 0; seed < runs; seed++) {
    const ids = Array.from({ length: n }, (_, i) => `b${i}`);
    const s = eletroima.create(ids, seed);
    const mem = ids.map((id) => eletroima.createBot(`${seed}:${id}`));
    let chosen = -1;
    let passes = 0;
    let since = 0;
    while (!s.done) {
      const inputs = Object.fromEntries(ids.map((id, i) => [id, eletroima.botInput(s, id, mem[i]!)]));
      for (const e of eletroima.step(s, inputs)) {
        count[e.type] = (count[e.type] ?? 0) + 1;
        if (e.type === 'chosen') {
          chosen = e.player;
          passes = 0;
          since = s.tick;
        } else if (e.type === 'pass') {
          passes++;
          holds.push((s.tick - since) / SIM_HZ);
          since = s.tick;
        } else if (e.type === 'caught') {
          cycles++;
          if (e.player === chosen) firstDies++;
          if (passes === 0) untouched++;
        }
      }
    }
    secs.push(s.tick / SIM_HZ);
  }
  secs.sort((a, b) => a - b);
  holds.sort((a, b) => a - b);
  const at = (list: number[], k: number) => list[Math.floor(list.length * k)]!;
  const pct = (v: number) => `${((100 * v) / cycles).toFixed(0)}%`;
  console.log(
    `${n} bots: ${at(secs, 0.1).toFixed(0)}/${at(secs, 0.5).toFixed(0)}/${at(secs, 0.9).toFixed(0)}s p10/p50/p90 | ` +
      `trocas por morte ${((count.pass ?? 0) / cycles).toFixed(1)}, tempo com o peso ${at(holds, 0.5).toFixed(1)}s (p90 ${at(holds, 0.9).toFixed(1)}s) | ` +
      `sorteado morre ${pct(firstDies)}, sem nenhuma troca ${pct(untouched)} | empurrões por morte ${((count.shove ?? 0) / cycles).toFixed(1)}`,
  );
}, 120000);
