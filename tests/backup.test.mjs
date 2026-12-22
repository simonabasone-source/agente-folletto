// Backup automatico cifrato (22/12): password, cifratura e servizio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizza, problemaPassword, proponiPassword, ricavaChiavi, chiudi, apri, daAvvisare, VECCHIO_MS } from '../js/backup.js';
import { gestisci, promemoriaPuliti } from '../cloudflare/worker.js';
import { kvFinto } from './aiuti/kv-finto.mjs';

const GIRI = 1000; // nei test bastano pochi giri: si controlla la logica, non la lentezza
const P = 'lanterna zucca violino 47';
const A = 'a'.repeat(64), B = 'b'.repeat(64);
const blocco = (n = 40) => { const b = new Uint8Array(n).fill(7); b.set(new TextEncoder().encode('FBK1')); return b; };
const salva = (env, archivio, giorno, corpo = blocco()) => gestisci(new Request('https://x/backup/salva', { method: 'POST', headers: { 'X-Archivio': archivio, 'X-Giorno': giorno }, body: corpo }), env);
const post = (env, percorso, dati) => gestisci(new Request(`https://x${percorso}`, { method: 'POST', body: JSON.stringify(dati) }), env);

test('password: ricopiata dal foglio con maiuscole, accenti, trattini o spazi in più è la stessa', async () => {
  assert.equal(normalizza('  Lanterna-Zucca  VIOLÌNO 47 '), P);
  const a = await ricavaChiavi(P, 'x', GIRI), b = await ricavaChiavi('Lanterna Zucca  Violino 47', 'x', GIRI);
  assert.equal(a.archivio, b.archivio);
  assert.equal(await apri(await chiudi('ciao', a.chiave), b.chiave), 'ciao');
});

test('password: quelle facili da indovinare sono rifiutate, quella proposta passa sempre', () => {
  for (const p of ['', 'dani', 'casa mia', '123456789012', 'aaaaaaaaaaaaaaa', 'Folletto Dani 2026']) assert.ok(problemaPassword(p), p);
  for (let i = 0; i < 200; i++) { const p = proponiPassword(); assert.equal(problemaPassword(p), null, p); assert.equal(p.split(' ').length, 6); }
  assert.notEqual(proponiPassword(), proponiPassword());
});

test('chiavi: password diverse → archivi diversi; copia di prova separata anche con la stessa password', async () => {
  const a = await ricavaChiavi(P, 'agente-folletto', GIRI);
  assert.match(a.archivio, /^[0-9a-f]{64}$/);
  assert.notEqual(a.archivio, (await ricavaChiavi(`${P}8`, 'agente-folletto', GIRI)).archivio);
  assert.notEqual(a.archivio, (await ricavaChiavi(P, 'agente-folletto-prova', GIRI)).archivio);
  assert.equal(a.chiave.extractable, false, 'la chiave non si può copiare fuori dal telefono');
});

test('cifratura: nel blocco non si legge niente e con un\'altra password o un byte cambiato non si apre', async () => {
  const { chiave } = await ricavaChiavi(P, 'x', GIRI);
  const b = await chiudi('{"cognome":"Lettieri"}', chiave);
  assert.ok(!Buffer.from(b).toString('latin1').includes('Lettieri'));
  assert.equal(await apri(b, chiave), '{"cognome":"Lettieri"}');
  await assert.rejects(apri(b, (await ricavaChiavi('altra password lunga', 'x', GIRI)).chiave), /rovinato/);
  const rotto = b.slice(); rotto[rotto.length - 1] ^= 1;
  await assert.rejects(apri(rotto, chiave), /rovinato/);
  assert.notDeepEqual(await chiudi('uguale', chiave), await chiudi('uguale', chiave));
});

