/**
 * Mede o jogo como ele roda na chamada: um iframe isolado por pessoa e uma rede com atraso, tremor e perda.
 *
 *   node build.mjs <packages/web de uma versão> <pasta>
 *   node measure.mjs --build antes=<pasta> --build depois=<pasta> [--game linha] [--people 4] [--seat 1] [--times 3]
 *
 * As versões se intercalam, porque os tempos mudam com o uso do computador.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { launch, openCall, serve, sleep } from './cdp.mjs';

const { values: o } = parseArgs({
  options: {
    build: { type: 'string', multiple: true },
    game: { type: 'string', multiple: true, default: ['eletroima', 'linha', 'triagem'] },
    people: { type: 'string', default: '4' },
    /** De quem é a tela: 0 é o anfitrião. */
    seat: { type: 'string', default: '1' },
    net: { type: 'string', default: '30,20,0.02' },
    /** Como quando o Veyvox não consegue ligar as pessoas direto. */
    relayed: { type: 'boolean', default: false },
    seconds: { type: 'string', default: '15' },
    times: { type: 'string', default: '3' },
    /** Imita uma placa de vídeo fraca: contas a mais por ponto da tela. */
    burden: { type: 'string', default: '0' },
    /** Imita um monitor com outra taxa. */
    hz: { type: 'string', default: '0' },
    graphics: { type: 'string', default: 'auto' },
    size: { type: 'string', default: '1280x720' },
    phone: { type: 'boolean', default: false },
    out: { type: 'string' },
  },
});
const builds = Object.fromEntries(o.build.map((b) => [b.slice(0, b.indexOf('=')), path.resolve(b.slice(b.indexOf('=') + 1))]));
const [width, height] = o.size.split('x').map(Number);
const people = Number(o.people);
const seat = Math.min(Number(o.seat), people - 1);
const probe = fs.readFileSync(path.join(import.meta.dirname, 'probe.js'), 'utf8');
const server = await serve(builds, 0);
const { port } = server.address();
const browser = await launch({ width: width + 20, height: height + 100 });

const at = (list, k) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * k)] ?? 0;
const three = (list, digits = 1) => [0.5, 0.95, 0.99].map((k) => +at(list, k).toFixed(digits));

async function once(build, game) {
  const t0 = performance.now();
  const query = new URLSearchParams({ build, people, seen: seat, net: o.net, graphics: o.graphics, ...(o.phone ? { immersive: '1' } : {}), ...(o.relayed ? { relayed: '1' } : {}) });
  const call = await openCall(browser, `http://localhost:${port}/?${query}`, `window.name = ''; ${probe}; measure.hz = ${Number(o.hz)}; measure.burden = ${Number(o.burden)};`, async (page) => {
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: o.phone ? 3 : 1, mobile: o.phone }, page);
    if (o.phone) await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, page);
  });
  try {
    await call.until(0, `window.game?.room?.info?.members.length === ${people}`);
    await call.inGame(0, `game.setRoomCount(6), game.setRoomPlan({ pool: ['${game}'], rounds: { eletroima: 5, linha: 5, triagem: 5 } }), game.startRoom(), game.session.hold = 0`);
    await call.inGame(0, `void setInterval(() => game.room.phase === 'round' && game.nextRound(), 200)`);
    // Um pouco de partida antes de contar: o cartaz e a montagem da cena são outra medida.
    await call.until(seat, `game.session.minigame === '${game}' && !game.view.menu && game.session.hold <= 0 && game.session.state.tick > 120 && game.view.prepared.get(game.view.scenePass.scene) === true && measure.shown`, 60);
    await call.inPage('Object.assign(stats, { fast: 0, fastBytes: 0, reliable: 0 }), 0');
    process.stderr.write(`${game} ${build}: pronto em ${((performance.now() - t0) / 1000).toFixed(0)} s\n`);
    await call.inGame(seat, 'measure.start()');
    await sleep(Number(o.seconds) * 1000);
    const m = await call.inGame(seat, `measure.on = false, { ...measure, rung: game.view.rung, ratio: (game.view.composer._pixelRatio) }`);
    const net = await call.inPage('({ ...stats })');
    // Sobe e desce em serra: só as descidas são lixo recolhido.
    let grown = 0;
    m.heap.forEach((v, i) => (grown += Math.max(0, v - (m.heap[i - 1] ?? v))));
    return { raw: m, net, grown, errors: call.errors };
  } finally {
    await call.close();
  }
}

const rows = [];
try {
  for (const game of o.game) {
    const sums = Object.fromEntries(Object.keys(builds).map((b) => [b, []]));
    for (let i = 0; i < Number(o.times); i++) {
      const order = Object.keys(builds);
      for (const build of i % 2 ? order.reverse() : order) sums[build].push(await once(build, game));
    }
    for (const [build, runs] of Object.entries(sums)) {
      const all = (key) => runs.flatMap((r) => r.raw[key]);
      const seconds = Number(o.seconds) * runs.length;
      rows.push({
        game, build, frame: three(all('frames')), fps: +((1000 * all('frames').length) / all('frames').reduce((a, b) => a + b, 0)).toFixed(0),
        cpu: three(all('cpu')), gpu: three(all('gpu')), gpuBusy: `${((at(all('gpu'), 0.5) * runs.reduce((n, r) => n + r.raw.drawn, 0)) / seconds / 10).toFixed(0)}%`,
        long: all('long').length, longest: Math.round(Math.max(0, ...all('long'))),
        others: three(all('fixes'), 3), own: three(all('ownFixes'), 3), jumps: runs.reduce((n, r) => n + r.raw.jumps, 0), delay: three(all('ahead'), 0),
        late: runs.reduce((n, r) => n + r.raw.programs.length, 0), garbage: +(runs.reduce((n, r) => n + r.grown, 0) / seconds / 1e6).toFixed(1),
        messages: Math.round(runs.reduce((n, r) => n + r.net.fast, 0) / seconds), kBs: +(runs.reduce((n, r) => n + r.net.fastBytes, 0) / seconds / 1000).toFixed(0),
        rung: runs.map((r) => r.raw.rung).join(), errors: runs.flatMap((r) => r.errors).slice(0, 2).join(' ') || undefined,
      });
      console.log(JSON.stringify(rows.at(-1)));
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (o.out) fs.writeFileSync(o.out, JSON.stringify({ options: o, rows }, null, 1));
