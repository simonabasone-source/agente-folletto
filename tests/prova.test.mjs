// Copia di prova (strumenti/crea_prova.py): deve restare separata dall'app di Dani.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dest = join(mkdtempSync(join(tmpdir(), 'prova-')), 'prova');
execFileSync('python3', ['strumenti/crea_prova.py', '.', dest]);
const leggi = (f) => readFileSync(join(dest, f), 'utf-8');
const vero = (f) => readFileSync(f, 'utf-8');

test('copia di prova: database separato, i dati di Dani non si toccano', () => {
  assert.match(leggi('js/db.js'), /const NOME = 'agente-folletto-prova';/);
  assert.match(leggi('sw.js'), /indexedDB\.open\('agente-folletto-prova'\)/);
  assert.match(vero('js/db.js'), /const NOME = 'agente-folletto';/);
});

test('copia di prova: ognuna cancella solo le proprie copie dei file', () => {
  assert.match(leggi('sw.js'), /const VERSIONE = 'folletto-prova-v/);
  assert.match(leggi('sw.js'), /k\.startsWith\('folletto-prova-v'\)/);
  assert.match(vero('sw.js'), /k\.startsWith\('folletto-v'\) && k !== VERSIONE/);
  assert.ok(!'folletto-prova-v1'.startsWith('folletto-v'), 'l\'app di Dani non cancella le copie della prova');
});

test('copia di prova: si riconosce (nome, colore, striscia) e il numero di versione resta leggibile', () => {
  assert.match(leggi('manifest.webmanifest'), /PROVA Folletto/);
  assert.match(leggi('index.html'), /COPIA DI PROVA/);
  const v = leggi('js/app.js').match(/const VERSIONE_APP = '([^']+)'/)[1];
  assert.match(v.split(' ')[0], /^\d+\.\d+\.\d+$/, v);
});
