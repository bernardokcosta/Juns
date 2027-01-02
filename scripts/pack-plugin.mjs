/**
 * Junta o servidor e o jogo já compilados no pacote que o Veyvox instala, e escreve o manifesto
 * que aponta para ele. Rode depois de `pnpm build`. O resultado fica em dist/.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const REPOSITORY = 'https://github.com/bernardokcosta/Juns';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const server = path.join(root, 'packages/server-plugin/dist/server.mjs');
const web = path.join(root, 'packages/web/dist');
const rules = path.join(root, 'packages/engine/dist/rules.wasm');
for (const file of [server, rules, path.join(web, 'index.html')]) {
  if (!fs.existsSync(file)) throw new Error(`Falta ${file}. Rode pnpm build antes.`);
}

function header(name, size) {
  if (Buffer.byteLength(name) > 100) throw new Error(`Caminho longo demais para o pacote: ${name}`);
  const block = Buffer.alloc(512);
  const octal = (value, at, length) => block.write(`${value.toString(8).padStart(length - 1, '0')}\0`, at, 'ascii');
  block.write(name, 0, 'utf8');
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(0, 136, 12); // Sem data: o mesmo conteúdo dá sempre o mesmo pacote.
  block.fill(' ', 148, 156);
  block.write('0', 156, 'ascii');
  block.write('ustar\0' + '00', 257, 'ascii');
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return block;
}

const files = fs
  .readdirSync(web, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name))
  .map((full) => [`web/${path.relative(web, full).replaceAll('\\', '/')}`, full])
  .sort(([a], [b]) => (a < b ? -1 : 1));
const blocks = [];
for (const [name, full] of [['server.mjs', server], ['server/rules.wasm', rules], ...files]) {
  const content = fs.readFileSync(full);
  blocks.push(header(name, content.length), content, Buffer.alloc((512 - (content.length % 512)) % 512));
}
const bundle = gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]), { level: 9 });

const name = `juns-plugin-${version}.tar.gz`;
const manifest = {
  api: 1,
  // Permissão nova faz a atualização esperar a aprovação de um administrador do Veyvox.
  permissions: ['profiles.read', 'ranking.write', 'realtime.data'],
  id: 'juns',
  name: 'JUNS',
  version,
  description: 'Dark 3D party game for 1–6 players in a voice channel: short, deadly minigames in random order, with bots in the empty seats. Contains violence and blood (16+).',
  author: 'bernardokcosta',
  license: 'AGPL-3.0-only',
  homepage: REPOSITORY,
  minPlayers: 1,
  maxPlayers: 6,
  capabilities: { ranking: true, bots: true },
  // As regras, que o servidor do Veyvox calcula tantas vezes por segundo: o `HZ` de `packages/engine/rules/lib.rs`.
  simulation: { module: 'server/rules.wasm', ticksPerSecond: 128 },
  bundle: {
    url: `${REPOSITORY}/releases/download/v${version}/${name}`,
    sha256: createHash('sha256').update(bundle).digest('hex'),
    sizeBytes: bundle.length,
  },
  entry: { server: 'server.mjs', client: 'web/index.html', icon: 'web/icon.webp', cover: 'web/cover.webp' },
};
for (const file of [manifest.entry.icon, manifest.entry.cover]) {
  if (!files.some(([packed]) => packed === file)) throw new Error(`Falta ${file} no pacote.`);
}

const out = path.join(root, 'dist');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, name), bundle);
fs.writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${name}: ${files.length + 2} arquivos, ${(bundle.length / 1e6).toFixed(1)} MB`);
