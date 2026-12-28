import { IDLE_INPUT, suggestedPlan, type MinigameId } from '@juns/engine';
import { buildRoster } from '../src/game/roster';
import { LocalSession } from '../src/game/session';
import { LADDER } from '../src/three/quality';
import { GameView } from '../src/three/view';

/**
 * Mede o custo de cada cenário, sem depender do relógio da tela.
 * Com o servidor de desenvolvimento aberto, no console: `(await import('/tools/bench.ts')).bench('linha')`.
 */
const idle = () => IDLE_INPUT;
const at = (list: number[], k: number) => +([...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * k)] ?? 0).toFixed(2);

export async function bench(minigame: MinigameId, graphics: 'low' | 'medium' | 'high' = 'high', width = 1280, height = 720, frames = 900) {
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '0', top: '0', width: `${width}px`, height: `${height}px`, zIndex: '99999' });
  document.body.appendChild(host);
  const view = new GameView(host, graphics, minigame);
  const inside = view as unknown as { renderer: import('three').WebGLRenderer; prepared: Map<unknown, boolean>; arena: { scene: import('three').Scene } };
  const { renderer } = inside;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const pixel = new Uint8Array(4);
  /** Espera a placa de vídeo terminar tudo. */
  const settle = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const session = new LocalSession(buildRoster('Eu', 6), { pool: [minigame], rounds: { ...suggestedPlan().rounds, [minigame]: 4 } }, { seed: '11' });
  const time = (run: () => void) => {
    const t = performance.now();
    run();
    return performance.now() - t;
  };
  const resets = [time(() => view.reset(session, false))];
  const waited = performance.now();
  while (!inside.prepared.get(inside.arena.scene)) {
    view.render(session, 0);
    await new Promise((r) => setTimeout(r, 5));
  }
  const compile = performance.now() - waited;
  const first = time(() => {
    view.render(session, 1 / 60);
    settle();
  });
  const step = () => view.handle(session.advance(1 / 60, idle), session);
  // Uma partida até perto do fim: o que surge só mais tarde também conta.
  for (let i = 0; i < 180; i++) step();
  renderer.info.autoReset = false;
  const cpu: number[] = [];
  const total: number[] = [];
  let calls = 0;
  let triangles = 0;
  // Programa novo no meio da rodada é travada certa em computador fraco.
  const known = new Set(renderer.info.programs);
  const late: string[] = [];
  for (let i = 0; i < frames; i++) {
    step();
    renderer.info.reset();
    const t = performance.now();
    view.render(session, 1 / 60);
    cpu.push(performance.now() - t);
    settle();
    total.push(performance.now() - t);
    calls = renderer.info.render.calls;
    triangles = renderer.info.render.triangles;
    for (const p of renderer.info.programs ?? []) {
      if (known.has(p)) continue;
      known.add(p);
      late.push(`${i}:${(p as unknown as { type: string }).type}`);
    }
    if (i % 60 === 59) await new Promise((r) => setTimeout(r));
  }
  for (let i = 0; i < 3; i++) {
    while (!session.settled) session.advance(0.1, idle);
    session.startRound();
    resets.push(time(() => view.reset(session, false)));
    resets.push(time(() => {
      view.render(session, 1 / 60);
      settle();
    }));
  }
  const out = {
    minigame, graphics, ratio: LADDER.find((r) => r.quality === graphics)!.ratio,
    cpu: [at(cpu, 0.5), at(cpu, 0.95)], total: [at(total, 0.5), at(total, 0.95), at(total, 1)],
    calls, triangles, programs: renderer.info.programs?.length, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
    late,
    compile: +compile.toFixed(0), first: +first.toFixed(0), resets: resets.map((v) => +v.toFixed(0)),
  };
  view.dispose();
  host.remove();
  return out;
}
