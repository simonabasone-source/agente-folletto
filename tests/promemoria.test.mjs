// Promemoria da programmare (js/promemoria.js) e testo delle notifiche (js/testo-notifica.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promemoriaDaProgrammare, quandoAvvisare, istante, ANTICIPO_MINUTI, MAX_PROMEMORIA } from '../js/promemoria.js';
import '../js/testo-notifica.js';

// solo gli avvisi "1 ora prima" (dal 1.12.0 l'elenco contiene anche "Com'è andata?" e i richiami)
const soloAvvisi = (l) => l.filter((p) => p.tipo === 'appuntamento' || p.tipo === 'ripasso');

const { testoNotifica } = globalThis;
const lun = (h, m = 0) => new Date(2026, 11, 21, h, m); // lunedì 21/12/2026

const app = (id, data, ora, extra = {}) => ({ id, esito: 'appuntamento', data, ora, identificativo: 'Rossi', via: 'Via Po', civico: '12', comune: 'Stradella', ...extra });

test('appuntamento alle 15:00 → promemoria alle 14:00 (1 ora prima, scelta di Dani) col codice casuale del contatto', () => {
  const l = soloAvvisi(promemoriaDaProgrammare([app('a1b2', '2026-12-21', '15:00')], 0, lun(10)));
  assert.equal(ANTICIPO_MINUTI, 60);
  assert.deepEqual(l, [{ codice: 'a1b2', tipo: 'appuntamento', quando: lun(14).getTime() }]);
});

test('al servizio non va niente del cliente: solo codice, tipo e ora', () => {
  const l = promemoriaDaProgrammare([app('a1', '2026-12-22', '9:30', { telefono: '333', note: 'moglie' })], 2, lun(10));
  const testo = JSON.stringify(l);
  for (const v of ['Rossi', 'Via Po', 'Stradella', '333', 'moglie', '"12"']) assert.ok(!testo.includes(v), v);
  for (const p of l) assert.deepEqual(Object.keys(p).sort(), ['codice', 'quando', 'tipo']);
});

test('ripasso con l\'ora sì; senza ora, da fissare, assenti e non interessati no', () => {
  const contatti = [
    { id: 'r1', esito: 'ripassare', data: '2026-12-21', ora: '18:00' },
    { id: 'r2', esito: 'ripassare', data: '2026-12-21', ora: null },
    app('d1', '2026-12-28', '10:00', { daFissare: true }),
    app('n1', null, null),
    { id: 'x', esito: 'assente' },
    { id: 'y', esito: 'non_interessato', data: '2026-12-21', ora: '18:00' },
  ];
  assert.deepEqual(promemoriaDaProgrammare(contatti, 0, lun(10)).map((p) => [p.codice, p.tipo]), [['r1', 'ripasso']]);
});

test('promemoria già passati (o entro un minuto) non si mandano', () => {
  const contatti = [app('passato', '2026-12-21', '9:00'), app('tra-poco', '2026-12-21', '11:00'), app('giusto', '2026-12-21', '11:02')];
  // alle 10:00 il promemoria delle 11:00 (avviso 10:00) è già scaduto; quello delle 11:02 (avviso 10:02) va
  assert.deepEqual(soloAvvisi(promemoriaDaProgrammare(contatti, 0, lun(10))).map((p) => p.codice), ['giusto']);
});

test('frasi da mandare: alle 19:30 di oggi, solo se ce ne sono', () => {
  assert.deepEqual(promemoriaDaProgrammare([], 0, lun(10)), []);
  assert.deepEqual(promemoriaDaProgrammare([], 3, lun(10)), [{ codice: 'frasi-2026-12-21', tipo: 'frasi', quando: lun(19, 30).getTime() }]);
});

test('frasi ancora da mandare dopo le 19:30 → domani alle 19:30', () => {
  const l = promemoriaDaProgrammare([], 1, lun(21));
  assert.deepEqual(l, [{ codice: 'frasi-2026-12-22', tipo: 'frasi', quando: new Date(2026, 11, 22, 19, 30).getTime() }]);
  // fine mese / anno
  assert.equal(promemoriaDaProgrammare([], 1, new Date(2026, 11, 31, 20))[0].codice, 'frasi-2027-01-01');
});

