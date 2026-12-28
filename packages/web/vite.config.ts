import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relativo: o mesmo pacote serve no GitHub Pages e dentro do Veyvox.
  base: './',
  plugins: [react()],
  // O módulo das regras é aberto com um `await` no alto do arquivo.
  build: { chunkSizeWarningLimit: 1200, target: 'es2022' },
});
