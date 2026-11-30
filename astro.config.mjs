import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

export default defineConfig({
  output: 'static',
  adapter: vercel(),
  vite: {
    server: {
      // Accept any preview host (sandbox proxies) in dev only.
      allowedHosts: true,
      // During `npm run dev`, /api is served by the local mock in
      // scripts/dev-api.js (npm run dev:api). Production uses the real
      // Vercel functions in /api/.
      proxy: {
        '/api': `http://127.0.0.1:${process.env.DEV_API_PORT || 8787}`,
      },
    },
  },
});
