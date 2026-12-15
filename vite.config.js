import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const require = createRequire(import.meta.url);

// In local development, mount the same Express app directly under Vite.
// No second server, proxy hostname, or browser-facing localhost URL is needed.
function localApi() {
  return {
    name: 'soft-sound-local-api',
    configureServer(server) {
      let handler;
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/') && req.url !== '/api' && !req.url?.startsWith('/play/')) return next();
        try {
          handler ||= require('./backend/app.js');
          return handler(req, res, next);
        } catch (error) { return next(error); }
      });
    }
  };
}

// `npm run preview` juga perlu API supaya PWA + pemutaran bisa diuji lokal.
function previewApi() {
  return {
    name: 'soft-sound-preview-api',
    apply: 'serve',
    configurePreviewServer(server) {
      let handler;
      const policy = require('./backend/security/policy');
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url, 'http://preview.invalid').pathname;
        policy.setHeaders(res, { local: true, api: path.startsWith('/api/') });
        if (policy.sensitivePath(path) || policy.blockedBot(req.headers['user-agent'])) {
          res.statusCode = 403;res.setHeader('Cache-Control', 'no-store');return res.end('Permintaan tidak diizinkan.');
        }
        next();
      });
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/') && req.url !== '/api' && !req.url?.startsWith('/play/')) return next();
        try {
          handler ||= require('./backend/app.js');
          return handler(req, res, next);
        } catch (error) { return next(error); }
      });
    }
  };
}

// A different SW byte sequence on every build lets installed PWAs detect UI
// releases, not just edits to sw.js itself. Vercel uses the exact Git commit.
function versionAppShell() {
  let output;
  return {
    name: 'version-app-shell',
    apply: 'build',
    configResolved(config) { output = resolve(config.root, config.build.outDir, 'sw.js'); },
    closeBundle() {
      const build = (process.env.VERCEL_GIT_COMMIT_SHA || Date.now().toString(36)).slice(0, 12);
      const artwork = JSON.parse(readFileSync(resolve('src/data/artwork-sources.json'), 'utf8')).images.map((image) => image.src);
      const shellImages = [...new Set(artwork)].map((path) => `  ${JSON.stringify(path)},`).join('\n');
      const brand = Object.values(JSON.parse(readFileSync(resolve('src/data/brand.json'), 'utf8'))).filter((value) => typeof value === 'string' && value.startsWith('/'));
      const brandImages = [...new Set(brand)].map((path) => `  ${JSON.stringify(path)},`).join('\n');
      writeFileSync(output, readFileSync(output, 'utf8').replaceAll('__BUILD_ID__', build).replace('"__CATALOG_ARTWORK__",', shellImages).replace('"__BRAND_ASSETS__",', brandImages));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApi(), previewApi(), versionAppShell()],
  resolve: { alias: { '@': resolve('src') } },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        // React itself is needed for first paint, so it gets its own small
        // vendor chunk. The interaction stack (motion + radix menus) is only
        // reachable from the lazily loaded app shell, so it must never be
        // pulled into the initial request.
        manualChunks(id) {
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react-vendor';
          if (/node_modules[\\/](motion|framer-motion|@radix-ui|@floating-ui)[\\/]/.test(id)) return 'ui-motion';
          return undefined;
        },
      },
    },
  },
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true }
});
