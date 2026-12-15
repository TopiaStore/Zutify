                                                                  
            
                                                                          
                                                                               
                                                                               
                                                                           
                                                                                  
                                                                       
   
const VERSION = 'rikimusicfy-v4-__BUILD_ID__';
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/boot.js',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', '/favicon.svg',
  '/assets/music-cover.svg', '/assets/fadhil-avatar.jpg',
  "__CATALOG_ARTWORK__",
  "__BRAND_ASSETS__",
];

// Semua berkas build (JS/CSS/font) yang dirujuk index.html ikut disimpan saat
// instalasi, supaya kunjungan pertama pun bisa dibuka lagi tanpa internet.
async function precacheBuild(cache, assetCache) {
  try {
    const response = await fetch('/index.html', { cache: 'reload' });
    if (!response.ok) return;
    const html = await response.clone().text();
    // Cocok untuk "/assets/x.js" maupun URL absolut hasil rewrite deployment.
    const assets = (html.match(/[^"'\s]+\.(?:js|css|woff2|svg|png)[^"'\s]*/g) || [])
      .filter((url) => url.includes('/assets/') || url.includes('/icons/'))
      .map((url) => new URL(url, self.location.origin).pathname);
    await Promise.all([...new Set(assets)].map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (!response.ok) return;
        await cache.put(url, response.clone());
        if (assetCache) await assetCache.put(url, response.clone());
        if (url.endsWith('.css')) {
          const css = await response.clone().text();
          const fonts = [...new Set(css.match(/\/assets\/[^)"'\s]+\.woff2?/g) || [])];
          await Promise.all(fonts.map(async (font) => {
            try {
              const file = await fetch(font, { cache: 'reload' });
              if (!file.ok) return;
              await cache.put(font, file.clone());
              if (assetCache) await assetCache.put(font, file.clone());
            } catch {                                                      }
          }));
        }
      } catch {                                                 }
    }));
  } catch {                                  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => null)));
    await precacheBuild(cache, await caches.open(ASSET_CACHE));
    self.skipWaiting();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('rikimusicfy-') && !key.startsWith(VERSION)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isAsset(url) {
  return /\.(?:js|css|woff2?|ttf|otf|png|jpe?g|webp|svg|ico|json)$/i.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API dan streaming audio: selalu ke jaringan.
  // Public immutable album images are the only API response safe to cache.
  const isArtwork = url.pathname === '/api/artwork';
  if (url.pathname.startsWith('/api/') && !isArtwork) return;
  if (request.headers.get('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh.type === 'opaqueredirect') return fresh;
        const cache = await caches.open(SHELL_CACHE);
        if (fresh.ok && (fresh.headers.get('content-type') || '').includes('text/html')) {
          // Share HTML only contains metadata + a redirect, not the app shell.
          // Never let it replace the real offline /index.html.
          if (!url.pathname.startsWith('/play/')) await cache.put('/index.html', fresh.clone());
          return fresh;
        }
        return (await cache.match('/index.html')) || fresh;
      } catch {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error();
      }
    })());
    return;
  }

  if (isAsset(url) || isArtwork) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSET_CACHE);
      try {
        const fresh = await fetch(request);
        if (fresh?.ok) { await cache.put(request, fresh.clone()); return fresh; }
        return (await cache.match(request, { ignoreVary: true })) || (await caches.match(request, { ignoreVary: true })) || fresh;
      } catch {                            }
      return (await cache.match(request, { ignoreVary: true })) || (await caches.match(request, { ignoreVary: true })) || Response.error();
    })());
  }
});
