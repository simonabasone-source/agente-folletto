// Backup automatico cifrato (22/12/2026).
// Il telefono comprime e cifra TUTTO prima di spedire: al servizio arriva solo un blocco illeggibile.
// Dalla password escono due cose diverse e non ricavabili l'una dall'altra:
//   - la chiave che cifra (non lascia mai il telefono)
//   - il nome dell'archivio (serve a ritrovare il backup da un telefono nuovo, conoscendo solo la password)
// La password non viene salvata da nessuna parte: se si perde insieme al telefono, il backup non si apre più.
import { INDIRIZZO_SERVIZIO } from './push-config.js';
import * as db from './db.js';

export const configurato = () => !!INDIRIZZO_SERVIZIO;
export const OGNI_MS = 2 * 3600 * 1000; // al massimo un invio ogni 2 ore, e solo se è cambiato qualcosa
export const RIPROVA_MS = 10 * 60 * 1000;
export const VECCHIO_MS = 3 * 24 * 3600 * 1000; // oltre 3 giorni senza un backup riuscito Dani va avvisato
const GIRI = 600000; // PBKDF2: rende lentissimo provare password a caso
const FIRMA = new TextEncoder().encode('FBK1'); // formato del file, versione 1
const enc = new TextEncoder();

// ------------------------------------------------------------ password
// Maiuscole, accenti, trattini e spazi doppi non contano: si ricopia da un foglio, con la tastiera che corregge.
export function normalizza(p) {
  return String(p ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

// null = va bene; altrimenti il motivo, detto a Dani
export function problemaPassword(p) {
  const n = normalizza(p);
  const lettere = n.replace(/ /g, '');
  if (lettere.length < 12) return 'Troppo corta: servono almeno 12 lettere o numeri.';
  if (/^\d+$/.test(lettere)) return 'Solo numeri è troppo facile da indovinare: aggiungi delle parole.';
  if (new Set(lettere).size < 6) return 'Troppo ripetitiva: usa parole diverse.';
  if (/folletto|password|vorwerk|qwerty|12345/.test(lettere)) return 'Contiene una parola troppo facile da indovinare.';
  return null;
}

const PAROLE = ('albero ancora anello arancia argento balcone bandiera barca bosco bottone bussola calamita camino campana candela '
  + 'cannella carota castello cavallo chiave chitarra ciliegia collina coltello conchiglia corallo cornice cuscino damigiana delfino '
  + 'diamante dinosauro elefante fagiolo falena farfalla fienile finestra fiume foglia fontana forchetta formica fragola fulmine '
  + 'gabbiano gambero gelato ghiaccio giardino giraffa girasole gomitolo granchio grotta imbuto isola lampada lanterna lavagna '
  + 'legno lenzuolo leone limone lucertola lumaca maglione mandorla mantello mare martello matita melone mercato miele mongolfiera '
  + 'montagna mulino nebbia nido nocciola nuvola ombrello orologio orso ostrica padella pagliaio palazzo pallone panchina pane '
  + 'pantera papavero pecora pennello pepe pettine pianeta pinguino pioggia piramide pirata polenta ponte porto prato prugna quaderno '
  + 'quercia radice ragno rana remo riccio risotto roccia rondine rosmarino sabbia salvia scala scoiattolo sedia sentiero serpente '
  + 'sirena specchio spiga stella stivale tamburo tappeto tartaruga tavolo tegola temporale tenda tigre timone topazio torre tromba '
  + 'trottola tulipano uva valigia vaniglia vaso vela ventaglio violino volpe vulcano zaino zattera zebra zucca zucchero').split(' ');

// Password proposta dall'app: 5 parole + 2 cifre, facile da scrivere su un foglio e impossibile da indovinare a mano.
export function proponiPassword() {
  const caso = (n) => {
    const max = Math.floor(2 ** 32 / n) * n; // niente numeri più probabili di altri
    let x;
    do { [x] = crypto.getRandomValues(new Uint32Array(1)); } while (x >= max);
    return x % n;
  };
  const scelte = new Set();
  while (scelte.size < 5) scelte.add(PAROLE[caso(PAROLE.length)]);
  return `${[...scelte].join(' ')} ${10 + caso(90)}`;
}

// ------------------------------------------------------------ cifratura
// `nome` separa la copia di prova dall'app vera anche se la password è uguale
export async function ricavaChiavi(password, nome = db.NOME_ARCHIVIO, giri = GIRI) {
  const base = await crypto.subtle.importKey('raw', enc.encode(normalizza(password)), 'PBKDF2', false, ['deriveBits']);
  const segreto = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`${nome}/backup/v1`), iterations: giri }, base, 256);
  const hk = await crypto.subtle.importKey('raw', segreto, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const per = (scopo) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(scopo) });
  const chiave = await crypto.subtle.deriveKey(per('cifratura'), hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const id = new Uint8Array(await crypto.subtle.deriveBits(per('archivio'), hk, 256));
  return { chiave, archivio: [...id].map((b) => b.toString(16).padStart(2, '0')).join('') };
}

