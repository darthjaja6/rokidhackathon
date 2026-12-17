import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const bridgeTarget = `http://127.0.0.1:${Number(process.env.BRIDGE_PORT || 8787)}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    proxy: {
      '/api': {
        target: bridgeTarget,
        changeOrigin: true,
      },
      '/uploads': {
        target: bridgeTarget,
        changeOrigin: true,
      },
    },
  },
});
