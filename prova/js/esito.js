// Step 2, primo pezzo: "Com'è andata?" dopo un appuntamento (risposte di Dani del 21/12). Funzioni pure.
//
// - dall'ora dell'appuntamento l'app lo mostra subito in "da aggiornare" (Dani 22/12: "digli di chiedermelo subito");
// - la notifica che suona resta 2 ore dopo, e solo se l'esito manca ancora: all'ora dell'appuntamento Dani è dal cliente;
// - gli appuntamenti passati senza esito restano in "Da aggiornare" finché Dani non li sistema;
// - Dani detta l'esito appena esce dalla casa del cliente: qui si capisce quale esito e fra quanto richiamare.

import { addDays } from './parser/dates.js';

export const ORE_DOPO = 2;

// Esiti dell'appuntamento. "Spostato" non è un esito: cambia giorno e ora dell'appuntamento.
export const RISULTATI = {
  venduto: 'Venduto',
  nessun_interesse: 'Nessun interesse',
  non_momento: 'Non era il momento',
  dimostrativo: 'Dimostrativo / offerta',
  non_fatto: 'Non fatto',
  altro: 'Altro', // Simona 21/12: "le persone sono strane, può succedere qualsiasi cosa" → si spiega nei dettagli
};

// Quando Dani dice solo "non era il momento", senza dire quando richiamare.
// 6 mesi: scelta di Dani (21/12), "oppure variabile in base al dialogo con il cliente" → si cambia con un tocco nella scheda.
export const RICHIAMO_BASE_MESI = 6;

// Esiti che possono avere un "quando richiamare" (Dani 22/12: anche Altro e Dimostrativo/offerta, perché spesso
// in quel momento non andavano bene il prezzo o le condizioni). Solo per "Non era il momento" il richiamo è automatico.
export const CON_RICHIAMO = ['non_momento', 'dimostrativo', 'altro'];

const istante = (data, ora) => {
  const [y, m, g] = data.split('-').map(Number);
  const [h, mi] = ora.split(':').map(Number);
  return new Date(y, m - 1, g, h, mi).getTime();
};

// Momento in cui chiedere "Com'è andata?" (null se non è un appuntamento con giorno e ora o ha già l'esito)
export function quandoChiedere(c, ore = ORE_DOPO) {
  if (c?.esito !== 'appuntamento' || !c.data || !c.ora || c.daFissare || c.esitoApp) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.data) || !/^\d{1,2}:\d{2}$/.test(c.ora)) return null;
  return istante(c.data, c.ora) + ore * 3600 * 1000;
}

// Appuntamenti già cominciati e senza esito, dal più vecchio
export function daAggiornare(contatti, adesso = new Date()) {
  const t = adesso.getTime();
  return contatti
    .filter((c) => c.confermato !== false && quandoChiedere(c, 0) != null && quandoChiedere(c, 0) <= t)
    .sort((a, b) => quandoChiedere(a, 0) - quandoChiedere(b, 0));
}

// Appuntamento con l'esito già segnato ("Non fatto", "Non era il momento"…) che viene rifissato più avanti:
// è un appuntamento nuovo, quindi l'app deve riavvisare e richiedere com'è andata. L'esito di prima resta nello storico.
export function rifissato(prima, dopo, adesso = new Date()) {
  if (!dopo.esitoApp || dopo.esito !== 'appuntamento') return dopo;
  if (prima.data === dopo.data && prima.ora === dopo.ora) return dopo;
  const quando = quandoChiedere({ ...dopo, esitoApp: null }, 0);
  if (quando == null || quando <= adesso.getTime()) return dopo; // corregge solo la data di una cosa già successa
  return {
    ...dopo,
    esitiPrecedenti: [...(dopo.esitiPrecedenti ?? []), { ...dopo.esitoApp, data: prima.data, ora: prima.ora }],
    esitoApp: null,
    richiamo: dopo.richiamo?.dopoDimostrazione ? null : dopo.richiamo,
  };
}

const NUMERI = { un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, quindici: 15, venti: 20 };

const giornoLocale = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// "tra 3 mesi" / "fra due settimane" / "tra un anno" / "tra 10 giorni" → giorno del richiamo
export function dataRichiamo(testo, adesso = new Date()) {
  const m = String(testo).toLowerCase().match(/\b(?:tra|fra)\s+(\d+|[a-z]+)\s+(giorn[oi]|settiman[ae]|mes[ei]|ann[oi])\b/);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMERI[m[1]];
  if (!n) return null;
  const oggi = giornoLocale(adesso);
  if (m[2].startsWith('giorn')) return addDays(oggi, n);
  if (m[2].startsWith('settiman')) return addDays(oggi, n * 7);
  const mesi = m[2].startsWith('mes') ? n : n * 12;
  return mesiDopo(adesso, mesi);
}

export function mesiDopo(adesso, mesi) {
  const d = new Date(adesso.getFullYear(), adesso.getMonth() + mesi, 1);
  const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(adesso.getDate(), ultimo)); // 31 gennaio + 1 mese = 28/29 febbraio, non 3 marzo
  return giornoLocale(d);
}

// Cosa ha detto Dani dopo l'appuntamento → { risultato, spostato, richiamo }
// Il testo detto resta salvato intero come motivo: qui si capisce solo l'esito.
export function analizzaEsito(testo, adesso = new Date()) {
  const t = ` ${String(testo ?? '').toLowerCase().replace(/[’']/g, "'")} `;
  const ha = (re) => re.test(t);
  let risultato = null;
  let spostato = false;
  // "comprato" no: "ha appena comprato un aspirapolvere" vuol dire che NON ha comprato il Folletto (21/12)
  // "non ho venduto" / "non venduto" non è una vendita
  if (ha(/(?<!\bnon |\bnon ho |\bniente )\bvendut[oa]\b|\bha preso il folletto\b|\b(?<!non )firmat[oa]\b|\bcontratto fatto\b|\bchiuso il contratto\b/)) risultato = 'venduto';
  else if (ha(/\b(spostat[oa]|rimandat[oa]|spostare|rimandare)\b/)) spostato = true;
  else if (ha(/\b(non c'era|non c era|non era in casa|non erano in casa|assent[ei]|annullat[oa]|disdett[oa]|non fatt[oa]|saltat[oa])\b/)) risultato = 'non_fatto';
  else if (ha(/\b(dimostrativ[oi]|offert[ae]|usato)\b/)) risultato = 'dimostrativo';
  else if (ha(/\b(non (?:era|è|e) il momento|non adesso|ci (?:pensa|pensano|vuole pensare|deve pensare)|ci pensiamo|più avanti|piu avanti|richiamar[ei]|risentir[ci]|ricontattar[ei]|(?:tra|fra) \S+ (?:giorn|settiman|mes|ann)\w*)\b/)) risultato = 'non_momento';
  else if (ha(/\b(nessun interesse|zero interesse|non interessat[oia]|non (?:gli|le|ci) interessa|non interessa|niente da fare|no grazie)\b/)) risultato = 'nessun_interesse';
  let richiamo = null;
  if (CON_RICHIAMO.includes(risultato)) richiamo = dataRichiamo(t, adesso);
  return { risultato, spostato, richiamo };
}
