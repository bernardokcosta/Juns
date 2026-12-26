// Pacote de produção com `window.game` à mostra: node build.mjs <pasta packages/web> <saída>
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [web, out] = process.argv.slice(2).map((p) => path.resolve(p));
const { build } = await import(pathToFileURL(createRequire(path.join(web, 'x.js')).resolve('vite')).href);
await build({ root: web, configFile: path.join(web, 'vite.config.ts'), logLevel: 'error', define: { 'import.meta.env.DEV': 'true' }, build: { outDir: out, emptyOutDir: true } });
