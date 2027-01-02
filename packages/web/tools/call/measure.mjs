/**
 * Mede o jogo como ele roda na chamada: um iframe isolado por pessoa, o `veyvox-play` de verdade e uma rede ruim.
 *
 *   pnpm build && node build.mjs <packages/web> <pasta>
 *   VEYVOX_PLAY=<veyvox-play> node measure.mjs --build agora=<pasta> [--game linha] [--net 30,2,1] [--people 6]
 *
 * Várias versões se intercalam, porque os tempos mudam com o uso do computador. Todas jogam contra as regras e o
 * servidor desta pasta: servem para comparar telas, e não versões do módulo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { launch, openCall, serve, sleep } from './cdp.mjs';
import { NAMES, openPlay } from './play.mjs';

const { values: o } = parseArgs({
  options: {
    build: { type: 'string', multiple: true },
    game: { type: 'string', multiple: true, default: ['eletroima', 'linha', 'triagem'] },
    people: { type: 'string', default: '6' },
    /** De quem é a tela. */
    seat: { type: 'string', default: '1' },
    /** Atraso em cada sentido em ms, perda em % e pacotes perdidos por rajada. */
    net: { type: 'string', multiple: true, default: ['0,0,1', '30,2,1', '60,5,4'] },
    /** Como o navegador decide o quanto manda: `default`, `low-latency` ou `throughput`. */
    sending: { type: 'string', default: 'default' },
    seconds: { type: 'string', default: '15' },
    times: { type: 'string', default: '1' },
    /** Imita uma placa de vídeo fraca: contas a mais por ponto da tela. */
    burden: { type: 'string', default: '0' },
    /** Imita um monitor com outra taxa. */
    hz: { type: 'string', default: '0' },
    graphics: { type: 'string', default: 'auto' },
    size: { type: 'string', default: '1280x720' },
    phone: { type: 'boolean', default: false },
    /** Todos só vão e voltam de lado: mede quanto uma virada demora para aparecer. */
    pacing: { type: 'boolean', default: false },
    headless: { type: 'boolean', default: false },
    out: { type: 'string' },
  },
});
const builds = Object.fromEntries(o.build.map((b) => [b.slice(0, b.indexOf('=')), path.resolve(b.slice(b.indexOf('=') + 1))]));
const [width, height] = o.size.split('x').map(Number);
const people = Number(o.people);
const seat = Math.min(Number(o.seat), people - 1);
const probe = fs.readFileSync(path.join(import.meta.dirname, 'probe.js'), 'utf8');
let play = null;
const server = await serve(builds, 0, { '/door': ({ person }) => play.admit(person), '/api': ({ person, ...asked }) => play.api(person, asked) });
const { port } = server.address();
const browser = await launch({ width: width + 20, height: height + 100, args: o.headless ? ['--headless=new'] : [] });

const at = (list, k) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * k)] ?? 0;
const three = (list, digits = 1) => [0.5, 0.95, 0.99].map((k) => +at(list, k).toFixed(digits));

/** Quanto tempo depois de cada virada o corpo aparece andando para o outro lado. */
function reactions(flips, points) {
  const found = [];
  for (const [when, way] of flips) {
    const from = points.findIndex(([t]) => t >= when);
    // Só conta quem já vinha correndo para o lado contrário.
    if (from < 1 || !points[from][2] || (points[from][1] - points[from - 1][1]) * way >= -0.005) continue;
    for (let i = from + 1; i < points.length && points[i][0] < when + 500; i++) {
      if ((points[i][1] - points[i - 1][1]) * way <= 0) continue;
      found.push(points[i][0] - when);
      break;
    }
  }
  return found;
}

