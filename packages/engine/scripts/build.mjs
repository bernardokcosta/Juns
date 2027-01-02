// Compila as regras e as deixa como a página as carrega: dentro do próprio script, porque no Veyvox o jogo não baixa
// nada. Ali elas vão comprimidas: em base64 a compressão do servidor já não pega bem. O mesmo `rules.wasm` vai no pacote para o servidor.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const TARGET = 'wasm32-unknown-unknown';
const here = fileURLToPath(new URL('..', import.meta.url));
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo');

// As mensagens de erro guardam o caminho do código: sem isto iria junto a pasta de quem compilou.
const flags = [`--remap-path-prefix=${cargoHome}=cargo`, `--remap-path-prefix=${here}=juns`];
execFileSync('cargo', ['build', '--release', '--locked', '--lib', '--target', TARGET], {
  cwd: here,
  stdio: 'inherit',
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
});

const wasm = readFileSync(join(here, 'target', TARGET, 'release', 'juns_engine.wasm'));
mkdirSync(join(here, 'dist'), { recursive: true });
const write = (name, content) => {
  const path = join(here, 'dist', name);
  try {
    if (readFileSync(path).equals(Buffer.from(content))) return;
  } catch {
    // Ainda não existe.
  }
  writeFileSync(path, content);
};
write('rules.wasm', wasm);
write('rules.js', `export default '${deflateRawSync(wasm, { level: 9 }).toString('base64')}';\n`);
write('rules.d.ts', 'declare const base64: string;\nexport default base64;\n');
