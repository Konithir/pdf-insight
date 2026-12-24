import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serwuje projekt z podkatalogu o nazwie repozytorium.
  base: '/pdf-insight/',
  plugins: [react()],
  test: { include: ['tests/**/*.test.ts'] },
});
