import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Onde o Chrome costuma ficar. `CHROME` aponta outro navegador da mesma família. */
const PLACES = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];

const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp', woff2: 'font/woff2', woff: 'font/woff', json: 'application/json' };

async function answer(request, response, run) {
  let text = '';
  for await (const part of request) text += part;
  const reply = (status, data) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data ?? null));
  try {
    reply(200, await run(JSON.parse(text)));
  } catch (error) {
    reply(400, { code: error.message });
  }
}

/**
 * Entrega cada pacote em `/<nome>/`, com a mesma política de segurança do Veyvox. `routes` responde aos pedidos da
 * chamada de mentira.
 */
export function serve(builds, port, routes = {}) {
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    if (routes[pathname]) return void answer(request, response, routes[pathname]);
    const [, build, ...rest] = pathname.split('/');
    // O `veyvox.js` não está no pacote: é o servidor do Veyvox que o põe ao lado da página.
    const isOwn = builds[build] && rest.join('/') !== 'veyvox.js';
    const file = isOwn ? path.join(builds[build], ...rest) : path.join(import.meta.dirname, builds[build] ? 'veyvox.js' : 'veyvox.html');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end();
    const headers = { 'Content-Type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
    if (builds[build]) {
      const self = `http://${request.headers.host}`;
      headers['Content-Security-Policy'] = `default-src 'none'; script-src ${self} 'wasm-unsafe-eval'; style-src ${self} 'unsafe-inline'; img-src ${self} data: blob:; font-src ${self} data:; media-src ${self}; connect-src ${self}; worker-src blob:`;
    }
    response.writeHead(200, headers).end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

/** Um navegador só para a medição, com perfil descartável e conversa direta pelo protocolo de depuração. */
export async function launch({ width = 1280, height = 800, args = [] } = {}) {
  const chrome = process.env.CHROME ?? PLACES.find((p) => fs.existsSync(p));
  if (!chrome) throw new Error('Chrome não encontrado: diga onde ele está em CHROME');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'juns-'));
  const child = spawn(chrome, [
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--disable-features=CalculateNativeWinOcclusion,Translate', `--window-size=${width},${height}`, '--window-position=60,40', ...args, 'about:blank',
  ], { stdio: 'ignore' });
  const note = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(note) || !fs.readFileSync(note, 'utf8').includes('\n'); i++) {
    if (i > 100) throw new Error('o navegador não abriu');
    await sleep(100);
  }
  const [port, address] = fs.readFileSync(note, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${address}`);
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));
  const asked = new Map();
  const listeners = new Set();
  let next = 0;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    const wait = asked.get(m.id);
    asked.delete(m.id);
    if (!wait) for (const l of listeners) l(m);
    else if (m.error) wait.reject(new Error(`${wait.method}: ${m.error.message}`));
    else wait.resolve(m.result);
  };
  const send = (method, params = {}, sessionId = undefined) =>
    new Promise((resolve, reject) => {
      asked.set(++next, { resolve, reject, method });
      socket.send(JSON.stringify({ id: next, method, params, sessionId }));
    });
  return {
    send,
    listen: (l) => (listeners.add(l), () => listeners.delete(l)),
    async close() {
      await send('Browser.close').catch(() => {});
      await new Promise((resolve) => (child.exitCode === null ? child.once('exit', resolve) : resolve()));
      await sleep(300);
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

/** Uma aba com um iframe por pessoa. `inject` roda em cada jogo antes do código dele. */
export async function openCall(browser, url, inject, prepare = async () => {}) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: page } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const games = new Map();
  /** O endereço de cada iframe só é certo depois de ele abrir. */
  const found = [];
  const errors = [];
  const stop = browser.listen(({ method, params, sessionId }) => {
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((a) => a.value ?? a.description).join(' '));
    if (method !== 'Target.attachedToTarget' || sessionId !== page) return;
    const own = params.sessionId;
    void (async () => {
      if (params.targetInfo.type === 'iframe') {
        await browser.send('Runtime.enable', {}, own);
        await browser.send('Page.enable', {}, own);
        await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: inject }, own);
        found.push(own);
      }
      await browser.send('Runtime.runIfWaitingForDebugger', {}, own);
    })().catch(() => {});
  });
  await browser.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, page);
  await browser.send('Page.enable', {}, page);
  await browser.send('Runtime.enable', {}, page);
  await prepare(page);
  await browser.send('Page.navigate', { url }, page);
  const run = async (sessionId, expression) => {
    const { result, exceptionDetails } = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return {
    page,
    games,
    errors,
    inPage: (expression) => run(page, expression),
    inGame: (i, expression) => run(games.get(i), expression),
    async until(i, expression, seconds = 25) {
      for (let t = 0; t < seconds * 5; t++) {
        if (!games.has(i)) for (const own of found) games.set(await run(own, 'Number(location.hostname[1])').catch(() => -1), own);
        if (games.has(i) && (await run(games.get(i), expression).catch(() => false))) return;
        await sleep(200);
      }
      throw new Error(`esperou demais: ${expression} ${errors.join('\n')} ${await run(games.get(i), `JSON.stringify({ menu: game.view.menu, id: game.session.minigame, hold: game.session.hold, t: game.session.state.t, phase: game.room?.info?.phase, status: game.room?.status, last: performance.now() - game.last })`).catch(String)}`);
    },
    async close() {
      stop();
      await browser.send('Target.closeTarget', { targetId });
    },
  };
}
