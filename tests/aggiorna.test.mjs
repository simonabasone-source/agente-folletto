import test from 'node:test';
import assert from 'node:assert/strict';
import { candidati, applica, correggiCivico, civicoDalNome, soloCivico } from '../js/aggiorna.js';
import { analizza } from '../js/parser/index.js';

const now = new Date('2026-11-27T11:00:00');
const G = '2026-11-27';
const leggi = (t, ctx) => analizza(t, { now, ctx, correzioni: [] }).items[0];
const c = (id, identificativo, civico, extra = {}) => ({
  id, giorno: G, via: 'Via Roma', identificativo, civico, esito: 'assente', note: '', testoOriginale: `${identificativo} assente`,
  creato: '2026-11-27T10:30:00.000Z', letto: { identificativo, esito: 'assente' }, ...extra,
});

test('stesso cognome e stesso civico: è lui (frase di Dani: «Civico 12 Bisotti appuntamento sabato alle 10»)', () => {
  const lista = [c('a', 'Bisotti', '12'), c('b', 'Rossi', '12')];
  const it = leggi('Civico 12 Bisotti appuntamento sabato alle 10', { via: 'Via Roma', civico: '14' });
  assert.deepEqual(candidati(lista, it, G).map((x) => x.id), ['a']);
});

test('stesso cognome a civici diversi: non si confondono', () => {
  const lista = [c('a', 'Bisotti', '12'), c('b', 'Bisotti', '20')];
  const it = leggi('Civico 20 Bisotti non interessato', { via: 'Via Roma' });
  assert.deepEqual(candidati(lista, it, G).map((x) => x.id), ['b']);
});

test('civico non detto: vale il civico in cui si trova', () => {
  const lista = [c('a', 'Bisotti', '12'), c('b', 'Bisotti', '20')];
  assert.deepEqual(candidati(lista, leggi('Bisotti non interessato', { via: 'Via Roma', civico: '12' }), G).map((x) => x.id), ['a']);
  assert.deepEqual(candidati(lista, leggi('Bisotti non interessato', { via: 'Via Roma', civico: '30' }), G), []);
});

test('nessun civico da nessuna parte: due Bisotti senza civico → due candidati (l\'app chiede)', () => {
  const lista = [c('a', 'Bisotti', null), c('b', 'Bisotti', null)];
  assert.equal(candidati(lista, leggi('Bisotti non interessato', { via: 'Via Roma' }), G).length, 2);
});

test('solo i contatti di oggi, cognome senza maiuscole/spazi in più', () => {
  const lista = [c('a', 'Boselli Terret', '3', { giorno: '2026-11-26' }), c('b', 'boselli  terret', '3')];
  assert.deepEqual(candidati(lista, leggi('Civico 3 Boselli terret non interessato', { via: 'Via Roma' }), G).map((x) => x.id), ['b']);
});

test('aggiornamento: nuovo esito, giorno e ora; la frase vecchia resta; nessun doppione', () => {
  const v = c('a', 'Bisotti', '12', { note: 'cane', concorrente: 'Dyson' });
  const it = leggi('Civico 12 Bisotti appuntamento sabato alle 10', { via: 'Via Roma' });
  const n = applica(v, it, now);
  assert.equal(n.id, 'a');
  assert.equal(n.esito, 'appuntamento');
  assert.equal(n.data, '2026-11-28');
  assert.equal(n.ora, '10:00');
  assert.equal(n.concorrente, 'Dyson');
  assert.equal(n.note, 'cane');
  assert.equal(n.testoOriginale, 'Civico 12 Bisotti appuntamento sabato alle 10');
  assert.deepEqual(n.testiPrecedenti.map((x) => x.testo), ['Bisotti assente']);
  assert.equal(n.confermato, false); // appuntamento: scheda di conferma come sempre
  assert.equal(v.esito, 'assente'); // il vecchio non viene toccato (serve per Annulla)
});

test('aggiornamento a non interessato: salvato senza scheda; il cognome letto la prima volta resta', () => {
  const v = c('a', 'Daghetti', '5', { letto: { identificativo: 'Da Getty', esito: 'assente' } });
  const n = applica(v, leggi('Civico 5 Daghetti non interessato', {}), now);
  assert.equal(n.esito, 'non_interessato');
  assert.equal(n.confermato, true);
  assert.equal(n.letto.identificativo, 'Da Getty');
  assert.equal(n.letto.esito, 'non_interessato');
});

