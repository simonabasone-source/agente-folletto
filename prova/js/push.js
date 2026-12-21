// Collegamento col servizio notifiche su Cloudflare (iscrizione del telefono e invio dei promemoria).
// Nessun errore di rete diventa un avviso per Dani: senza campo si riprova dopo, da soli.
import { INDIRIZZO_SERVIZIO } from './push-config.js';
import * as db from './db.js';

export const configurato = () => !!INDIRIZZO_SERVIZIO;
export const supportato = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator
  && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;

const RINFRESCO_MS = 60 * 60 * 1000; // anche senza cambiamenti l'elenco si rimanda al massimo ogni ora

async function chiama(percorso, dati, metodo = 'POST') {
  const r = await fetch(INDIRIZZO_SERVIZIO.replace(/\/$/, '') + percorso, metodo === 'GET'
    ? { method: 'GET' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dati) });
  const corpo = await r.json().catch(() => ({}));
  return { stato: r.status, corpo };
}

function chiaveDaB64u(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function dispositivo() {
  let id = await db.leggiMeta('pushDispositivo', null);
  if (!id) { id = db.nuovoId(); await db.scriviMeta('pushDispositivo', id); }
  return id;
}

// Stato da mostrare nel Menu: 'non-supportato' | 'negato' | 'spento' | 'attivo'
export async function statoNotifiche() {
  if (!supportato()) return 'non-supportato';
  if (Notification.permission === 'denied') return 'negato';
  if (Notification.permission !== 'granted' || !(await db.leggiMeta('pushAttivo', false))) return 'spento';
  const reg = await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) ? 'attivo' : 'spento';
}

async function iscrivi(reg) {
  const { corpo } = await chiama('/chiave', null, 'GET');
  if (!corpo.chiave) throw new Error('Servizio notifiche non raggiungibile');
  let ab = await reg.pushManager.getSubscription();
  if (!ab) ab = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chiaveDaB64u(corpo.chiave) });
  const r = await chiama('/iscrivi', { dispositivo: await dispositivo(), abbonamento: ab.toJSON() });
  if (r.stato !== 200) throw new Error(r.corpo.errore || `Iscrizione rifiutata (${r.stato})`);
  await db.scriviMeta('pushAttivo', true);
  await db.scriviMeta('promemoriaInviati', null); // al prossimo giro l'elenco si manda di sicuro
}

// Tocco di Dani su "Attiva le notifiche": chiede il permesso e iscrive il telefono.
export async function attiva() {
  const permesso = await Notification.requestPermission();
  if (permesso !== 'granted') return permesso;
  await iscrivi(await navigator.serviceWorker.ready);
  return 'attivo';
}

export async function prova() {
  const r = await chiama('/prova', { dispositivo: await dispositivo() });
  return r.stato === 200 && r.corpo.ok;
}

// Manda al servizio l'elenco dei promemoria se è cambiato (o se è passata un'ora).
// `extra` (frasi da mandare, anticipo) resta sul telefono: lo legge il service worker per scrivere il testo.
export async function sincronizza(lista, extra, adesso = Date.now()) {
  if (!configurato() || !supportato()) return 'spento';
  await db.scriviMeta('promemoriaTelefono', extra);
  if (Notification.permission !== 'granted' || !(await db.leggiMeta('pushAttivo', false))) return 'spento';
  const json = JSON.stringify(lista);
  const prima = await db.leggiMeta('promemoriaInviati', null);
  if (prima && prima.json === json && adesso - prima.quando < RINFRESCO_MS) return 'uguale';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'senza-rete';

  const reg = await navigator.serviceWorker.ready;
  if (!(await reg.pushManager.getSubscription())) await iscrivi(reg); // iscrizione persa (Chrome a volte la rinnova)
  const dati = { dispositivo: await dispositivo(), promemoria: lista };
  let r = await chiama('/promemoria', dati);
  if (r.stato === 404) { await iscrivi(reg); r = await chiama('/promemoria', dati); } // il servizio l'aveva tolta (scaduta)
  if (r.stato !== 200) return 'errore';
  await db.scriviMeta('promemoriaInviati', { json, quando: adesso });
  return 'inviato';
}
