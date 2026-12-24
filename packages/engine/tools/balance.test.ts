import { it } from 'vitest';
import { eletroima, SIM_HZ, metalOf } from '../src';

/** Relatório de equilíbrio: pnpm --filter @juns/engine balance */
it.concurrent.each([2, 3, 4, 6].filter((n) => !process.env.N || Number(process.env.N) === n))('equilíbrio com %i', async (n) => {
  {
    const secs: number[] = [];
    const count: Record<string, number> = {};
    let metalAtDeath = 0, deaths = 0, cycles = 0, targetDeaths = 0;
    const runs = 150;
    for (let seed = 0; seed < runs; seed++) {
      const ids = Array.from({ length: n }, (_, i) => `b${i}`);
      const s = eletroima.create(ids, seed);
      const mem = ids.map((id) => eletroima.createBot(`${seed}:${id}`));
      while (!s.done) {
        const inputs = Object.fromEntries(ids.map((id, i) => [id, eletroima.botInput(s, id, mem[i]!)]));
        for (const e of eletroima.step(s, inputs)) {
          count[e.type] = (count[e.type] ?? 0) + 1;
          if (e.type === 'caught') {
            deaths++;
            metalAtDeath += metalOf(s.players[e.player]!);
            if (s.magnet.target === e.player) targetDeaths++;
          }
        }
      }
      secs.push(s.tick / SIM_HZ);
      cycles += s.magnet.cycle + 1;
    }
    secs.sort((a, b) => a - b);
    const per = (k: string) => ((count[k] ?? 0) / runs).toFixed(1);
    console.log(
      `${n} bots: ${secs[Math.floor(runs * 0.1)]!.toFixed(0)}/${secs[runs / 2]!.toFixed(0)}/${secs[Math.floor(runs * 0.9)]!.toFixed(0)}s p10/p50/p90, ciclos ${(cycles / runs).toFixed(1)}, ` +
        `metal ao morrer ${(metalAtDeath / deaths).toFixed(1)}, alvo ${((100 * targetDeaths) / deaths).toFixed(0)}% ` +
        `| arremessos ${per('throw')} acertos ${per('stick')} empurrões ${per('shove')} poste ${per('grab')} escorregou ${per('slip')} limpou ${per('strip')}`,
    );
  }
}, 120000);
