import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Standalone build: bundled into the Android APK (assets/www) and loaded from file://.
 * Relative asset paths + no proxy; the app installs its own on-device API (src/local/localApi.ts).
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: { outDir: 'dist-local', sourcemap: false, assetsDir: 'assets', modulePreload: false },
});