async function once(build, game, net) {
  const t0 = performance.now();
  play = await openPlay({ net: net.split(',').map(Number), seed: 'bancada' });
  const query = new URLSearchParams({ build, people, seen: seat, graphics: o.graphics, sending: o.sending, ...(o.phone ? { immersive: '1' } : {}) });
  const call = await openCall(browser, `http://localhost:${port}/?${query}`, `window.name = ''; ${probe}; Object.assign(measure, { hz: ${Number(o.hz)}, burden: ${Number(o.burden)}, pacing: ${o.pacing} });`, async (page) => {
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: o.phone ? 3 : 1, mobile: o.phone }, page);
    if (o.phone) await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, page);
  });
  try {
    await call.until(0, `window.game?.room?.leads && game.room.info.members.length === ${people}`);
    await call.inGame(0, `game.setRoomCount(6), game.setRoomPlan({ pool: ['${game}'], rounds: { eletroima: 5, linha: 5, triagem: 5 } }), game.startRoom()`);
    await call.inGame(0, `void setInterval(() => game.room.info.phase === 'round' && game.nextRound(), 200)`);
    // Um pouco de partida antes de contar: o cartaz e a montagem da cena são outra medida.
    await call.until(seat, `game.session.minigame === '${game}' && !game.view.menu && game.session.hold <= 0 && game.session.state.t > 1 && game.view.prepared.get(game.view.scenePass.scene) === true && measure.shown`, 60);
    // Num computador ocupado, a página de alguém pode abrir só agora.
    for (let i = 0; i < people; i++) await call.until(i, 'window.measure && window.game?.session.state.t > 0', 60);
    await call.inPage('stats.forEach((s) => Object.keys(s).forEach((k) => (s[k] = 0))), 0');
    process.stderr.write(`${game} ${build} ${net}: pronto em ${((performance.now() - t0) / 1000).toFixed(0)} s\n`);
    for (let i = 0; i < people; i++) await call.inGame(i, 'measure.start()');
    await sleep(Number(o.seconds) * 1000);
    const flips = [];
    for (let i = 0; i < people; i++) flips.push(await call.inGame(i, '(measure.flips)'));
    const m = await call.inGame(seat, `measure.on = false, { ...measure, rung: game.view.rung }`);
    const wire = await call.inPage('structuredClone(stats)');
    // Sobe e desce em serra: só as descidas são lixo recolhido.
    let grown = 0;
    m.heap.forEach((v, i) => (grown += Math.max(0, v - (m.heap[i - 1] ?? v))));
    const others = flips.flatMap((list, i) => (i === seat ? [] : reactions(list, m.paths[NAMES[i]] ?? [])));
    return { raw: m, wire: wire[seat], grown, own: reactions(flips[seat], m.paths[NAMES[seat]] ?? []), others, errors: [...call.errors, ...play.failures] };
  } finally {
    await call.close();
    await play.close();
  }
}

const rows = [];
try {
  for (const game of o.game) {
    for (const net of o.net) {
      const runs = Object.fromEntries(Object.keys(builds).map((b) => [b, []]));
      for (let i = 0; i < Number(o.times); i++) {
        const order = Object.keys(builds);
        for (const build of i % 2 ? order.reverse() : order) runs[build].push(await once(build, game, net));
      }
      for (const [build, list] of Object.entries(runs)) {
        const all = (key) => list.flatMap((r) => r.raw[key]);
        const sum = (get) => list.reduce((n, r) => n + get(r), 0);
        const seconds = Number(o.seconds) * list.length;
        const corrections = all('corrections');
        rows.push({
          game, net, build, frame: three(all('frames')), fps: +((1000 * all('frames').length) / all('frames').reduce((a, b) => a + b, 0)).toFixed(0),
          cpu: three(all('cpu')), gpu: three(all('gpu')), long: all('long').length, longest: Math.round(Math.max(0, ...all('long'))),
          /** Correções da própria pessoa que dá para ver, por segundo, e o tamanho das correções em metros. */
          visible: +(corrections.filter((d) => d > 0.03).length / seconds).toFixed(2), correction: three(corrections, 3), jumps: sum((r) => r.raw.jumps),
          /** Em passos de 1/128 s. */
          behind: three(all('behind')), ahead: three(all('ahead')), blind: `${((100 * sum((r) => r.raw.blind)) / Math.max(1, all('behind').length)).toFixed(1)}%`, starved: `${((100 * sum((r) => r.raw.starved)) / Math.max(1, sum((r) => r.raw.snapshots))).toFixed(1)}%`,
          ownTurn: three(list.flatMap((r) => r.own), 0), othersTurn: three(list.flatMap((r) => r.others), 0),
          down: { perSecond: Math.round(sum((r) => r.wire.down) / seconds), kBs: +(sum((r) => r.wire.downBytes) / seconds / 1000).toFixed(1), mean: Math.round(sum((r) => r.wire.downBytes) / Math.max(1, sum((r) => r.wire.down))), largest: Math.max(...list.map((r) => r.wire.largest)) },
          up: { perSecond: Math.round(sum((r) => r.wire.up) / seconds), kBs: +(sum((r) => r.wire.upBytes) / seconds / 1000).toFixed(1) },
          late: sum((r) => r.raw.programs.length), garbage: +(sum((r) => r.grown) / seconds / 1e6).toFixed(1), rung: list.map((r) => r.raw.rung).join(),
          errors: list.flatMap((r) => r.errors).slice(0, 2).join(' ') || undefined,
        });
        console.log(JSON.stringify(rows.at(-1)));
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (o.out) fs.writeFileSync(o.out, JSON.stringify({ options: o, rows }, null, 1));