test('elenco in ordine di ora, entro 30 giorni, al massimo 250', () => {
  const contatti = [app('b', '2026-12-23', '9:00'), app('a', '2026-12-22', '9:00'), app('lontano', '2027-02-15', '9:00')];
  assert.deepEqual(soloAvvisi(promemoriaDaProgrammare(contatti, 0, lun(10))).map((p) => p.codice), ['a', 'b']);
  const tanti = Array.from({ length: 300 }, (_, i) => app(`c${i}`, '2026-12-24', `${8 + (i % 10)}:${String(i % 60).padStart(2, '0')}`));
  assert.equal(promemoriaDaProgrammare(tanti, 0, lun(10)).length, MAX_PROMEMORIA);
});

test('l\'elenco è uguale se non cambia niente (così non si rimanda a ogni tocco)', () => {
  const c = [app('a', '2026-12-22', '9:00')];
  assert.equal(JSON.stringify(promemoriaDaProgrammare(c, 1, lun(10))), JSON.stringify(promemoriaDaProgrammare(c, 1, lun(11))));
});

test('ora o data scritte male → nessun promemoria (meglio niente che un\'ora sbagliata)', () => {
  assert.equal(quandoAvvisare(app('a', '22/12', '9:00')), null);
  assert.equal(quandoAvvisare(app('a', '2026-12-22', 'mattina')), null);
});

// ------------------------------------------------------------ testo sul telefono
test('notifica appuntamento: ora, cognome e indirizzo letti dal telefono', () => {
  const c = app('a1', '2026-12-21', '15:00');
  const t = testoNotifica({ tipo: 'appuntamento', codice: 'a1', quando: lun(14).getTime() }, c, 0, 60);
  assert.deepEqual(t, { titolo: 'Appuntamento alle 15:00', corpo: 'Rossi · Via Po 12, Stradella', tag: 'a1' });
});

test('notifica ripasso di un contatto segnato solo col civico: niente "Civico 6" ripetuto', () => {
  const c = { id: 'r', esito: 'ripassare', data: '2026-12-21', ora: '18:00', identificativo: 'Civico 6', civico: '6', via: 'Via Sicilia', comune: 'Stradella' };
  const t = testoNotifica({ tipo: 'ripasso', codice: 'r', quando: lun(17).getTime() }, c, 0, 60);
  assert.equal(t.titolo, 'Ripasso alle 18:00');
  assert.equal(t.corpo, 'Via Sicilia, Stradella');
});

test('appuntamento spostato dopo l\'ultimo invio → la notifica dice giorno e ora nuovi', () => {
  const c = app('a1', '2026-12-22', '16:00');
  const t = testoNotifica({ tipo: 'appuntamento', codice: 'a1', quando: lun(14).getTime() }, c, 0, 60);
  assert.equal(t.titolo, 'Appuntamento spostato: martedì 22 alle 16:00');
});

test('appuntamento cancellato o cambiato in non interessato → avviso generico, nessun dato sbagliato', () => {
  const msg = { tipo: 'appuntamento', codice: 'a1', quando: lun(14).getTime() };
  assert.equal(testoNotifica(msg, null, 0, 30).titolo, 'Promemoria cambiato');
  assert.equal(testoNotifica(msg, app('a1', '2026-12-21', '15:00', { esito: 'non_interessato' }), 0, 30).titolo, 'Promemoria cambiato');
});

test('notifica frasi: col numero, oppure "già mandate" se Dani le ha mandate nel frattempo', () => {
  assert.equal(testoNotifica({ tipo: 'frasi', codice: 'frasi-2026-12-21' }, null, 4, 30).titolo, '4 frasi da mandare a Simona');
  assert.equal(testoNotifica({ tipo: 'frasi', codice: 'frasi-2026-12-21' }, null, 1, 30).titolo, '1 frase da mandare a Simona');
  assert.equal(testoNotifica({ tipo: 'frasi', codice: 'frasi-2026-12-21' }, null, 0, 30).titolo, 'Frasi già mandate');
});

