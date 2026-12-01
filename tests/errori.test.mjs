import test from 'node:test';
import assert from 'node:assert/strict';
import { nuovoErrore, aggiungi, daMandare, messaggioErrori, MAX_ERRORI } from '../js/errori.js';

const quando = new Date(2026, 11, 1, 16, 55);

test('errore annotato con frase, messaggio, versione e ora', () => {
  const e = nuovoErrore({ dove: 'Invia', errore: new Error('guasto'), frase: 'Civico 3 assente', versione: '1.9.3', quando });
  assert.equal(e.dove, 'Invia');
  assert.equal(e.messaggio, 'guasto');
  assert.equal(e.frase, 'Civico 3 assente');
  assert.equal(e.versione, '1.9.3');
  assert.equal(e.giorno, '2026-12-01');
  assert.equal(e.inviato, false);
});

test('anche un errore che non è un Error (testo, undefined) viene annotato', () => {
  assert.equal(nuovoErrore({ dove: 'App', errore: 'testo libero', quando }).messaggio, 'testo libero');
  assert.ok(nuovoErrore({ dove: 'App', errore: undefined, quando }).messaggio.length > 0);
});

test('si tengono solo gli ultimi errori, il telefono non si riempie', () => {
  let l = [];
  for (let i = 0; i < MAX_ERRORI + 10; i++) l = aggiungi(l, nuovoErrore({ dove: 'App', errore: new Error(`e${i}`), quando }));
  assert.equal(l.length, MAX_ERRORI);
  assert.equal(l.at(-1).messaggio, `e${MAX_ERRORI + 9}`);
});

test('messaggio per Simona: frase ed errore; quelli già mandati non si rimandano', () => {
  const a = nuovoErrore({ dove: 'Invia', errore: new Error('guasto'), frase: 'Civico 3 assente', versione: '1.9.3', quando });
  const b = { ...nuovoErrore({ dove: 'App', errore: new Error('vecchio'), quando }), inviato: true };
  const lista = daMandare([a, b]);
  assert.equal(lista.length, 1);
  const { testo, inclusi } = messaggioErrori(lista);
  assert.equal(inclusi.length, 1);
  assert.match(testo, /«Civico 3 assente»/);
  assert.match(testo, /guasto/);
  assert.match(testo, /versione 1\.9\.3/);
});

test('tanti errori: il messaggio resta sotto il limite di WhatsApp, gli altri restano da mandare', () => {
  const lista = Array.from({ length: 30 }, (_, i) => nuovoErrore({ dove: 'Invia', errore: new Error('x'.repeat(200) + i), frase: 'f'.repeat(300), quando }));
  const { testo, inclusi } = messaggioErrori(lista);
  assert.ok(testo.length <= 3000, `lungo ${testo.length}`);
  assert.ok(inclusi.length >= 1 && inclusi.length < 30);
});
