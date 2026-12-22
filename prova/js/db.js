// Database locale (IndexedDB). Tutto resta sul telefono.

const NOME = 'agente-folletto-prova';
export const NOME_ARCHIVIO = NOME; // nella copia di prova è diverso: i suoi backup restano separati
const VERSIONE = 1;
// Cose che valgono solo per QUESTO telefono: non vanno nei backup. Se finissero su un altro telefono,
// i due userebbero lo stesso codice e uno ruberebbe le notifiche all'altro.
const SOLO_QUI = new Set(['backupCloud', 'backupVecchio', 'pushDispositivo', 'pushAttivo', 'pushUltimoInvio', 'promemoriaInviati']);
let dbp = null;

function apri() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOME, VERSIONE);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('contatti')) db.createObjectStore('contatti', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('posizioni')) db.createObjectStore('posizioni', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('correzioni')) db.createObjectStore('correzioni', { keyPath: 'da' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function op(store, modo, fn) {
  return apri().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, modo);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
  }));
}

export const tutti = (store) => op(store, 'readonly', (s) => s.getAll());
export const metti = (store, obj) => op(store, 'readwrite', (s) => s.put(obj));
export const togli = (store, id) => op(store, 'readwrite', (s) => s.delete(id));

export async function leggiMeta(k, def = null) {
  const r = await op('meta', 'readonly', (s) => s.get(k));
  return r ? r.v : def;
}
export const scriviMeta = (k, v) => metti('meta', { k, v });

export function nuovoId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function esporta() {
  return {
    app: 'agente-folletto',
    versione: VERSIONE,
    esportato: new Date().toISOString(),
    contatti: await tutti('contatti'),
    posizioni: await tutti('posizioni'),
    correzioni: await tutti('correzioni'),
    meta: (await tutti('meta')).filter((r) => !SOLO_QUI.has(r.k)),
  };
}

export async function importa(dati) {
  if (dati?.app !== 'agente-folletto') throw new Error('Questo file non è un backup di Agente Folletto.');
  // tutto in un'operazione sola: o entra tutto o non cambia niente (mai un recupero a metà)
  const archivi = ['contatti', 'posizioni', 'correzioni', 'meta'];
  const dbx = await apri();
  await new Promise((resolve, reject) => {
    const tx = dbx.transaction(archivi, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Backup non importato.'));
    try {
      for (const a of archivi) for (const r of dati[a] ?? []) if (a !== 'meta' || !SOLO_QUI.has(r.k)) tx.objectStore(a).put(r);
    } catch (e) { tx.abort(); reject(e); }
  });
}

export async function proteggiArchivio() {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
