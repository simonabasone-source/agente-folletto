// Errori dell'app (Simona 01/12): se qualcosa si rompe Dani deve saperlo subito,
// la frase dettata non si perde e l'errore arriva a Simona per correggerlo.
// Gli errori si salvano nel "meta" del database (nessun cambio di struttura).
import { dataBreve, isoTime, isoDate } from './parser/dates.js';

export const MAX_ERRORI = 30; // si tengono gli ultimi 30: bastano per capire, non riempiono il telefono

// Messaggi per Dani: semplici, dicono cosa fare.
export const AVVISO_NON_SALVATO = 'Non sono riuscito a salvare questo citofono. La frase è ancora nel campo: tocca Invia per riprovare. Se non va, segnalo sul foglio.';
export const AVVISO_SALVATO_MA = 'Il citofono è salvato, ma la schermata non si è aggiornata bene. Se non lo vedi in lista, chiudi e riapri l\'app (non ridettarlo).';
export const AVVISO_GENERICO = 'Qualcosa non ha funzionato. L\'errore è annotato: mandalo a Simona da Menu.';

export const AVVISO_NOTIFICHE_TELEFONO = 'La rete c\'è, ma il telefono non riesce ad attivare le notifiche. Spegni e riaccendi il telefono e riprova. Se non va, manda l\'errore a Simona da Menu.';
export const AVVISO_NOTIFICHE_SERVIZIO = 'Il servizio delle notifiche non risponde. Riprova tra qualche minuto. Se non va, manda l\'errore a Simona da Menu.';

export function nuovoErrore({ dove, errore, frase = '', versione = '', quando = new Date() }) {
  const e = errore ?? {};
  return {
    id: `${quando.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    quando: quando.toISOString(),
    giorno: isoDate(quando),
    dove: String(dove ?? ''),
    messaggio: String(e.message ?? e ?? 'errore sconosciuto').slice(0, 300),
    dettaglio: String(e.stack ?? '').split('\n').slice(0, 4).join(' | ').slice(0, 500),
    frase: String(frase ?? '').slice(0, 500),
    versione: String(versione ?? ''),
    inviato: false,
  };
}

// aggiunge un errore in fondo e tiene solo gli ultimi MAX_ERRORI
export function aggiungi(lista, err, max = MAX_ERRORI) {
  return [...(lista ?? []), err].slice(-max);
}

export const daMandare = (lista) => (lista ?? []).filter((e) => !e.inviato);

function blocco(e, n) {
  const righe = [`${n}) ${dataBreve(e.giorno)} ${isoTime(new Date(e.quando))} · ${e.dove} · versione ${e.versione}`];
  if (e.frase) righe.push(`   Frase: «${e.frase}»`);
  righe.push(`   Errore: ${e.messaggio}`);
  if (e.dettaglio) righe.push(`   Dove: ${e.dettaglio}`);
  return righe.join('\n');
}

// Un messaggio solo, sotto il limite di WhatsApp (vedi segnalazioni.js): ci stanno gli errori
// che entrano; gli altri restano da mandare e si mandano con un altro tocco.
export function messaggioErrori(lista, max = 3000) {
  const inclusi = [];
  let testo = '';
  for (const e of lista) {
    const prova = [`Errori dell'app Folletto (${inclusi.length + 1} di ${lista.length})`, '',
      ...[...inclusi, e].map((x, i) => blocco(x, i + 1) + '\n')].join('\n').trim();
    if (inclusi.length && prova.length > max) break;
    inclusi.push(e);
    testo = prova.slice(0, max);
  }
  return { testo, inclusi };
}
