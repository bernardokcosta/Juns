/**
 * Joga na chamada de mentira, com o `veyvox-play` e a parte do jogo no servidor de verdade, e confere o que a pessoa
 * vive: entrar, jogar, cair, voltar, ganhar XP e sair; mirar com o mouse preso; e o aviso em um Veyvox antigo.
 *
 *   pnpm build && node build.mjs <packages/web> <pasta>
 *   VEYVOX_PLAY=<veyvox-play> node check.mjs <pasta> [pasta para as fotos] [parte do nome de uma conferência]
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, openCall, serve, sleep } from './cdp.mjs';
import { NAMES, accountOf, openPlay } from './play.mjs';

const [build, photos, only = ''] = process.argv.slice(2);
const probe = fs.readFileSync(path.join(import.meta.dirname, 'probe.js'), 'utf8');
let play = null;
const server = await serve({ jogo: path.resolve(build) }, 0, { '/door': ({ person }) => play.admit(person), '/api': ({ person, ...asked }) => play.api(person, asked) });
const browser = await launch({ args: ['--headless=new'] });

/** Espera uma coisa acontecer fora das páginas. */
async function soon(what, seconds, test) {
  for (let t = 0; t < seconds * 10; t++) {
    if (test()) return;
    await sleep(100);
  }
  assert.fail(`não aconteceu: ${what}`);
}

/** Uma chamada nova, com tantas pessoas. `idle`: ninguém mexe nos controles por elas. */
async function call(people, run, { idle = false, query = {}, net, seed } = {}) {
  play = await openPlay({ net, seed });
  const asked = new URLSearchParams({ build: 'jogo', people, ...query });
  const c = await openCall(browser, `http://localhost:${server.address().port}/?${asked}`, `${probe}; measure.idle = ${idle};`, (page) =>
    browser.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }, page),
  );
  const photo = async (name) => {
    if (!photos) return;
    const { data } = await browser.send('Page.captureScreenshot', { format: 'png' }, c.page);
    fs.writeFileSync(path.join(photos, `${name}.png`), Buffer.from(data, 'base64'));
  };
  try {
    await run(c, photo);
    assert.deepEqual([...c.errors, ...play.failures], []);
  } finally {
    await c.close();
    await play.close();
  }
}

const plan = (game, rounds) => `game.setRoomPlan({ pool: ['${game}'], rounds: { eletroima: ${rounds}, linha: ${rounds}, triagem: ${rounds} } })`;

