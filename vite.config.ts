import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      {
        // La app se compila desde app.html; el index.html raíz queda como redirect
        // ligero para GitHub Pages en modo legacy.
        name: 'rename-app-html-to-index',
        apply: 'build',
        closeBundle(): void {
          const appHtml = path.resolve(import.meta.dirname, 'dist/app.html');
          const indexHtml = path.resolve(import.meta.dirname, 'dist/index.html');
          if (fs.existsSync(appHtml)) fs.renameSync(appHtml, indexHtml);
        },
      },
    ],
    build: {
      rollupOptions: {
        input: path.resolve(import.meta.dirname, 'app.html'),
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
