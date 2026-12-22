// Aggiornare a voce un contatto già in lista oggi (richiesta di Dani, 27/11).
// Dani segna "assente" quando suona; se poi parla col cliente ridetta
// "Civico 12 Bisotti appuntamento sabato alle 10" e l'app aggiorna il Bisotti
// già in lista invece di crearne un doppione.
//
// Il contatto si riconosce da cognome + civico: ci possono essere cognomi
// uguali a civici diversi. Il civico è quello detto nella frase o, se non lo
// dice, quello in cui si trova. Se i candidati sono più di uno l'app chiede,
// non indovina.
// Conta anche la via (e il paese): "Civico 3 assente" in Via Sicilia NON è il
// "Civico 3" di Via Po dettato un'ora prima (Dani 01/12).

import { rifissato } from './esito.js';

const norm = (s) => (s ?? '').toString().trim().toLowerCase().replace(/\s+/g, ' ');

export function candidati(contatti, it, giorno) {
  if (!it.identificativo) return [];
  const nome = norm(it.identificativo);
  const civico = norm(it.civico);
  const via = norm(it.via);
  const comune = norm(it.comune);
  return contatti.filter((c) => c.giorno === giorno && norm(c.identificativo) === nome && norm(c.civico) === civico
    && norm(c.via) === via && norm(c.comune) === comune);
}

const CAMPI_ESITO = ['esito', 'data', 'ora', 'oraTipo', 'daFissare'];
const CAMPI_DETTAGLIO = ['pretesto', 'modello', 'concorrente', 'telefono', 'richiamo'];

// Nuova versione del contatto: esito, giorno e ora vengono dalla nuova frase;
// i dettagli già noti restano se la nuova frase non ne dice di nuovi; le note si sommano;
// le frasi dettate prima restano conservate.
export function applica(vecchio, it, now) {
  const n = structuredClone(vecchio);
  // solo cognome ridettato, senza esito: l'esito di prima resta (mai perdere un appuntamento)
  if (!it.esitoSottinteso) for (const k of CAMPI_ESITO) n[k] = it[k] ?? (k === 'daFissare' ? false : null);
  for (const k of CAMPI_DETTAGLIO) if (it[k] != null) n[k] = it[k];
  n.note = [vecchio.note, it.note].filter((x) => x && x.trim()).join(' · ');
  n.testiPrecedenti = [...(vecchio.testiPrecedenti ?? []), { testo: vecchio.testoOriginale, creato: vecchio.aggiornato ?? vecchio.creato }];
  n.testoOriginale = it.testoOriginale;
  n.aggiornato = now.toISOString();
  n.avvisi = it.avvisi ?? [];
  n.confermato = !it.daConfermare;
  // cosa ha capito l'app: esito/giorno/ora della nuova frase, ma il cognome resta quello letto la prima volta
  // (così una correzione del cognome non ancora mandata a Simona non si perde)
  n.letto = it.esitoSottinteso ? { ...(vecchio.letto ?? {}) }
    : { ...(vecchio.letto ?? {}), esito: it.esito ?? null, data: it.data ?? null, ora: it.ora ?? null, daFissare: !!it.daFissare };
  if (it.alVolo) n.alVolo = true;
  return rifissato(vecchio, n, now);
}

// Civico corretto a mano dalla scheda (Dani 02/12: "se sbaglio il civico non riesco a cambiarlo").
// - il civico si scrive come lo detta il parser: maiuscolo, senza spazi ("4 b" → "4B"); vuoto = nessun civico
// - un contatto segnato solo col civico ("Civico 12") cambia anche nome ("Civico 14")
// - se il civico nuovo non è quello del condominio, il contatto esce dal condominio e diventa casa singola
export function correggiCivico(c, civicoNuovo, civicoCondominio = null) {
  const civico = (civicoNuovo ?? '').toString().replace(/\s+/g, '').toUpperCase() || null;
  const n = { ...c };
  const vecchio = c.civico ?? null;
  if (civico === vecchio) return n;
  n.civico = civico;
  if (vecchio && norm(c.identificativo) === norm(`civico ${vecchio}`)) n.identificativo = civico ? `Civico ${civico}` : c.identificativo;
  if (c.condominioId && civicoCondominio && civico !== civicoCondominio) n.condominioId = null;
  return n;
}

// "Civico 14" scritto a mano nel nome: il numero va anche nel civico
export function civicoDalNome(nome) {
  const m = (nome ?? '').trim().match(/^civico\s*(\d{1,4}\s*[a-z]?)$/i);
  return m ? m[1].replace(/\s+/g, '').toUpperCase() : null;
}

// Contatto segnato solo col civico ("Civico 6 assente"): dentro l'app il nome resta "Civico 6"
// (serve a ritrovarlo con l'aggiornamento a voce), ma nella lista e nella scheda il cognome
// si mostra vuoto, perché il civico è già a sinistra (Dani 03/12: "civico 6 non è un cognome").
export function soloCivico(c) {
  return !!c?.civico && norm(c.identificativo) === norm(`civico ${c.civico}`);
}