test('notifica di prova e messaggio sconosciuto: sempre un testo (Chrome vuole una notifica per ogni segnale)', () => {
  assert.equal(testoNotifica({ tipo: 'prova' }, null, 0, 30).titolo, 'Notifiche attive');
  const t = testoNotifica({}, null, 0, 30);
  assert.ok(t.titolo && t.corpo && t.tag);
});

test('istante: ora locale del telefono', () => {
  assert.equal(istante('2026-12-21', '15:00'), lun(15).getTime());
});

// ------------------------------------------------------------ Step 2 (1.12.0)
test('Step 2: "Com\'è andata?" 2 ore dopo l\'appuntamento, solo se l\'esito non è segnato', () => {
  const l = promemoriaDaProgrammare([app('a1', '2026-12-21', '15:00'), app('a2', '2026-12-21', '16:00', { esitoApp: { risultato: 'venduto' } })], 0, lun(10));
  assert.deepEqual(l.filter((p) => p.tipo === 'esito'), [{ codice: 'a1', tipo: 'esito', quando: lun(17).getTime() }]);
});

test('Step 2: richiamo alle 9 del giorno del richiamo (anche quello "una settimana prima")', () => {
  const c = { id: 'r1', esito: 'appuntamento', data: '2026-12-10', ora: '15:00', esitoApp: { risultato: 'non_momento' }, richiamo: { data: '2027-01-11' } };
  const l = promemoriaDaProgrammare([c], 0, lun(10));
  assert.deepEqual(l, [{ codice: 'r1', tipo: 'richiamo', quando: new Date(2027, 0, 11, 9, 0).getTime() }]);
  const lontano = { ...c, richiamo: { data: '2027-06-21' } };
  assert.deepEqual(promemoriaDaProgrammare([lontano], 0, lun(10)), [], 'oltre 30 giorni arriva con le sincronizzazioni dei giorni dopo');
});

test('notifica "Com\'è andata?": nome, ora e indirizzo letti dal telefono', () => {
  const c = app('a1', '2026-12-21', '15:00');
  assert.deepEqual(testoNotifica({ tipo: 'esito', codice: 'a1', quando: lun(17).getTime() }, c, 0, 60),
    { titolo: 'Com\'è andata con Rossi?', corpo: 'Appuntamento delle 15:00 · Via Po 12, Stradella. Tocca e detta l\'esito.', tag: 'esito-a1' });
  assert.equal(testoNotifica({ tipo: 'esito', codice: 'a1' }, { ...c, esitoApp: { risultato: 'venduto' } }, 0, 60).titolo, 'Rossi: esito già segnato');
  assert.equal(testoNotifica({ tipo: 'esito', codice: 'a1' }, null, 0, 60).titolo, 'Promemoria cambiato');
});

test('notifica richiamo: "Da richiamare oggi: Rossi" con telefono e motivo', () => {
  const c = app('a1', '2026-12-10', '15:00', { telefono: '333 1234567', richiamo: { data: '2027-03-21' }, esitoApp: { risultato: 'non_momento', motivo: 'ci vuole pensare col marito' } });
  const t = testoNotifica({ tipo: 'richiamo', codice: 'a1' }, c, 0, 60);
  assert.equal(t.titolo, 'Da richiamare oggi: Rossi');
  assert.equal(t.corpo, '333 1234567 · Via Po 12, Stradella · ci vuole pensare col marito');
});

test('22/12: la notifica "Com\'è andata?" resta 2 ore dopo (all\'ora dell\'appuntamento Dani è dal cliente)', () => {
  const l = promemoriaDaProgrammare([app('a', '2026-12-21', '15:00')], 0, lun(10)).filter((p) => p.tipo === 'esito');
  assert.deepEqual(l.map((p) => p.quando), [lun(17).getTime()]);
});

test('22/12: esito segnato prima dell\'ora (es. disdetto al telefono) → non suona più niente per quell\'appuntamento', () => {
  assert.deepEqual(promemoriaDaProgrammare([app('a', '2026-12-21', '15:00', { esitoApp: { risultato: 'non_fatto' } })], 0, lun(10)), []);
});
