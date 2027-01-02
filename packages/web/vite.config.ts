import react from '@vitejs/plugin-react';
import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite';
import game from '../../package.json' with { type: 'json' };

/** Todo navegador que roda o jogo lê woff2: o formato antigo só dobraria o pacote. */
const onlyWoff2: Plugin = {
  name: 'juns-woff2',
  enforce: 'pre',
  transform(code, id) {
    if (/@fontsource.*\.css$/.test(id)) return { code: code.replace(/,\s*url\([^)]*\.woff\)\s*format\('woff'\)/g, ''), map: null };
  },
};

/**
 * O jogo só começa depois de `openCall()` e de saber o idioma, mas os arquivos dele já podem vir: a página os pede
 * junto com a primeira linha, em vez de um depois do outro.
 */
const early: Plugin = {
  name: 'juns-early',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(_, { bundle = {} }) {
      const wanted = new Set<string>();
      const add = (file: string) => {
        const chunk = bundle[file];
        if (wanted.has(file) || chunk?.type !== 'chunk') return;
        wanted.add(file);
        chunk.imports.forEach(add);
      };
      const files = Object.values(bundle);
      for (const chunk of files) if (chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/src/start.tsx')) add(chunk.fileName);
      const tags = [...wanted].map((file): HtmlTagDescriptor => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `./${file}` }, injectTo: 'head' }));
      // O jogo espera a fonte estêncil para pintar o chão, e a dos textos não pode trocar na frente da pessoa.
      const fonts = files.filter(({ fileName }) => /(saira-stencil-one-latin-400|barlow-semi-condensed-latin-500).*\.woff2$/.test(fileName));
      for (const { fileName } of fonts) tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: `./${fileName}` }, injectTo: 'head' });
      return tags;
    },
  },
};

export default defineConfig({
  // Relativo: o mesmo pacote serve no GitHub Pages e dentro do Veyvox.
  base: './',
  plugins: [react(), onlyWoff2, early],
  define: { __VERSION__: JSON.stringify(game.version) },
  build: {
    // O módulo das regras é aberto com um `await` no alto do arquivo.
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // O que não muda entre duas versões do jogo continua guardado no navegador de quem já jogou.
        manualChunks: (id) => (/node_modules.*[\\/](three|react|react-dom|scheduler|zustand)[\\/]/.test(id) ? (/[\\/]three[\\/]/.test(id) ? 'three' : 'react') : id.includes('engine') ? 'rules' : undefined),
      },
    },
  },
});
