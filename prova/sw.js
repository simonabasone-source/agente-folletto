// Service worker: tiene l'app disponibile anche senza internet.
// Cambia VERSIONE a ogni rilascio, così il telefono scarica i file nuovi.
const VERSIONE = 'folletto-prova-v1.15.0';
importScripts('./js/testo-notifica.js');
const FILE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/tema.js',
  './js/app.js',
  './js/db.js',
  './js/stats.js',
  './js/agenda.js',
  './js/segnalazioni.js',
  './js/raggruppa.js',
  './js/notifiche.js',
  './js/aggiorna.js',
  './js/errori.js',
  './js/promemoria.js',
  './js/push.js',
  './js/push-config.js',
  './js/backup.js',
  './js/testo-notifica.js',
  './js/esito.js',
  './js/calendario.js',
  './js/parser/index.js',
  './js/parser/dates.js',
  './js/parser/normalize.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' = scarica sempre dalla rete, mai copie vecchie tenute dal browser (GitHub Pages le tiene 10 minuti)
  e.waitUntil(caches.open(VERSIONE)
    .then((c) => c.addAll(FILE.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

// cancella solo le proprie copie vecchie ("folletto-v…"): la copia di prova in /prova/ ha le sue
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('folletto-prova-v') && k !== VERSIONE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Prima la copia salvata (l'app si apre subito anche con poco campo), poi aggiorna in background.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSIONE).then(async (cache) => {
      const salvata = await cache.match(e.request, { ignoreSearch: true });
      const rete = fetch(e.request, { cache: 'no-cache' })
        .then((r) => { if (r.ok) cache.put(e.request, r.clone()); return r; })
        .catch(() => null);
      return salvata || (await rete) || cache.match('./index.html');
    }),
  );
});

// ---------------------------------------------------------------- notifiche vere (v1.10.0)
// Il servizio Cloudflare manda solo {tipo, codice, quando}: il testo si scrive qui, leggendo il
// database del telefono. Chrome obbliga a mostrare una notifica per ogni segnale ricevuto.

function leggiDatabase() {
  return new Promise((resolve) => {
    const req = indexedDB.open('agente-folletto-prova');
    // database che non esiste ancora: non va creato qui (lo crea l'app con le sue tabelle)
    req.onupgradeneeded = () => req.transaction.abort();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function leggi(dbx, store, chiave) {
  return new Promise((resolve) => {
    try {
      const r = dbx.transaction(store, 'readonly').objectStore(store).get(chiave);
      r.onsuccess = () => resolve(r.result ?? null);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function preparaNotifica(msg) {
  const dbx = await leggiDatabase();
  let contatto = null, extra = null;
  if (dbx) {
    if (msg.codice && msg.tipo !== 'frasi') contatto = await leggi(dbx, 'contatti', msg.codice);
    extra = (await leggi(dbx, 'meta', 'promemoriaTelefono'))?.v ?? null;
    dbx.close();
  }
  return testoNotifica(msg, contatto, extra?.frasi ?? 0, extra?.anticipo ?? 60);
}

self.addEventListener('push', (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = {}; }
  e.waitUntil(preparaNotifica(msg).catch(() => testoNotifica({}, null, 0, 60)).then((t) => self.registration.showNotification(t.titolo, {
    body: t.corpo,
    tag: t.tag,
    renotify: true,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    vibrate: [300, 150, 300, 150, 300],
    data: { tipo: msg.tipo ?? null, codice: msg.codice ?? null },
  })));
});

// tocco sulla notifica: apre l'app (o la porta davanti se è già aperta)
// "Com'è andata?" (Step 2): il tocco apre direttamente la scheda dell'esito di quell'appuntamento
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {};
  const apri = d.tipo === 'esito' && d.codice ? { apri: 'esito', id: d.codice } : null;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((finestre) => {
    const qui = finestre.find((f) => f.url.startsWith(self.registration.scope));
    if (qui) {
      if (apri) qui.postMessage(apri);
      return qui.focus();
    }
    return self.clients.openWindow(apri ? `./?esito=${encodeURIComponent(apri.id)}` : './');
  }));
});
