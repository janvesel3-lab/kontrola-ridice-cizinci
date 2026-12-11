// Service worker = malý pomocník, který uloží soubory aplikace do telefonu,
// aby fungovala i bez internetu.
// Po KAŽDÉ úpravě souborů zvyšte číslo verze (v1 -> v2 -> v3 ...).
const VERZE = 'cizinci-v1';

const SOUBORY = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './data.json',
  './prestupky.json',
  './znacky/B1.png',
  './znacky/B11.png',
  './znacky/B13.png',
  './znacky/B15.png',
  './znacky/B16.png',
  './znacky/B17.png',
  './znacky/B2.png',
  './znacky/B20a.png',
  './znacky/B21a.png',
  './znacky/B22a.png',
  './znacky/B23a.png',
  './znacky/B24a.png',
  './znacky/B24b.png',
  './znacky/B25.png',
  './znacky/B27.png',
  './znacky/B28.png',
  './znacky/B29.png',
  './znacky/B30.png',
  './znacky/B34.png',
  './znacky/B4.png',
  './znacky/C1.png',
  './znacky/C12a.png',
  './znacky/C13a.png',
  './znacky/C15a.png',
  './znacky/C2a.png',
  './znacky/C3a.png',
  './znacky/C4a.png',
  './znacky/C5a.png',
  './znacky/C6a.png',
  './znacky/C7a.png',
  './znacky/C8a.png',
  './znacky/IP12.png',
  './znacky/IP26a.png',
  './znacky/IP27a.png',
  './znacky/IP4b.png',
  './znacky/P4.png',
  './znacky/P5.png',
  './znacky/P6.png',
  './znacky/P7.png',
  './znacky/S1.png',
  './znacky/S9.png',
  './znacky/V12c.png',
  './znacky/V13.png',
  './znacky/V1a.png',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// Instalace: stáhne a uloží všechny soubory.
self.addEventListener('install', (udalost) => {
  udalost.waitUntil(caches.open(VERZE).then((cache) => cache.addAll(SOUBORY)));
  self.skipWaiting();
});

// Aktivace: smaže staré verze.
self.addEventListener('activate', (udalost) => {
  udalost.waitUntil(
    caches.keys().then((klice) =>
      Promise.all(klice.filter((k) => k.startsWith('cizinci-') && k !== VERZE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Každý požadavek: nejdřív zkusí internet (max. 3 s), jinak vezme uloženou kopii.
self.addEventListener('fetch', (udalost) => {
  const pozadavek = udalost.request;
  if (pozadavek.method !== 'GET' || new URL(pozadavek.url).origin !== location.origin) return;

  udalost.respondWith((async () => {
    const cache = await caches.open(VERZE);
    try {
      const odpoved = await Promise.race([
        fetch(pozadavek),
        new Promise((_, chyba) => setTimeout(() => chyba(new Error('timeout')), 3000))
      ]);
      if (odpoved.ok) cache.put(pozadavek, odpoved.clone());
      return odpoved;
    } catch (e) {
      const ulozena = await cache.match(pozadavek, { ignoreSearch: true });
      if (ulozena) return ulozena;
      if (pozadavek.mode === 'navigate') return cache.match('./index.html');
      throw e;
    }
  })());
});
