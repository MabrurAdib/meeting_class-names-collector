/* MeetNames OCR - Service Worker (flat-root structure) */
'use strict';

const APP_CACHE = 'meetnames-app-shell-v2';
const OCR_CACHE = 'meetnames-ocr-assets-v1';

const APP_SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './db.js',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

const OCR_ASSETS = [
  'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-simd-lstm.wasm.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-simd-lstm.wasm',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-lstm.wasm.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-lstm.wasm',
  'https://tessdata.projectnaptha.com/4.0.0/eng.traineddata.gz'
];

function isOcrAssetUrl(urlString) {
  try {
    const u = new URL(urlString);
    return (
      u.hostname === 'cdn.jsdelivr.net' &&
      (u.pathname.includes('tesseract.js') || u.pathname.includes('tesseract-core'))
    ) || (
      u.hostname === 'tessdata.projectnaptha.com' &&
      u.pathname.includes('eng.traineddata')
    );
  } catch {
    return false;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== APP_CACHE && k !== OCR_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Cache-first for pinned Tesseract.js / WASM / traineddata assets
  if (isOcrAssetUrl(req.url)) {
    event.respondWith(
      caches.open(OCR_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const response = await fetch(req, { mode: 'cors' });
          if (response && response.ok) {
            cache.put(req, response.clone());
          }
          return response;
        } catch (err) {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  // Same-origin app shell requests: cache-first with network fallback
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then(async (cached) => {
        if (cached) return cached;
        try {
          const response = await fetch(req);
          if (response && response.ok) {
            const cache = await caches.open(APP_CACHE);
            cache.put(req, response.clone());
          }
          return response;
        } catch {
          if (req.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        }
      })
    );
  }
});

async function getOcrCacheStatus() {
  const cache = await caches.open(OCR_CACHE);
  const matches = await Promise.all(OCR_ASSETS.map((u) => cache.match(u)));
  const cachedCount = matches.filter(Boolean).length;
  const hasTrainedData = Boolean(matches[matches.length - 1]);
  const hasJs = Boolean(matches[0]) && Boolean(matches[1]);
  const hasCore = Boolean(matches[2] && matches[3]) || Boolean(matches[4] && matches[5]);
  return {
    cachedCount,
    totalCount: OCR_ASSETS.length,
    ready: hasJs && hasCore && hasTrainedData
  };
}

async function preCacheOcrAssets(client) {
  const cache = await caches.open(OCR_CACHE);
  let done = 0;
  let failed = [];

  for (const assetUrl of OCR_ASSETS) {
    try {
      const existing = await cache.match(assetUrl);
      if (!existing) {
        const res = await fetch(assetUrl, { mode: 'cors' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await cache.put(assetUrl, res.clone());
      }
      done++;
    } catch (err) {
      failed.push({ url: assetUrl, error: err.message });
    }
    if (client) {
      client.postMessage({
        type: 'OCR_CACHE_PROGRESS',
        done,
        total: OCR_ASSETS.length,
        failedCount: failed.length
      });
    }
  }

  const status = await getOcrCacheStatus();
  if (client) {
    client.postMessage({
      type: 'OCR_CACHE_COMPLETE',
      status,
      failed
    });
  }
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'GET_CACHE_STATUS') {
    getOcrCacheStatus().then((status) => {
      if (event.source) {
        event.source.postMessage({ type: 'CACHE_STATUS', status });
      }
    });
  } else if (data.type === 'CACHE_OCR_ASSETS') {
    event.waitUntil(preCacheOcrAssets(event.source));
  }
});
