// Calendario del mese in Agenda (Simona 21/12: "un vero e proprio calendario con i giorni effettivi").
// Funzioni pure: la griglia del mese e cosa c'è in ogni giorno. Niente si cancella: si sceglie solo cosa mostrare.

import { statistiche } from './stats.js';

export const NOMI_MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
export const INIZIALI = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, g) => `${y}-${pad(m + 1)}-${pad(g)}`;

// "2026-12" ± n mesi
export function spostaMese(mese, n) {
  const [y, m] = mese.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// Settimane del mese, dal lunedì. Le caselle fuori dal mese sono null.
export function grigliaMese(mese) {
  const [y, m] = mese.split('-').map(Number);
  const primo = new Date(y, m - 1, 1);
  const giorni = new Date(y, m, 0).getDate();
  const vuoteInizio = (primo.getDay() + 6) % 7; // lunedì = 0
  const caselle = [...Array(vuoteInizio).fill(null), ...Array.from({ length: giorni }, (_, i) => iso(y, m - 1, i + 1))];
  while (caselle.length % 7) caselle.push(null);
  const settimane = [];
  for (let i = 0; i < caselle.length; i += 7) settimane.push(caselle.slice(i, i + 7));
  return settimane;
}

const conData = (c) => c.esito === 'appuntamento' || c.esito === 'ripassare';

// Cosa c'è in un giorno: appuntamenti e ripassi fissati per quel giorno (con il loro esito),
// richiami di quel giorno, e i citofoni suonati quel giorno.
export function eventiDelGiorno(contatti, posizioni, giorno) {
  const fissati = contatti
    .filter((c) => conData(c) && !c.daFissare && c.data === giorno)
    .sort((a, b) => (a.ora ?? '99:99').localeCompare(b.ora ?? '99:99'));
  return {
    appuntamenti: fissati.filter((c) => c.esito === 'appuntamento'),
    ripassi: fissati.filter((c) => c.esito === 'ripassare'),
    richiami: contatti.filter((c) => c.richiamo?.data === giorno),
    citofoni: statistiche(posizioni, contatti, giorno).campanelli,
  };
}

// Segni da disegnare nelle caselle di un mese: { 'AAAA-MM-GG': {app, rip, ric, venduti, citofoni} }
export function segniDelMese(contatti, posizioni, mese) {
  const segni = {};
  const prendi = (g) => (segni[g] ??= { app: 0, rip: 0, ric: 0, venduti: 0, citofoni: 0 });
  const nelMese = (g) => typeof g === 'string' && g.startsWith(mese);
  for (const c of contatti) {
    if (conData(c) && !c.daFissare && nelMese(c.data)) {
      const s = prendi(c.data);
      if (c.esito === 'appuntamento') s.app++; else s.rip++;
      if (c.esitoApp?.risultato === 'venduto') s.venduti++;
    }
    if (nelMese(c.richiamo?.data)) prendi(c.richiamo.data).ric++;
  }
  const giorniLavorati = new Set([...contatti, ...posizioni].map((x) => x.giorno).filter(nelMese));
  for (const g of giorniLavorati) {
    const n = statistiche(posizioni, contatti, g).campanelli;
    if (n) prendi(g).citofoni = n;
  }
  return segni;
}
