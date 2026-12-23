import test from 'node:test';
import assert from 'node:assert/strict';
import { raggruppaPerVia, chiaveVia } from '../js/raggruppa.js';

test('raggruppa per paese e via; via più recente prima; dentro la via l\'ultimo campanello in alto', () => {
  const c = [
    { id: 'a', comune: 'Carpaneto', via: 'Via Roma', civico: '12', esito: 'assente', confermato: true, creato: '2026-11-26T10:00' },
    { id: 'b', comune: 'Carpaneto', via: 'Via Roma', civico: '3', esito: 'appuntamento', confermato: true, creato: '2026-11-26T10:05' },
    { id: 'c', comune: 'Carpaneto', via: 'Via Roma', civico: '12A', esito: 'ripassare', confermato: false, creato: '2026-11-26T10:06' },
    { id: 'd', comune: 'Carpaneto', via: 'Via Alfieri', civico: null, esito: 'assente', confermato: true, creato: '2026-11-26T11:00' },
    { id: 'e', comune: 'Santo Stefano', via: 'Via Roma', civico: '1', esito: 'assente', confermato: true, creato: '2026-11-26T09:00' },
  ];
  const g = raggruppaPerVia(c);
  assert.deepEqual(g.map((x) => `${x.comune}/${x.via}`), ['Carpaneto/Via Alfieri', 'Carpaneto/Via Roma', 'Santo Stefano/Via Roma']);
  assert.deepEqual(g[1].righe.map((r) => r.contatto.id), ['c', 'b', 'a']);
  assert.deepEqual(g[1].conteggi, { citofoni: 3, appuntamenti: 1, ripassi: 1, daConfermare: 1 });
  assert.equal(g[1].chiave, chiaveVia('Carpaneto', 'Via Roma'));
});

test('un condominio senza cognomi crea comunque la sua tendina (caso di Dani 27/11)', () => {
  const condomini = [{ id: 'p1', comune: null, via: null, civico: '30', campanelli: 12, creato: '2026-11-27T09:00' }];
  const g = raggruppaPerVia([], condomini);
  assert.equal(g.length, 1);
  assert.equal(g[0].via, null);
  assert.deepEqual(g[0].condomini.map((p) => p.id), ['p1']);
  assert.equal(g[0].conteggi.citofoni, 0);
});

test('ultimo campanello in alto; ogni condominio resta un blocco con i suoi cognomi (richieste di Dani 27/11)', () => {
  const condomini = [
    { id: 'B', comune: 'Piacenza', via: 'Via X', civico: '6B', campanelli: 12, creato: '2026-11-27T10:30' },
    { id: 'A', comune: 'Piacenza', via: 'Via X', civico: '6A', campanelli: 12, creato: '2026-11-27T10:00' },
  ];
  const c = (id, civico, condominioId, creato) => ({ id, comune: 'Piacenza', via: 'Via X', civico, condominioId, creato, esito: 'assente', confermato: true });
  const contatti = [
    c('Boselli', '6B', 'B', '2026-11-27T10:31'),
    c('SantAngelo', '6A', 'A', '2026-11-27T10:01'),
    c('Casa4', '4', null, '2026-11-27T09:50'),
    c('Fralli', '6A', 'A', '2026-11-27T10:20'),
    c('Pedrini', '6A', 'A', '2026-11-27T10:02'),
    c('Rugani', '6B', 'B', '2026-11-27T10:32'),
    c('Casa8', '8', null, '2026-11-27T10:40'),
  ];
  const [g] = raggruppaPerVia(contatti, condomini);
  const ordine = g.righe.flatMap((r) => (r.tipo === 'condominio' ? [`[${r.posizione.civico}]`, ...r.contatti.map((x) => x.id)] : [r.contatto.id]));
  assert.deepEqual(ordine, ['Casa8', '[6B]', 'Rugani', 'Boselli', '[6A]', 'Fralli', 'Pedrini', 'SantAngelo', 'Casa4']);
});

import { giorniRecenti } from '../js/raggruppa.js';

test('giorni precedenti (Dani 28/11, 04/12): oggi per primo, poi gli ultimi 7 giorni lavorati dal più recente', () => {
  const giorni = ['2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'];
  const contatti = giorni.map((g) => ({ giorno: g }));
  const r = giorniRecenti(contatti, [{ giorno: '2026-11-27' }], '2026-11-28');
  assert.deepEqual(r, ['2026-11-28', '2026-11-27', '2026-11-26', '2026-11-25', '2026-11-24', '2026-11-23', '2026-11-21', '2026-11-20']);
});

test('giorni precedenti: la domenica senza lavoro non occupa posto; conta anche un giorno con soli condomini', () => {
  const r = giorniRecenti([{ giorno: '2026-11-28' }], [{ giorno: '2026-11-27' }], '2026-11-30');
  assert.deepEqual(r, ['2026-11-30', '2026-11-28', '2026-11-27']);
});

test('giorni precedenti: nessun dato vecchio → solo oggi (niente tasti)', () => {
  assert.deepEqual(giorniRecenti([{ giorno: '2026-11-28' }], [], '2026-11-28'), ['2026-11-28']);
});

import { appuntamentiDelGiorno } from '../js/agenda.js';

