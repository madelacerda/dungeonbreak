import { defineConfig } from 'vite';

const target = `http://localhost:${process.env.SERVER_PORT ?? 2567}`;

export default defineConfig({
  publicDir: '../../assets',
  server: {
    host: '0.0.0.0',
    port: Number(process.env.CLIENT_PORT ?? 3000),
    strictPort: true,
    proxy: {
      '/api': target,
      '/colyseus': { target, ws: true, rewrite: (p) => p.replace(/^\/colyseus/, '') },
    },
  },
  preview: { host: '0.0.0.0', port: Number(process.env.CLIENT_PORT ?? 3000) },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
});
