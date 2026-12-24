import { it } from 'vitest';
import { rateAt, SIM_HZ, triagem, TRIAGEM } from '../src';

/** Relatório de equilíbrio: pnpm --filter @juns/engine balance */
it.each([2, 3, 4, 6].filter((n) => !process.env.N || Number(process.env.N) === n))('triagem com %i', (n) => {
  const runs = 200;
  const total: number[] = [];
  const firstError: number[] = [];
  const firstDeath: number[] = [];
  let burned = 0;
  let missed = 0;
  let wrong = 0;
  let duds = 0;
  for (let seed = 0; seed < runs; seed++) {
    const ids = Array.from({ length: n }, (_, i) => `b${i}`);
    const s = triagem.create(ids, seed);
    const mem = ids.map((id) => triagem.createBot(`${seed}:${id}`));
    let erred = false;
    let died = false;
    while (!s.done) {
      const inputs = Object.fromEntries(ids.map((id, i) => [id, triagem.botInput(s, id, mem[i]!)]));
      const at = s.t;
      for (const e of triagem.step(s, inputs)) {
        if (e.type === 'burn') burned++;
        if (e.type === 'pull') duds++;
        if (e.type === 'miss') missed++;
        if (e.type === 'burn' && !e.ok) wrong++;
        if (!erred && (e.type === 'miss' || (e.type === 'burn' && !e.ok))) {
          erred = true;
          firstError.push(at);
        }
        if (!died && e.type === 'doom') {
          died = true;
          firstDeath.push(at);
        }
      }
    }
    total.push(s.tick / SIM_HZ);
  }
  const at = (list: number[], k: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * k)] ?? NaN;
  const end = at(total, 0.5) - TRIAGEM.READY_SECONDS - TRIAGEM.OUTRO_SECONDS;
  console.log(
    `${n} bots: ${[0.1, 0.5, 0.9].map((k) => at(total, k).toFixed(0)).join('/')}s p10/p50/p90 | 1º erro ${at(firstError, 0.5).toFixed(0)}s, ` +
      `1ª morte ${at(firstDeath, 0.5).toFixed(0)}s | ritmo no fim ${rateAt(end).toFixed(1)}/s | ` +
      `queimou errado ${wrong}, deixou passar ${missed}, à toa ${duds}, de ${burned}`,
  );
}, 120000);
