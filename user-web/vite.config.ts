import react from '@vitejs/plugin-react';
import { ServerResponse } from 'node:http';
import { defineConfig, type ProxyOptions } from 'vite';

const STATIC_MEDIA_PREFIXES = ['/scenes/', '/videos/', '/models/', '/pdi/'];
const bridgeTarget = `http://127.0.0.1:${Number(process.env.BRIDGE_PORT || 8787)}`;

const configureBridgeProxy: NonNullable<ProxyOptions['configure']> = (proxy) => {
  proxy.on('error', (_err, req, res) => {
    if (!(res instanceof ServerResponse) || res.headersSent) return;
    if (req.method === 'GET' && (req.url ?? '').startsWith('/api/debug/state')) {
      const body = JSON.stringify({ bridgeOffline: true });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(body)),
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }
    const errBody = JSON.stringify({
      error: 'Local Rokid LAN bridge (npm run bridge) is offline',
    });
    res.writeHead(503, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(errBody)),
    });
    res.end(errBody);
  });
};

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'cache-static-public-media',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? '';
          if (STATIC_MEDIA_PREFIXES.some((prefix) => url.startsWith(prefix))) {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
          next();
        });
      },
    },
  ],
  server: {
    host: true,
    proxy: {
      '/api': {
        target: bridgeTarget,
        changeOrigin: true,
        xfwd: true,
        configure: configureBridgeProxy,
      },
      '/uploads': {
        target: bridgeTarget,
        changeOrigin: true,
        xfwd: true,
        configure: configureBridgeProxy,
      },
    },
  },
});
