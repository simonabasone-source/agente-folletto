// Step 2 — "Com'è andata?" dopo un appuntamento (js/esito.js). Frasi di esempio dalle risposte di Dani del 21/12.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rifissato, analizzaEsito, dataRichiamo, daAggiornare, quandoChiedere, mesiDopo, RISULTATI, RICHIAMO_BASE_MESI, CON_RICHIAMO } from '../js/esito.js';

const lun = (h, m = 0) => new Date(2026, 11, 21, h, m);
const app = (id, data, ora, extra = {}) => ({ id, esito: 'appuntamento', data, ora, confermato: true, identificativo: id, ...extra });

test('esito: "venduto" e simili', () => {
  for (const f of ['Rossi venduto 2640 euro 48 rate da 55 consegna 15 gennaio', 'venduto', 'ha preso il Folletto', 'contratto firmato']) {
    assert.equal(analizzaEsito(f, lun(17)).risultato, 'venduto', f);
  }
});

test('esito: dimostrazione senza vendita, tre casi diversi (Dani 21/12)', () => {
  assert.equal(analizzaEsito('dimostrazione nessun interesse, ha appena comprato un aspirapolvere', lun(17)).risultato, 'nessun_interesse');
  assert.equal(analizzaEsito('non interessato', lun(17)).risultato, 'nessun_interesse');
  assert.equal(analizzaEsito('non era il momento, richiamare tra 3 mesi', lun(17)).risultato, 'non_momento');
  assert.equal(analizzaEsito('ci vuole pensare col marito', lun(17)).risultato, 'non_momento');
  assert.equal(analizzaEsito('interessata al dimostrativo', lun(17)).risultato, 'dimostrativo');
  assert.equal(analizzaEsito('aspetta un\'offerta', lun(17)).risultato, 'dimostrativo');
});

test('esito: "tra 3 mesi" → data del richiamo calcolata dal giorno in cui si detta', () => {
  assert.equal(analizzaEsito('non era il momento richiamare tra 3 mesi', lun(17)).richiamo, '2027-03-21');
  assert.equal(analizzaEsito('non era il momento, risentirci fra due settimane', lun(17)).richiamo, '2027-01-04');
  assert.equal(analizzaEsito('non era il momento', lun(17)).richiamo, null, 'senza periodo: lo sceglie Dani nella scheda');
  assert.equal(dataRichiamo('tra un anno', lun(17)), '2027-12-21');
  assert.equal(dataRichiamo('tra 10 giorni', lun(17)), '2026-12-31');
  assert.equal(mesiDopo(new Date(2027, 0, 31), 1), '2027-02-28', '31 gennaio + 1 mese = 28 febbraio, non 3 marzo');
});

test('esito: "ha appena comprato un aspirapolvere" o "non ho venduto" NON sono vendite', () => {
  assert.equal(analizzaEsito('nessun interesse, ha appena comprato un aspirapolvere', lun(17)).risultato, 'nessun_interesse');
  assert.equal(analizzaEsito('non ho venduto, non era il momento', lun(17)).risultato, 'non_momento');
  assert.equal(analizzaEsito('dimostrazione fatta ma non venduto, nessun interesse', lun(17)).risultato, 'nessun_interesse');
});

test('esito: non fatto / spostato', () => {
  assert.equal(analizzaEsito('non c\'era nessuno', lun(17)).risultato, 'non_fatto');
  assert.equal(analizzaEsito('annullato, la signora stava male', lun(17)).risultato, 'non_fatto');
  const s = analizzaEsito('Rossi spostato a giovedì alle 18', lun(17));
  assert.equal(s.spostato, true);
  assert.equal(s.risultato, null);
});

test('esito: frase senza esito riconoscibile → nessun esito (lo sceglie Dani con un tasto)', () => {
  assert.deepEqual(analizzaEsito('boh vediamo', lun(17)), { risultato: null, spostato: false, richiamo: null });
});

test('"Com\'è andata?" 2 ore dopo l\'appuntamento, solo se manca l\'esito', () => {
  assert.equal(quandoChiedere(app('a', '2026-12-21', '15:00')), lun(17).getTime());
  assert.equal(quandoChiedere(app('a', '2026-12-21', '15:00', { esitoApp: { risultato: 'venduto' } })), null);
  assert.equal(quandoChiedere(app('a', '2026-12-28', '15:00', { daFissare: true })), null);
  assert.equal(quandoChiedere({ id: 'r', esito: 'ripassare', data: '2026-12-21', ora: '15:00' }), null, 'i ripassi non sono appuntamenti');
});

test('"Da aggiornare": subito dall\'ora dell\'appuntamento (Dani 22/12, prima 2 ore dopo), senza esito, dal più vecchio', () => {
  const contatti = [
    app('oggi15', '2026-12-21', '15:00'), app('ieri10', '2026-12-20', '10:00'),
    app('tra-poco', '2026-12-21', '16:30'), app('fatto', '2026-12-20', '9:00', { esitoApp: { risultato: 'venduto' } }),
    app('sospeso', '2026-12-20', '9:00', { confermato: false }),
  ];
  assert.deepEqual(daAggiornare(contatti, lun(17, 30)).map((c) => c.id), ['ieri10', 'oggi15', 'tra-poco']);
  assert.deepEqual(daAggiornare(contatti, lun(16, 29)).map((c) => c.id), ['ieri10', 'oggi15'], 'prima dell\'ora no');
  assert.ok(RISULTATI.non_momento);
});

test('"non era il momento" senza dire quando → richiamo di base tra 6 mesi (scelta di Dani 21/12)', () => {
  assert.equal(RICHIAMO_BASE_MESI, 6);
});

test('c\'è anche il tasto "Altro" (Simona 21/12)', () => {
  assert.equal(RISULTATI.altro, 'Altro');
});

test('Dani 22/12: "quando richiamare" anche per Altro e Dimostrativo/offerta', () => {
  assert.deepEqual(CON_RICHIAMO, ['non_momento', 'dimostrativo', 'altro']);
  const d = analizzaEsito('aspetta un\'offerta migliore, richiamare tra 2 mesi', lun(17));
  assert.equal(d.risultato, 'dimostrativo');
  assert.equal(d.richiamo, '2027-02-21');
  assert.equal(analizzaEsito('offerta, prezzo troppo alto', lun(17)).richiamo, null, 'senza periodo: nessun richiamo automatico');
});

test('appuntamento con esito rifissato più avanti: l\'app lo richiede di nuovo, l\'esito di prima resta nello storico', () => {
  const v = app('a', '2026-12-21', '15:00', { esitoApp: { risultato: 'non_momento' }, richiamo: { data: '2027-06-21', dopoDimostrazione: true } });
  const n = rifissato(v, { ...v, data: '2026-12-23', ora: '18:00' }, lun(17));
  assert.equal(n.esitoApp, null);
  assert.equal(n.richiamo, null);
  assert.deepEqual(n.esitiPrecedenti, [{ risultato: 'non_momento', data: '2026-12-21', ora: '15:00' }]);
  assert.ok(quandoChiedere(n) != null);
  // corretta solo l'ora di una dimostrazione già fatta: l'esito resta
  assert.equal(rifissato(v, { ...v, ora: '14:00' }, lun(17)).esitoApp.risultato, 'non_momento');
  assert.equal(rifissato(v, { ...v, note: 'x' }, lun(10)).esitoApp.risultato, 'non_momento');
});