const checks = {
  async 'uma partida inteira, com uma queda no meio'() {
    await call(3, async (c, photo) => {
      await c.until(0, 'window.game?.room?.leads && game.room.info.members.length === 3');
      await photo('sala');
      const { playerCount, hostName, phase } = play.card();
      assert.deepEqual([playerCount, hostName, phase], [3, NAMES[0], 'lobby']);
      const names = await c.inGame(1, 'game.room.info.members.map((m) => m.name)');
      assert.deepEqual(names.sort(), NAMES.slice(0, 3));

      await c.inGame(0, `game.setRoomCount(4), ${plan('eletroima', 1)}, game.startRoom()`);
      for (const i of [0, 1, 2]) await c.until(i, `game.session.minigame === 'eletroima' && game.session.hold <= 0 && game.session.state.t > 1`, 40);
      await photo('partida');

      // Bia cai: um bot joga por ela, e ela volta para o mesmo lugar na mesma rodada.
      const round = await c.inGame(1, 'game.session.round');
      const bia = `game.room.info.members.find((m) => m.id === "${await c.inGame(1, 'game.room.youId')}").online`;
      await c.inPage('drop(1, true)');
      await c.until(0, `${bia} === false`, 10);
      await c.until(1, 'game.room.status === "reconnecting"', 10);
      await sleep(1500);
      await c.inPage('mend(1), 0');
      await c.until(1, `game.room.status !== 'reconnecting' && game.session.round === ${round}`, 10);
      await c.until(0, `${bia} === true`, 10);
      const lead = await c.inGame(1, '(game.session.stats(), new Promise((r) => setTimeout(() => { const s = game.session.stats(); r(s.starved / s.snapshots); }, 1000)))');
      assert.ok(lead < 0.5, `depois de voltar, ${lead} dos passos sem entrada dela`);

      await soon('o XP', 120, () => play.settled.length > 0);
      const [{ awards, participants, results }] = play.settled;
      assert.equal((awards ?? participants ?? results).length, 3);
      await c.until(0, 'game.room.info.phase === "final"', 10);
      await c.inGame(0, 'game.rematch(), 0');
      await c.until(2, 'game.session.hold > 0 || game.session.state.t > 0', 20);

      for (const i of [0, 1, 2]) await c.inGame(i, 'game.toMenu(), 0');
      await soon('o cartão sair da chamada', 5, () => !play.card());
    });
  },

  async 'a mira com o mouse preso'() {
    await call(
      1,
      async (c, photo) => {
        const mouse = (type, x, y, more = {}) => browser.send('Input.dispatchMouseEvent', { type, x, y, ...more }, c.page);
        const click = async () => {
          await mouse('mousePressed', 640, 360, { button: 'left', clickCount: 1 });
          await mouse('mouseReleased', 640, 360, { button: 'left', clickCount: 1 });
        };
        // Sem valer como gesto da pessoa: o navegador só deixa prender o mouse depois de um.
        const look = async (expression) => {
          const { result, exceptionDetails } = await browser.send('Runtime.evaluate', { expression, returnByValue: true }, c.games.get(0));
          assert.equal(exceptionDetails, undefined);
          return result.value;
        };
        await c.until(0, 'window.game?.room?.leads');
        await look(`game.setRoomCount(4), ${plan('linha', 4)}, game.startRoom()`);
        await look(`void setInterval(() => game.room.info.phase === 'round' && game.nextRound(), 200)`);
        await mouse('mouseMoved', 600, 300);
        await c.until(0, 'game.input.sight', 60);
        await look(`(window.shots = 0, window.press = game.input.press.bind(game.input), game.input.press = (a) => { shots++; press(a); }, 0)`);

        // Quem espera e o que se olha por dentro contaram como gesto: solta e começa como quem acabou de chegar.
        await sleep(5100);
        if (await look('Boolean(document.pointerLockElement)')) await look('document.exitPointerLock()');
        await sleep(300);
        assert.equal(await look('Boolean(document.pointerLockElement)'), false);
        await click();
        await c.until(0, 'Boolean(document.pointerLockElement)', 5);
        assert.equal(await look('shots'), 0, 'o clique que prende o mouse não é um tiro');
        assert.equal(await look('game.input.loose'), false);

        // Tudo que o mouse anda vira giro, uma vez só, com a página ocupada ou não. Quem confere é outro ouvinte, porque
        // o Chrome, com o mouse preso, sente também o mouse de verdade desta máquina.
        await look(`(window.moved = window.counted = 0,
          addEventListener('pointermove', (e) => { for (const step of e.getCoalescedEvents()) moved += Math.abs(step.movementX); }),
          window.sweep = game.input.sweep.bind(game.input), game.input.sweep = (x, y) => { counted += Math.abs(x); sweep(x, y); }, 0)`);
        const turned = async (dx) => {
          await look('(moved = counted = 0)');
          for (let i = 0; i < 60; i++) await mouse('mouseMoved', (x += dx), 360);
          await sleep(300);
          const [moved, counted] = await look('[moved, counted]');
          assert.ok(moved >= 180, `só chegaram ${moved} pixels`);
          return counted / moved;
        };
        let x = 640;
        const calm = await turned(3);
        await look('(window.block = setInterval(() => { const t = performance.now(); while (performance.now() - t < 60); }, 70), 0)');
        const busy = await turned(-3);
        await look('(clearInterval(block), 0)');
        assert.deepEqual([calm, busy], [1, 1]);

        await click();
        await c.until(0, 'shots === 1', 2);

        // O mouse escapa: aviso no meio da tela, e o clique seguinte só o prende de novo.
        await look('document.exitPointerLock()');
        await c.until(0, 'game.input.loose && Boolean(document.querySelector(".click-to-aim"))', 3);
        await sleep(200);
        await photo('mouse-solto');
        await click();
        await c.until(0, 'Boolean(document.pointerLockElement) && !game.input.loose && !document.querySelector(".click-to-aim")', 5);
        assert.equal(await look('shots'), 1);
      },
      // Com esta semente, a primeira vez no fuzil é de quem está jogando.
      { idle: true, seed: 'l' },
    );
  },

  async 'um Veyvox antigo'() {
    await call(
      1,
      async (c, photo) => {
        await c.until(0, 'window.game && document.body.innerText.includes("Este Veyvox é antigo demais")', 20);
        await sleep(500);
        await photo('veyvox-antigo');
      },
      { idle: true, query: { old: '1' } },
    );
  },
};

let failed = 0;
try {
  for (const [name, check] of Object.entries(checks).filter(([name]) => name.includes(only))) {
    try {
      await check();
      console.log(`ok    ${name}`);
    } catch (error) {
      failed++;
      console.log(`falha ${name}\n${error.stack}`);
    }
  }
} finally {
  await browser.close();
  server.close();
}
process.exitCode = failed ? 1 : 0;
