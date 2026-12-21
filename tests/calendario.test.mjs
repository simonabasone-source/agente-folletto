// Calendario del mese in Agenda (js/calendario.js), richiesta di Simona del 21/12.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grigliaMese, spostaMese, eventiDelGiorno, segniDelMese, NOMI_MESI } from '../js/calendario.js';

test('griglia: settimane dal lunedì; dicembre 2026 inizia di martedì', () => {
  const g = grigliaMese('2026-12');
  assert.deepEqual(g[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(g.at(-1).filter(Boolean).at(-1), '2026-12-31');
  assert.ok(g.every((s) => s.length === 7));
});

test('griglia: febbraio 2027 ha 28 giorni, febbraio 2028 ne ha 29', () => {
  assert.equal(grigliaMese('2027-02').flat().filter(Boolean).length, 28);
  assert.equal(grigliaMese('2028-02').flat().filter(Boolean).length, 29);
});

test('mesi avanti e indietro, anche a cavallo dell\'anno', () => {
  assert.equal(spostaMese('2026-12', 1), '2027-01');
  assert.equal(spostaMese('2026-12', -12), '2025-12');
  assert.equal(spostaMese('2027-01', 6), '2027-07');
  assert.equal(NOMI_MESI[11], 'Dicembre');
});

const app = (id, data, ora, extra = {}) => ({ id, esito: 'appuntamento', data, ora, confermato: true, giorno: '2026-12-10', ...extra });

test('segni del mese: appuntamenti, ripassi, richiami, vendite, citofoni', () => {
  const contatti = [
    app('a', '2026-12-21', '15:00', { esitoApp: { risultato: 'venduto' } }),
    app('b', '2026-12-21', '18:00'),
    { id: 'r', esito: 'ripassare', data: '2026-12-22', ora: null, giorno: '2026-12-21' },
    app('c', '2026-12-05', '10:00', { esitoApp: { risultato: 'non_momento' }, richiamo: { data: '2027-06-05', dopoDimostrazione: true } }),
    { id: 'x', esito: 'assente', giorno: '2026-12-21' },
    app('d', null, null, { daFissare: true }),
  ];
  const s = segniDelMese(contatti, [], '2026-12');
  assert.deepEqual(s['2026-12-21'], { app: 2, rip: 0, ric: 0, venduti: 1, citofoni: 2 }, 'r e x dettati il 21 = 2 citofoni');
  assert.deepEqual(s['2026-12-22'], { app: 0, rip: 1, ric: 0, venduti: 0, citofoni: 0 });
  assert.equal(s['2026-12-10'].citofoni, 4, 'a, b, c, d dettati il 10');
  assert.equal(segniDelMese(contatti, [], '2027-06')['2027-06-05'].ric, 1, 'il richiamo a 6 mesi si vede a giugno');
});

test('un giorno: appuntamenti in ordine di ora con il loro esito, ripassi, richiami, citofoni', () => {
  const contatti = [app('b', '2026-12-21', '18:00'), app('a', '2026-12-21', '15:00', { esitoApp: { risultato: 'venduto' } }),
    { id: 'r', esito: 'ripassare', data: '2026-12-21', ora: '11:00', giorno: '2026-12-20' }];
  const e = eventiDelGiorno(contatti, [], '2026-12-21');
  assert.deepEqual(e.appuntamenti.map((c) => c.id), ['a', 'b']);
  assert.equal(e.appuntamenti[0].esitoApp.risultato, 'venduto');
  assert.deepEqual(e.ripassi.map((c) => c.id), ['r']);
  assert.equal(e.citofoni, 0);
});
