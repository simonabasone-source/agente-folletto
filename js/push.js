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
    // keepalive: la richiesta arriva anche se Dani chiude l'app subito dopo aver confermato
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dati), keepalive: true });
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

// Dove si è fermata l'attivazione: 'telefono' (Chrome/Google rifiutano l'iscrizione) o 'servizio' (Cloudflare).
// Nel messaggio resta il nome dell'errore vero, che serve a Simona per capire la causa.
const conFase = (fase, e) => Object.assign(new Error(`${fase} · ${e?.name ?? 'Error'}: ${e?.message ?? e}`), { fase });
const inFase = (fase, fai) => fai().catch((e) => { throw conFase(fase, e); });

async function iscrivi(reg) {
  const { stato, corpo } = await inFase('servizio', () => chiama('/chiave', null, 'GET'));
  if (!corpo.chiave) throw conFase('servizio', new Error(`nessuna chiave (${stato})`));
  const ab = await inFase('telefono', async () => (await reg.pushManager.getSubscription())
    ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chiaveDaB64u(corpo.chiave) }));
  const id = await dispositivo();
  const r = await inFase('servizio', () => chiama('/iscrivi', { dispositivo: id, abbonamento: ab.toJSON() }));
  // (l'elenco dei promemoria parte subito dopo, con l'iscrizione dentro)
  if (r.stato !== 200) throw conFase('servizio', new Error(r.corpo.errore || `iscrizione rifiutata (${r.stato})`));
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
  const reg = await navigator.serviceWorker.ready;
  const ab = await reg.pushManager.getSubscription();
  const r = await chiama('/prova', { dispositivo: await dispositivo(), abbonamento: ab ? ab.toJSON() : undefined });
  return r.stato === 200 && r.corpo.ok;
}

// Ultimo invio dell'elenco al servizio, per la riga nel Menu: { quando, ok, promemoria }
export const ultimoInvio = () => db.leggiMeta('pushUltimoInvio', null);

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
  let ab = await reg.pushManager.getSubscription();
  if (!ab) { await iscrivi(reg); ab = await reg.pushManager.getSubscription(); } // iscrizione persa (Chrome a volte la rinnova)
  // l'iscrizione viaggia insieme all'elenco: il servizio non deve ritrovarla nel suo archivio (21/12)
  let r;
  try {
    r = await chiama('/promemoria', { dispositivo: await dispositivo(), abbonamento: ab.toJSON(), promemoria: lista });
  } catch (e) {
    await db.scriviMeta('pushUltimoInvio', { quando: adesso, ok: false, promemoria: lista.length });
    throw e;
  }
  const ok = r.stato === 200;
  await db.scriviMeta('pushUltimoInvio', { quando: adesso, ok, promemoria: lista.length });
  if (!ok) return 'errore';
  await db.scriviMeta('promemoriaInviati', { json, quando: adesso });
  return 'inviato';
}