const passa = async (byte, trasforma) => new Uint8Array(await new Response(new Blob([byte]).stream().pipeThrough(trasforma)).arrayBuffer());

export async function chiudi(testo, chiave) {
  const compresso = await passa(enc.encode(testo), new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrato = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: FIRMA }, chiave, compresso));
  const tutto = new Uint8Array(FIRMA.length + iv.length + cifrato.length);
  tutto.set(FIRMA, 0); tutto.set(iv, 4); tutto.set(cifrato, 16);
  return tutto;
}

export async function apri(byte, chiave) {
  const b = new Uint8Array(byte);
  if (b.length < 32 || FIRMA.some((x, i) => b[i] !== x)) throw new Error('Il backup scaricato non è leggibile.');
  let compresso;
  try {
    compresso = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(4, 16), additionalData: FIRMA }, chiave, b.slice(16));
  } catch { throw new Error('Il backup scaricato è rovinato: prova con un altro giorno.'); }
  return new TextDecoder().decode(await passa(compresso, new DecompressionStream('gzip')));
}

const impronta = async (testo) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(testo)))].map((x) => x.toString(16).padStart(2, '0')).join('');

// ------------------------------------------------------------ servizio
async function chiama(percorso, opzioni) {
  const r = await fetch(INDIRIZZO_SERVIZIO.replace(/\/$/, '') + percorso, { method: 'POST', ...opzioni });
  if (r.ok) return r;
  const { errore } = await r.json().catch(() => ({}));
  throw Object.assign(new Error(errore || `servizio ${r.status}`), { stato: r.status });
}
const json = (dati) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dati) });

// backup presenti, dal più recente: [{ slot, giorno, quando, byte }]
export async function elenco(archivio) {
  return (await (await chiama('/backup/elenco', json({ archivio }))).json()).backup;
}

export async function scarica(chiavi, slot) {
  const r = await chiama('/backup/leggi', json({ archivio: chiavi.archivio, slot }));
  const dati = JSON.parse(await apri(await r.arrayBuffer(), chiavi.chiave));
  if (dati?.app !== 'agente-folletto' || !Array.isArray(dati.contatti)) throw new Error('Il backup scaricato non è leggibile.');
  return dati;
}

// ------------------------------------------------------------ stato sul telefono
// meta 'backupCloud': { archivio, chiave (non estraibile), attivato, riuscito, impronta, errore }
export const leggiStato = () => db.leggiMeta('backupCloud', null);
const scriviStato = (s) => db.scriviMeta('backupCloud', s);

export async function accendi(chiavi, adesso = Date.now()) {
  const prima = await leggiStato();
  await scriviStato({ archivio: chiavi.archivio, chiave: chiavi.chiave, attivato: adesso, riuscito: null, impronta: null, errore: null });
  // password cambiata: i backup chiusi con quella vecchia si tolgono solo dopo che il primo nuovo è arrivato
  if (prima?.riuscito && prima.archivio !== chiavi.archivio) await db.scriviMeta('backupVecchio', prima.archivio);
}

export const daAvvisare = (s, adesso = Date.now()) => !!s && adesso - (s.riuscito ?? s.attivato) > VECCHIO_MS;

let inCorso = null;
let ultimoTentativo = 0;

// Fa il backup se serve. Restituisce 'spento' | 'presto' | 'vuoto' | 'uguale' | 'senza-rete' | 'errore' | 'fatto'
export function faiBackup({ subito = false, adesso = Date.now() } = {}) {
  inCorso ??= esegui(subito, adesso).finally(() => { inCorso = null; });
  return inCorso;
}

async function esegui(subito, adesso) {
  if (!configurato()) return 'spento';
  const s = await leggiStato();
  if (!s) return 'spento';
  if (!subito && (adesso - (s.riuscito ?? 0) < OGNI_MS || adesso - ultimoTentativo < RIPROVA_MS)) return 'presto';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'senza-rete';
  ultimoTentativo = adesso;
  const dati = await db.esporta();
  // un'app vuota non deve mai prendere il posto di un backup buono
  if (!dati.contatti.length) return 'vuoto';
  const { esportato, ...contenuto } = dati;
  const imp = await impronta(JSON.stringify(contenuto));
  if (!subito && imp === s.impronta) return 'uguale';
  try {
    const d = new Date(adesso);
    const giorno = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await chiama('/backup/salva', {
      headers: { 'Content-Type': 'application/octet-stream', 'X-Archivio': s.archivio, 'X-Giorno': giorno },
      body: await chiudi(JSON.stringify(dati), s.chiave),
    });
  } catch (e) {
    const ora = await leggiStato();
    if (ora?.archivio === s.archivio) await scriviStato({ ...ora, errore: { quando: adesso, stato: e.stato ?? 0 } });
    return 'errore';
  }
  await scriviStato({ ...s, riuscito: adesso, impronta: imp, errore: null });
  const vecchio = await db.leggiMeta('backupVecchio', null);
  if (vecchio && vecchio !== s.archivio) {
    try { await chiama('/backup/elimina', json({ archivio: vecchio })); await db.togli('meta', 'backupVecchio'); } catch { /* al prossimo backup */ }
  }
  return 'fatto';
}
