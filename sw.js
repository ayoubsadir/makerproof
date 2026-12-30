// Keeps the app usable without internet. Change VERSION at each release.
const VERSION = 'makerproof-1.0.3';
const FILES = [
  './app/', './app/app.css', './app/js/main.js', './app/js/store.js', './app/js/photo.js', './app/js/marks.js', './app/js/journal.js',
  './app/js/exports.js', './app/js/pdf.js', './app/js/zip.js', './app/js/i18n.js',
  './fonts/bricolage-latin.woff2', './fonts/bricolage-latin-ext.woff2', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './manifest.webmanifest'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('makerproof-') && n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'now') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const appPage = e.request.mode === 'navigate' && url.pathname.includes('/app');
  if (appPage) { e.respondWith(caches.match('./app/').then(r => r || fetch(e.request))); return; }
  // Website pages: network first, and the app when there is no internet (redirect, so that its relative links work). App files: cache first.
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request).catch(() => Response.redirect(new URL('app/', self.registration.scope).href, 302))); return; }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
