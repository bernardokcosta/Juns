import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relativo: o mesmo pacote serve no GitHub Pages e dentro do Veyvox.
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1200 },
});