test('servizio: salva, elenca dal più recente, rilegge identico', async () => {
  const env = { NOTIFICHE: kvFinto() };
  assert.equal((await salva(env, A, '2026-12-21', blocco(50))).status, 200);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await salva(env, A, '2026-12-22', blocco(60))).status, 200);
  const { backup } = await (await post(env, '/backup/elenco', { archivio: A })).json();
  assert.deepEqual(backup.map((b) => [b.giorno, b.slot, b.byte]), [['2026-12-22', 2, 60], ['2026-12-21', 1, 50]]);
  const r = await post(env, '/backup/leggi', { archivio: A, slot: 1 });
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), blocco(50));
});

test('servizio: tiene 7 giorni, poi il nuovo prende il posto dello stesso giorno della settimana prima', async () => {
  const env = { NOTIFICHE: kvFinto() };
  for (let g = 10; g <= 18; g++) await salva(env, A, `2026-12-${g}`);
  const { backup } = await (await post(env, '/backup/elenco', { archivio: A })).json();
  assert.deepEqual(backup.map((b) => b.giorno).sort(), ['12', '13', '14', '15', '16', '17', '18'].map((g) => `2026-12-${g}`));
});

test('servizio: rifiuta dati in chiaro, nomi sbagliati, file enormi e troppi archivi', async () => {
  const env = { NOTIFICHE: kvFinto() };
  assert.equal((await salva(env, A, '2026-12-22', new TextEncoder().encode('{"contatti":[{"cognome":"Lettieri","via":"Po"}]}'))).status, 400);
  assert.equal((await salva(env, 'corto', '2026-12-22')).status, 400);
  assert.equal((await salva(env, A, 'ieri')).status, 400);
  assert.equal((await salva(env, A, '2026-12-22', blocco(20 * 1024 * 1024 + 1))).status, 413);
  assert.equal(env.NOTIFICHE.m.size, 0);
  for (let i = 0; i < 6; i++) assert.equal((await salva(env, String(i).repeat(64), '2026-12-22')).status, 200);
  assert.equal((await salva(env, A, '2026-12-22')).status, 403);
  assert.equal((await salva(env, '0'.repeat(64), '2026-12-23')).status, 200, 'chi c\'è già continua');
});

test('servizio: eliminare un archivio non tocca gli altri né le notifiche', async () => {
  const env = { NOTIFICHE: kvFinto() };
  await env.NOTIFICHE.put('indice', '["tel"]');
  await salva(env, A, '2026-12-22'); await salva(env, B, '2026-12-22');
  await post(env, '/backup/elimina', { archivio: A });
  assert.deepEqual([...env.NOTIFICHE.m.keys()].sort(), [`backup:${B}:2`, 'backup-indice', 'indice'].sort());
  assert.deepEqual(await env.NOTIFICHE.get('backup-indice', 'json'), [B]);
  assert.ok(promemoriaPuliti([]));
});

test('avviso "backup fermo": solo dopo 3 giorni, anche se il primo non è mai riuscito', () => {
  const ora = Date.now();
  assert.equal(daAvvisare(null, ora), false);
  assert.equal(daAvvisare({ attivato: ora - 1000, riuscito: null }, ora), false);
  assert.equal(daAvvisare({ attivato: ora - VECCHIO_MS - 1, riuscito: null }, ora), true);
  assert.equal(daAvvisare({ attivato: 0, riuscito: ora - VECCHIO_MS + 1000 }, ora), false);
});

// Il telefono simulato non controlla questi permessi (Playwright risponde da solo), Chrome vero sì:
// se ne manca uno il backup non parte solo sul telefono di Dani.
test('servizio: Chrome ha il permesso di mandare le intestazioni che l\'app usa', async () => {
  const r = await gestisci(new Request('https://x/backup/salva', { method: 'OPTIONS' }), { NOTIFICHE: kvFinto() });
  const ammesse = r.headers.get('Access-Control-Allow-Headers').toLowerCase().split(/,\s*/);
  const sorgente = readFileSync(new URL('../js/backup.js', import.meta.url), 'utf-8');
  const usate = new Set(['content-type', ...[...sorgente.matchAll(/'(X-[A-Za-z]+)'/g)].map((m) => m[1].toLowerCase())]);
  assert.equal(usate.size, 3);
  for (const h of usate) assert.ok(ammesse.includes(h), h);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*');
});