test('stesso civico in un\'altra via: NON è lui (Dani 01/12: «Civico 3 assente» in Via Sicilia aggiornava il Civico 3 di Via Po)', () => {
  const lista = [
    c('po', 'Civico 3', '3', { comune: 'Stradella', via: 'Via Po' }),
    c('sard', 'Civico 3', '3', { comune: 'Stradella', via: 'Via Sardegna' }),
  ];
  const it = leggi('Civico 3 assente', { comune: 'Stradella', via: 'Via Sicilia' });
  assert.deepEqual(candidati(lista, it, G), []);
  const it2 = leggi('Civico 3 non interessato', { comune: 'Stradella', via: 'Via Po' });
  assert.deepEqual(candidati(lista, it2, G).map((x) => x.id), ['po']);
  // stessa via in un altro paese: non è lui
  const it3 = leggi('Civico 3 non interessato', { comune: 'Broni', via: 'Via Po' });
  assert.deepEqual(candidati(lista, it3, G), []);
});

test('ridettare solo il cognome non cancella un appuntamento (assente sottinteso, Dani 01/12)', () => {
  const vecchio = c('a', 'Lettieri Libri', '14', { esito: 'appuntamento', data: '2026-12-03', ora: '17:00', daFissare: false,
    letto: { identificativo: 'Lettieri Libri', esito: 'appuntamento', data: '2026-12-03', ora: '17:00' } });
  const it = leggi('Civico 14 lettieri libri', { via: 'Via Roma' });
  assert.deepEqual(candidati([vecchio], it, G).map((x) => x.id), ['a']);
  const n = applica(vecchio, it, now);
  assert.equal(n.esito, 'appuntamento');
  assert.equal(n.data, '2026-12-03');
  assert.equal(n.ora, '17:00');
  assert.equal(n.letto.esito, 'appuntamento');
  // con un esito detto, invece, si aggiorna come sempre
  const m = applica(vecchio, leggi('Civico 14 lettieri libri non interessato', { via: 'Via Roma' }), now);
  assert.equal(m.esito, 'non_interessato');
});

// ---------- civico corretto a mano dalla scheda (Dani 02/12) ----------
test('civico sbagliato si corregge: Rossi 12 → Rossi 14, il cognome non cambia', () => {
  const n = correggiCivico(c('a', 'Rossi', '12'), '14');
  assert.equal(n.civico, '14');
  assert.equal(n.identificativo, 'Rossi');
});

test('contatto segnato solo col civico: cambia anche il nome ("Civico 12" → "Civico 14")', () => {
  const n = correggiCivico(c('a', 'Civico 12', '12'), '14');
  assert.equal(n.civico, '14');
  assert.equal(n.identificativo, 'Civico 14');
});

test('civico scritto come lo detta il parser: "4 b" → "4B"; vuoto = nessun civico', () => {
  assert.equal(correggiCivico(c('a', 'Rossi', '4'), '4 b').civico, '4B');
  assert.equal(correggiCivico(c('a', 'Rossi', '4'), '  ').civico, null);
  const uguale = c('a', 'Rossi', '4B');
  assert.deepEqual(correggiCivico(uguale, '4b'), uguale, 'stesso civico: niente cambia');
});

test('nel condominio: civico diverso → esce dal condominio; stesso civico → resta', () => {
  const dentro = c('a', 'Rossi', '30', { condominioId: 'cond-30' });
  assert.equal(correggiCivico(dentro, '32', '30').condominioId, null);
  assert.equal(correggiCivico({ ...dentro, civico: '3' }, '30', '30').condominioId, 'cond-30');
});

test('"Civico 14" scritto nel nome vale come civico', () => {
  assert.equal(civicoDalNome('Civico 14'), '14');
  assert.equal(civicoDalNome('civico 4 b'), '4B');
  assert.equal(civicoDalNome('Rossi'), null);
  assert.equal(civicoDalNome('Civico 14 Rossi'), null);
});

test('dopo la correzione l\'aggiornamento a voce lo ritrova col civico giusto', () => {
  const n = correggiCivico(c('a', 'Rossi', '12'), '14');
  assert.deepEqual(candidati([n], leggi('Civico 14 Rossi non interessato', { via: 'Via Roma' }), G).map((x) => x.id), ['a']);
  assert.deepEqual(candidati([n], leggi('Civico 12 Rossi non interessato', { via: 'Via Roma' }), G), []);
});

// Dani 03/12: "Civico 6" non è un cognome → nella lista e nella scheda il cognome si vede vuoto
test('soloCivico: riconosce i contatti segnati solo col civico', () => {
  assert.equal(soloCivico(leggi('Civico 6 assente')), true);
  assert.equal(soloCivico(c('a', 'Civico 6', '6')), true);
  assert.equal(soloCivico(c('a', 'Civico 4B', '4B')), true);
  assert.equal(soloCivico(c('a', 'Rossi', '6')), false);
  assert.equal(soloCivico(c('a', 'Civico 6', '8')), false);
  assert.equal(soloCivico(c('a', 'Civico 6', null)), false);
  assert.equal(soloCivico(null), false);
});
