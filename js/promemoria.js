// Promemoria da far suonare sul telefono (notifiche vere, schermata di blocco). Funzioni pure.
//
// Per ogni promemoria al servizio Cloudflare arrivano SOLO: un codice casuale, il tipo e l'ora.
// Il codice di un appuntamento è l'id casuale del contatto: il servizio non sa chi è né dove abita.
// Il testo della notifica (cognome, via, ora) lo scrive il telefono quando arriva il segnale.
//
// Per aggiungere una notifica nuova (Step 2: ripassi del giorno, riordini…) basta aggiungere
// qui un tipo di promemoria e il suo testo in testo-notifica.js: il servizio Cloudflare non cambia.

export const ANTICIPO_MINUTI = 30; // appuntamento alle 15:00 → avviso alle 14:30 (scelta del 21/12, da confermare con Dani)
export const ORA_FRASI = '19:30'; // promemoria serale delle frasi da mandare a Simona
export const GIORNI_AVANTI = 30; // promemoria oltre questo orizzonte arrivano con le sincronizzazioni dei giorni dopo
export const MAX_PROMEMORIA = 250;
const MARGINE_MS = 60 * 1000; // un promemoria che scade entro un minuto non si manda più: il servizio non farebbe in tempo

const pad = (n) => String(n).padStart(2, '0');
export const giornoLocale = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// "2026-12-21" + "15:00" → istante (ora del telefono)
export function istante(data, ora) {
  const [y, m, g] = data.split('-').map(Number);
  const [h, mi] = ora.split(':').map(Number);
  return new Date(y, m - 1, g, h, mi).getTime();
}

const TIPO = { appuntamento: 'appuntamento', ripassare: 'ripasso' };

// Ora in cui deve suonare il promemoria di un contatto (null se non ne ha uno).
export function quandoAvvisare(c, anticipo = ANTICIPO_MINUTI) {
  if (!TIPO[c?.esito] || !c.data || !c.ora || c.daFissare) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.data) || !/^\d{1,2}:\d{2}$/.test(c.ora)) return null;
  return istante(c.data, c.ora) - anticipo * 60 * 1000;
}

export function promemoriaDaProgrammare(contatti, frasiDaMandare, adesso = new Date(), anticipo = ANTICIPO_MINUTI) {
  const ora = adesso.getTime();
  const limite = ora + GIORNI_AVANTI * 24 * 3600 * 1000;
  const lista = [];
  for (const c of contatti) {
    const q = quandoAvvisare(c, anticipo);
    if (q == null || q <= ora + MARGINE_MS || q > limite) continue;
    lista.push({ codice: c.id, tipo: TIPO[c.esito], quando: q });
  }
  if (frasiDaMandare > 0) {
    let giorno = giornoLocale(adesso);
    let q = istante(giorno, ORA_FRASI);
    if (q <= ora + MARGINE_MS) { // passate le 19:30 con frasi ancora da mandare: domani sera
      const domani = new Date(adesso.getFullYear(), adesso.getMonth(), adesso.getDate() + 1);
      giorno = giornoLocale(domani);
      q = istante(giorno, ORA_FRASI);
    }
    lista.push({ codice: `frasi-${giorno}`, tipo: 'frasi', quando: q });
  }
  lista.sort((a, b) => a.quando - b.quando || a.codice.localeCompare(b.codice));
  return lista.slice(0, MAX_PROMEMORIA);
}
