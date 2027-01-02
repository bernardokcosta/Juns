/**
 * O servidor do Veyvox nesta máquina: o `veyvox-play` de verdade com as regras compiladas, a parte do jogo no servidor
 * de verdade, e uma rede ruim no caminho.
 *
 * `VEYVOX_PLAY` diz onde está o programa: `cargo build --release -p veyvox-play`, no repositório do Veyvox.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '../../../..');
export const RULES = path.join(root, 'packages/engine/dist/rules.wasm');
const PLUGIN = path.join(root, 'packages/server-plugin/dist/server.mjs');
export const NAMES = ['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi'];
export const accountOf = (person) => String(100 + person);

/** A rede ruim precisa de um relógio melhor do que o do Node: é um programa pequeno em Rust. */
function buildProxy() {
  const out = path.join(os.tmpdir(), `juns-proxy${process.platform === 'win32' ? '.exe' : ''}`);
  const source = path.join(import.meta.dirname, 'proxy.rs');
  if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(source).mtimeMs) {
    execFileSync('rustc', ['--edition', '2024', '-O', '-C', 'debuginfo=0', source, '-o', out], { cwd: os.tmpdir(), stdio: 'inherit' });
  }
  return out;
}

/** @param net atraso em cada sentido (ms), perda (%) e pacotes por rajada */
export async function openPlay({ net: [delay, loss, burst] = [0, 0, 1], seed } = {}) {
  if (!process.env.VEYVOX_PLAY) throw new Error('Diga em VEYVOX_PLAY onde está o veyvox-play');
  const play = spawn(process.env.VEYVOX_PLAY, { env: { ...process.env, GAME_PORT: '0', GAME_LISTEN: '127.0.0.1' }, stdio: ['pipe', 'pipe', 'inherit'] });
  const settled = [];
  const failures = [];
  const said = [];
  const tell = (message) => {
    const text = Buffer.from(JSON.stringify(message));
    const length = Buffer.alloc(4);
    length.writeUInt32LE(text.length);
    play.stdin.write(Buffer.concat([length, text]));
  };

  let room;
  const { createGamePlugin } = await import(pathToFileURL(PLUGIN).href);
  const plugin = createGamePlugin({
    gameId: 'juns',
    version: '0',
    getChannelSpaceId: () => 'espaco',
    isUserInVoice: () => true,
    notifyChannel: () => {},
    getProfiles: (_, ids) => Object.fromEntries(ids.map((id) => [id, { username: id, displayName: NAMES[id - 100], nickname: null }])),
    tellSimulation: (_, message) => tell({ type: 'tell', arena: 1, message }),
    progression: { settleRound: (input) => settled.push(input) },
    log: { info: console.log, warn: console.warn, error: console.error },
  });

  const started = await new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    play.once('error', reject);
    play.stdout.on('data', (data) => {
      buffer = Buffer.concat([buffer, data]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
        const end = 4 + buffer.readUInt32LE(0);
        const message = JSON.parse(buffer.subarray(4, end));
        buffer = buffer.subarray(end);
        if (message.type === 'started') resolve(message);
        else if (message.type === 'said') {
          said.push(message.message);
          plugin.handleSimulation(room, 'canal', message.message);
        } else if (message.type === 'failed') {
          failures.push(message.reason);
          plugin.handleSimulation(room, 'canal', { failed: message.reason });
        }
      }
    });
  });

  const proxy = spawn(buildProxy(), [`127.0.0.1:${started.port}`, delay, loss, burst, 0].map(String), { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve) => proxy.stdout.once('data', (text) => resolve(Number(text))));

  const { roomId, simulation } = plugin.createRoom('canal', accountOf(0), {}, {});
  room = roomId;
  tell({ type: 'open', arena: 1, simulation: { module: RULES, ticksPerSecond: 128, setup: seed ? { ...simulation, seed } : simulation } });
  const clock = setInterval(() => plugin.tick(), 1000);
  let tickets = 0;

  return {
    settled,
    failures,
    said,
    /** O cartão da sala na chamada, ou nada se ela acabou. */
    card: () => plugin.listRooms('canal')[0],
    /** O que o Veyvox dá ao navegador de alguém para entrar: vale uma conexão. */
    admit(person) {
      const ticket = `bilhete-${++tickets}`;
      tell({ type: 'admit', arena: 1, ticket, player: accountOf(person) });
      return { port, certificate: started.certificate, ticket };
    },
    api(person, { endpoint, body }) {
      return endpoint === 'command' ? plugin.handleCommand(room, 'canal', accountOf(person), body, {}) : plugin.getState(room, 'canal', accountOf(person), {});
    },
    async close() {
      clearInterval(clock);
      proxy.kill();
      const gone = new Promise((resolve) => play.once('exit', resolve));
      // Sem ordens, ele acaba sozinho.
      play.stdin.end();
      const late = setTimeout(() => play.kill(), 3000);
      await gone;
      clearTimeout(late);
    },
  };
}
