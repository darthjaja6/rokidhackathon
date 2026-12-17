import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const STATIC_MEDIA_PREFIXES = ['/scenes/', '/videos/', '/models/'];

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
});