test('appuntamenti del giorno (Dani 04/12): quelli fissati per quel giorno, dettati in qualunque giorno, in ordine di ora', () => {
  const contatti = [
    { id: 'a', giorno: '2026-11-30', esito: 'appuntamento', data: '2026-12-03', ora: '17:00' },
    { id: 'b', giorno: '2026-12-03', esito: 'ripassare', data: '2026-12-03', ora: '10:00' },
    { id: 'c', giorno: '2026-12-01', esito: 'ripassare', data: '2026-12-03', ora: null },
    { id: 'd', giorno: '2026-12-01', esito: 'appuntamento', data: '2026-12-03', ora: null, daFissare: true },
    { id: 'e', giorno: '2026-12-03', esito: 'assente', data: null },
    { id: 'f', giorno: '2026-12-01', esito: 'appuntamento', data: '2026-12-04', ora: '09:00' },
  ];
  assert.deepEqual(appuntamentiDelGiorno(contatti, '2026-12-03').map((c) => c.id), ['b', 'a', 'c']);
  assert.deepEqual(appuntamentiDelGiorno(contatti, '2026-12-05'), []);
});

// ---------------------------------------------------------------- filtri per tipo (Dani 04/12)
import { filtraGruppi, toccaFiltro, FILTRI } from '../js/raggruppa.js';

const cF = (id, via, esito, extra = {}) => ({ id, comune: 'Stradella', via, esito, civico: id, creato: `2026-12-21T10:0${id}`, giorno: '2026-12-21', ...extra });

test('filtri: "Appuntamenti" tiene solo gli appuntamenti; le vie senza appuntamenti spariscono', () => {
  const gruppi = raggruppaPerVia([cF('1', 'Via Po', 'assente'), cF('2', 'Via Po', 'appuntamento'), cF('3', 'Via Roma', 'assente')]);
  const f = filtraGruppi(gruppi, 'appuntamento');
  assert.deepEqual(f.map((g) => g.via), ['Via Po']);
  assert.deepEqual(f[0].righe.map((r) => r.contatto.id), ['2']);
});

test('filtri: "Tutti" (o nessun filtro) non tocca niente', () => {
  const gruppi = raggruppaPerVia([cF('1', 'Via Po', 'assente'), cF('2', 'Via Po', 'appuntamento')]);
  assert.equal(filtraGruppi(gruppi, 'tutti'), gruppi);
  assert.equal(filtraGruppi(gruppi, null), gruppi);
  assert.deepEqual(FILTRI, ['tutti', 'assente', 'non_interessato', 'appuntamento', 'ripassare']);
});

test('filtri: nel condominio restano solo i cognomi del tipo scelto', () => {
  const condo = { id: 'k', comune: 'Stradella', via: 'Via Po', civico: '30', sottotipo: 'condominio', campanelli: 10, creato: '2026-12-21T09:00' };
  const gruppi = raggruppaPerVia([cF('1', 'Via Po', 'ripassare', { condominioId: 'k' }), cF('2', 'Via Po', 'assente', { condominioId: 'k' })], [condo]);
  const f = filtraGruppi(gruppi, 'ripassare');
  assert.equal(f[0].righe.length, 1);
  assert.equal(f[0].righe[0].tipo, 'condominio');
  assert.deepEqual(f[0].righe[0].contatti.map((c) => c.id), ['1']);
});

test('filtri: "Assenti" mostra anche il condominio con campanelli senza esito dettato', () => {
  const condo = { id: 'k', comune: 'Stradella', via: 'Via Po', civico: '30', sottotipo: 'condominio', campanelli: 10, creato: '2026-12-21T09:00' };
  const gruppi = raggruppaPerVia([cF('1', 'Via Po', 'non_interessato', { condominioId: 'k' })], [condo]);
  assert.equal(filtraGruppi(gruppi, 'assente', () => 9).length, 1, '9 campanelli senza esito = assenti');
  assert.equal(filtraGruppi(gruppi, 'assente', () => 0).length, 0);
});

test('filtri: Assenti + Ripassi insieme, nell\'ordine della via (Dani 22/12)', () => {
  const gruppi = raggruppaPerVia([cF('1', 'Via Po', 'assente'), cF('2', 'Via Po', 'non_interessato'), cF('3', 'Via Po', 'ripassare'), cF('4', 'Via Roma', 'appuntamento')]);
  const f = filtraGruppi(gruppi, ['assente', 'ripassare']);
  assert.deepEqual(f.map((g) => g.via), ['Via Po']);
  assert.deepEqual(f[0].righe.map((r) => r.contatto.id), ['3', '1']);
  assert.equal(filtraGruppi(gruppi, []), gruppi);
});

test('filtri: ogni tocco aggiunge o toglie; "Tutti", nessuno o tutti e quattro = lista intera', () => {
  assert.deepEqual(toccaFiltro([], 'ripassare'), ['ripassare']);
  assert.deepEqual(toccaFiltro(['ripassare'], 'assente'), ['assente', 'ripassare']);
  assert.deepEqual(toccaFiltro(['assente', 'ripassare'], 'assente'), ['ripassare']);
  assert.deepEqual(toccaFiltro(['ripassare'], 'ripassare'), []);
  assert.deepEqual(toccaFiltro(['assente', 'ripassare'], 'tutti'), []);
  assert.deepEqual(toccaFiltro(['assente', 'non_interessato', 'ripassare'], 'appuntamento'), []);
});
