// Raggruppa i contatti per paese e via (le "tendine" della schermata Giro). Funzione pura.

const numeroCivico = (c) => {
  const n = parseInt(String(c ?? ''), 10);
  return Number.isNaN(n) ? Infinity : n;
};

export const chiaveVia = (comune, via) => `${(comune ?? '').toLowerCase()}|${(via ?? '').toLowerCase()}`;

/**
 * @returns {Array<{chiave, comune, via, contatti, conteggi:{citofoni, appuntamenti, ripassi, daConfermare}}>}
 *   vie ordinate dalla più recente; dentro ogni via le righe in `righe` (ultimo campanello in alto).
 */
/**
 * Ordine delle righe dentro una via (richieste di Dani 27/11):
 * - l'ULTIMO campanello suonato in alto, il primo in fondo;
 * - ogni condominio resta un blocco: la sua riga e sotto i suoi cognomi (anche lì l'ultimo in alto);
 *   il blocco sta dove cade il suo campanello più recente.
 * @returns {Array<{tipo:'condominio', posizione, contatti} | {tipo:'contatto', contatto}>}
 */
export function righeInOrdine(contatti, condomini) {
  const ids = new Set(condomini.map((p) => p.id));
  const piuRecenteprima = (a, b) => (b.creato ?? '').localeCompare(a.creato ?? '');
  const blocchi = [
    ...condomini.map((p) => {
      const dentro = contatti.filter((c) => c.condominioId === p.id).sort(piuRecenteprima);
      const ultimo = [p.creato, ...dentro.map((c) => c.creato)].filter(Boolean).sort().pop() ?? '';
      return { tipo: 'condominio', posizione: p, contatti: dentro, creato: ultimo };
    }),
    ...contatti.filter((c) => !(c.condominioId && ids.has(c.condominioId)))
      .map((c) => ({ tipo: 'contatto', contatto: c, creato: c.creato })),
  ];
  blocchi.sort(piuRecenteprima);
  return blocchi.map(({ creato, ...b }) => b);
}

export function raggruppaPerVia(contatti, condomini = []) {
  const mappa = new Map();
  const gruppo = (x) => {
    const k = chiaveVia(x.comune, x.via);
    if (!mappa.has(k)) mappa.set(k, { chiave: k, comune: x.comune ?? null, via: x.via ?? null, contatti: [], condomini: [], ultimo: '' });
    const g = mappa.get(k);
    if ((x.creato ?? '') > g.ultimo) g.ultimo = x.creato ?? '';
    return g;
  };
  for (const c of contatti) gruppo(c).contatti.push(c);
  // i condomini compaiono come righe da toccare (per correggere i campanelli o eliminarli)
  for (const p of condomini) gruppo(p).condomini.push(p);
  const gruppi = [...mappa.values()];
  for (const g of gruppi) {
    g.contatti.sort((a, b) => (numeroCivico(a.civico) - numeroCivico(b.civico))
      || String(a.civico ?? '').localeCompare(String(b.civico ?? ''))
      || (a.creato ?? '').localeCompare(b.creato ?? ''));
    g.condomini.sort((a, b) => numeroCivico(a.civico) - numeroCivico(b.civico));
    g.righe = righeInOrdine(g.contatti, g.condomini);
    g.conteggi = {
      citofoni: g.contatti.length,
      appuntamenti: g.contatti.filter((c) => c.esito === 'appuntamento').length,
      ripassi: g.contatti.filter((c) => c.esito === 'ripassare').length,
      daConfermare: g.contatti.filter((c) => !c.confermato).length,
    };
  }
  gruppi.sort((a, b) => b.ultimo.localeCompare(a.ultimo));
  return gruppi.map(({ ultimo, ...g }) => g);
}

/**
 * Giorni di lavoro da mostrare nei tasti sopra la lista (richiesta di Dani 28/11: rivedere i giorni
 * precedenti quando ripassa dagli assenti). Oggi sempre per primo, poi gli ultimi giorni in cui ha
 * lavorato (non i giorni di calendario: domeniche e giorni liberi non occupano posto), dal più recente.
 * I dati non vengono mai cancellati: qui si sceglie solo cosa mostrare.
 */
// Dani 04/12: lavora spesso 7 giorni su 7 → Oggi + gli ultimi 7 giorni lavorati (prima 6)
export function giorniRecenti(contatti, posizioni, oggi, quanti = 8) {
  const giorni = new Set();
  for (const x of [...contatti, ...posizioni]) if (x.giorno && x.giorno < oggi) giorni.add(x.giorno);
  return [oggi, ...[...giorni].sort().reverse().slice(0, quanti - 1)];
}

// Filtri per tipo sopra la lista del Giro (richiesta di Dani 04/12: "filtri per assenti, non interessati,
// appuntamenti, ripassi"). Funzione pura: tiene solo le righe del tipo scelto; le vie senza righe spariscono.
// Un condominio resta se ha cognomi di quel tipo, o (per "assente") campanelli senza esito dettato.
// Tocco su un tasto: lo aggiunge o lo toglie. "Tutti", nessun tasto o tutti i tipi insieme = lista intera (elenco vuoto).
export function toccaFiltro(scelti, tasto) {
  if (tasto === 'tutti') return [];
  const nuovi = scelti.includes(tasto) ? scelti.filter((f) => f !== tasto) : [...scelti, tasto];
  const tipi = FILTRI.filter((f) => f !== 'tutti');
  return nuovi.length === tipi.length ? [] : tipi.filter((f) => nuovi.includes(f));
}
export const FILTRI = ['tutti', 'assente', 'non_interessato', 'appuntamento', 'ripassare'];

// `filtro` può essere un tipo solo o un elenco: Assenti + Ripassi insieme (Dani 22/12). Elenco vuoto = tutti.
export function filtraGruppi(gruppi, filtro, assentiCondominio = () => 0) {
  const scelti = [filtro ?? []].flat();
  if (!scelti.length || scelti.includes('tutti')) return gruppi;
  const giusto = (c) => scelti.includes(c.esito);
  return gruppi.map((g) => ({
    ...g,
    righe: g.righe.flatMap((r) => {
      if (r.tipo === 'contatto') return giusto(r.contatto) ? [r] : [];
      const dentro = r.contatti.filter(giusto);
      if (dentro.length || (scelti.includes('assente') && assentiCondominio(r.posizione) > 0)) return [{ ...r, contatti: dentro }];
      return [];
    }),
  })).filter((g) => g.righe.length);
}
