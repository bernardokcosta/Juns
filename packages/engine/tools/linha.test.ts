import { it } from 'vitest';
import { LINHA, linha, shooterOf, SIM_HZ } from '../src';

/** Relatório de equilíbrio: pnpm --filter @juns/engine balance */
it.each([2, 3, 4, 6].filter((n) => !process.env.N || Number(process.env.N) === n))('linha de tiro com %i', (n) => {
  const runs = Number(process.env.RUNS ?? 60);
  const total: number[] = [];
  const turns: number[] = [];
  const count: Record<string, number> = {};
  const deathAt: number[] = [];
  let winnerPoints = 0;
  for (let seed = 0; seed < runs; seed++) {
    const ids = Array.from({ length: n }, (_, i) => `b${i}`);
    const s = linha.create(ids, seed);
    const mem = ids.map((id) => linha.createBot(`${seed}:${id}`));
    let since = 0;
    while (!s.done) {
      const inputs = Object.fromEntries(ids.map((id, i) => [id, linha.botInput(s, id, mem[i]!)]));
      for (const e of linha.step(s, inputs)) {
        const key = e.type === 'phase' ? e.phase : e.type;
        count[key] = (count[key] ?? 0) + 1;
        if (key === 'run') since = s.tick;
        if (key === 'end') turns.push((s.tick - since) / SIM_HZ);
        if (e.type === 'hit') deathAt.push(s.players[e.player]!.z);
      }
      if (shooterOf(s) < 0) throw new Error('sem atirador');
    }
    winnerPoints += s.players[s.winner]!.points;
    total.push(s.tick / SIM_HZ);
  }
  const at = (list: number[], k: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * k)]!;
  const per = (v = 0, of = 1) => (v / of).toFixed(2);
  const runners = count.run! * (n - 1);
  console.log(
    `${n} bots: ${at(total, 0.1).toFixed(0)}/${at(total, 0.5).toFixed(0)}/${at(total, 0.9).toFixed(0)}s p10/p50/p90, ` +
      `vez ${at(turns, 0.5).toFixed(0)}s (p90 ${at(turns, 0.9).toFixed(0)}s) | corredor vence a vez ${per(count.arrive, count.run)} | ` +
      `baleados ${per(count.hit, runners)}, tempo ${per(count.boom, runners)} | tiros por vez ${per(count.shot, count.run)}, acerto ${per((count.hit ?? 0) + (count.wound ?? 0), count.shot)}, feridos ${per(count.wound, runners)}, empurrões ${per(count.shove, count.run)} | ` +
      `morte em z ${at(deathAt, 0.1).toFixed(0)}/${at(deathAt, 0.5).toFixed(0)}/${at(deathAt, 0.9).toFixed(0)} (torre ${LINHA.GOAL_Z}) | pontos do 1º ${per(winnerPoints, runs)}`,
  );
}, 120000);
