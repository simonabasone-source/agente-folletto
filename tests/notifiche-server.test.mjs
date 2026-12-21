// Servizio Cloudflare delle notifiche (cloudflare/worker.js), provato in Node con un archivio KV finto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gestisci, ogniMinuto, cifra, firmaVapid, nuoveChiavi, b64u, daB64u, promemoriaPuliti } from '../cloudflare/worker.js';

const enc = new TextEncoder();
const hmac = async (k, d) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), d));

// `vecchio`: per le chiavi indicate risponde ancora "non c'è" anche dopo una scrittura,
// come KV di Cloudflare nei primi secondi (caso del 21/12)
function kvFinto(vecchio = () => false) {
  const m = new Map();
  return {
    m,
    get: async (k, tipo) => (m.has(k) && !vecchio(k) ? (tipo === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null),
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
  };
}
const voceTel = (env, id) => JSON.parse(env.NOTIFICHE.m.get(`tel:${id}`) ?? 'null');

// Un "telefono" finto: chiavi come quelle che crea Chrome con pushManager.subscribe
async function telefonoFinto(endpoint = 'https://fcm.googleapis.com/fcm/send/abc123') {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { kp, auth, pub, abbonamento: { endpoint, keys: { p256dh: b64u(pub), auth: b64u(auth) } } };
}

// Decifratura come la fa il browser (RFC 8291 / RFC 8188), scritta qui in modo indipendente.
async function decifra(tel, corpo) {
  const sale = corpo.slice(0, 16);
  const rs = new DataView(corpo.buffer, corpo.byteOffset + 16, 4).getUint32(0);
  const idlen = corpo[20];
  const asPub = corpo.slice(21, 21 + idlen);
  const dati = corpo.slice(21 + idlen);
  assert.equal(rs, 4096);
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const segreto = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, tel.kp.privateKey, 256));
  const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...tel.pub, ...asPub, 1]);
  const ikm = await hmac(await hmac(tel.auth, segreto), info);
  const prk = await hmac(sale, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);
  const k = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const chiaro = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, k, dati));
  assert.equal(chiaro[chiaro.length - 1], 2, 'ultimo blocco segnato con 2');
  return new TextDecoder().decode(chiaro.slice(0, -1));
}

const richiesta = (percorso, corpo, metodo = 'POST') => new Request(`https://notifiche.example.workers.dev${percorso}`, {
  method: metodo, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined,
});

function fetchFinto(stato = 201) {
  const chiamate = [];
  const f = async (url, opz) => { chiamate.push({ url, opz }); return new Response(null, { status: stato }); };
  f.chiamate = chiamate;
  return f;
}

test('cifratura: il telefono legge il messaggio (aes128gcm)', async () => {
  const tel = await telefonoFinto();
  const corpo = await cifra(tel.abbonamento, '{"tipo":"appuntamento","codice":"x"}');
  assert.equal(await decifra(tel, corpo), '{"tipo":"appuntamento","codice":"x"}');
});

test('cifratura: due messaggi uguali escono diversi (sale e chiave nuovi ogni volta)', async () => {
  const tel = await telefonoFinto();
  const a = await cifra(tel.abbonamento, 'ciao'), b = await cifra(tel.abbonamento, 'ciao');
  assert.notEqual(b64u(a), b64u(b));
});

test('firma VAPID: valida con la chiave pubblica, destinatario = origine del servizio push', async () => {
  const k = await nuoveChiavi();
  const testa = await firmaVapid(k, 'https://fcm.googleapis.com/fcm/send/abc', Date.UTC(2026, 11, 21));
  const m = testa.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
  assert.ok(m, testa);
  const corpo = JSON.parse(new TextDecoder().decode(daB64u(m[2])));
  assert.equal(corpo.aud, 'https://fcm.googleapis.com');
  assert.equal(corpo.exp, Date.UTC(2026, 11, 21) / 1000 + 12 * 3600);
  assert.equal(m[4], k.pubblica);
  const pub = await crypto.subtle.importKey('raw', daB64u(k.pubblica), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, daB64u(m[3]), enc.encode(`${m[1]}.${m[2]}`)));
});

test('chiave pubblica: creata una volta sola e poi sempre la stessa', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const a = await (await gestisci(richiesta('/chiave', null, 'GET'), env)).json();
  const b = await (await gestisci(richiesta('/chiave', null, 'GET'), env)).json();
  assert.equal(a.chiave, b.chiave);
  assert.equal(daB64u(a.chiave).length, 65);
});

test('iscrizione e promemoria: il servizio salva solo codice, tipo e ora', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const tel = await telefonoFinto();
  assert.equal((await gestisci(richiesta('/iscrivi', { dispositivo: 'd1', abbonamento: tel.abbonamento }), env)).status, 200);
  const r = await gestisci(richiesta('/promemoria', { dispositivo: 'd1', promemoria: [
    { codice: 'c1', tipo: 'appuntamento', quando: 1000, cognome: 'Rossi', via: 'Via Po' },
    { codice: 'c2', tipo: 'Tipo Sbagliato!', quando: 2000 },
  ] }), env);
  assert.equal((await r.json()).promemoria, 1, 'un tipo scritto male si scarta');
  const salvato = env.NOTIFICHE.m.get('tel:d1');
  assert.ok(!salvato.includes('Rossi') && !salvato.includes('Via Po'), 'niente dati del cliente nel servizio');
  assert.deepEqual(voceTel(env, 'd1').promemoria, [{ codice: 'c1', tipo: 'appuntamento', quando: 1000 }]);
  assert.deepEqual(JSON.parse(env.NOTIFICHE.m.get('indice')), ['d1']);
});

test('promemoria da un telefono non iscritto → rifiutato', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const r = await gestisci(richiesta('/promemoria', { dispositivo: 'sconosciuto', promemoria: [] }), env);
  assert.equal(r.status, 404);
});

test('iscrizione non valida o oltre 10 telefoni → rifiutata', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const tel = await telefonoFinto();
  assert.equal((await gestisci(richiesta('/iscrivi', { dispositivo: 'd', abbonamento: { endpoint: 'http://x', keys: {} } }), env)).status, 400);
  for (let i = 0; i < 10; i++) await gestisci(richiesta('/iscrivi', { dispositivo: `d${i}`, abbonamento: tel.abbonamento }), env);
  assert.equal((await gestisci(richiesta('/iscrivi', { dispositivo: 'd99', abbonamento: tel.abbonamento }), env)).status, 403);
  assert.equal((await gestisci(richiesta('/iscrivi', { dispositivo: 'd3', abbonamento: tel.abbonamento }), env)).status, 200, 'un telefono già iscritto può rinnovare');
});

test('richieste dall\'app su github.io: permesso CORS', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const r = await gestisci(richiesta('/promemoria', null, 'OPTIONS'), env);
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*');
});

test('ogni minuto: manda solo i promemoria arrivati all\'ora, una volta sola', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const tel = await telefonoFinto();
  const T = Date.UTC(2026, 11, 21, 14, 30);
  await gestisci(richiesta('/iscrivi', { dispositivo: 'd1', abbonamento: tel.abbonamento }), env);
  await gestisci(richiesta('/promemoria', { dispositivo: 'd1', promemoria: [
    { codice: 'adesso', tipo: 'appuntamento', quando: T },
    { codice: 'dopo', tipo: 'appuntamento', quando: T + 5 * 60000 },
    { codice: 'vecchio', tipo: 'ripasso', quando: T - 60 * 60000 },
  ] }), env);
  const f = fetchFinto();
  const fatti = await ogniMinuto(env, T + 10000, f);
  assert.deepEqual(fatti.map((x) => x.codice), ['adesso']);
  assert.equal(f.chiamate.length, 1);
  const { url, opz } = f.chiamate[0];
  assert.equal(url, tel.abbonamento.endpoint);
  assert.equal(opz.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(opz.headers.Urgency, 'high');
  assert.equal(opz.headers.TTL, '1800');
  assert.deepEqual(JSON.parse(await decifra(tel, opz.body)), { codice: 'adesso', tipo: 'appuntamento', quando: T });
  // il minuto dopo non lo rimanda
  assert.equal((await ogniMinuto(env, T + 70000, f)).length, 0);
  // e l'elenco dell'app non è stato riscritto
  assert.equal(voceTel(env, 'd1').promemoria.length, 3);
  // 5 minuti dopo parte il secondo
  assert.deepEqual((await ogniMinuto(env, T + 5 * 60000, f)).map((x) => x.codice), ['dopo']);
});

test('ogni minuto: l\'app rimanda lo stesso elenco → nessun doppione', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const tel = await telefonoFinto();
  const T = Date.UTC(2026, 11, 21, 19, 30);
  const lista = [{ codice: 'frasi-2026-12-21', tipo: 'frasi', quando: T }];
  await gestisci(richiesta('/iscrivi', { dispositivo: 'd1', abbonamento: tel.abbonamento }), env);
  await gestisci(richiesta('/promemoria', { dispositivo: 'd1', promemoria: lista }), env);
  const f = fetchFinto();
  await ogniMinuto(env, T, f);
  await gestisci(richiesta('/promemoria', { dispositivo: 'd1', promemoria: lista }), env);
  await ogniMinuto(env, T + 60000, f);
  assert.equal(f.chiamate.length, 1);
});

test('ogni minuto: iscrizione scaduta (410) → telefono tolto, si reiscrive l\'app', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const tel = await telefonoFinto();
  const T = Date.UTC(2026, 11, 21, 10, 0);
  await gestisci(richiesta('/iscrivi', { dispositivo: 'd1', abbonamento: tel.abbonamento }), env);
  await gestisci(richiesta('/promemoria', { dispositivo: 'd1', promemoria: [{ codice: 'a', tipo: 'appuntamento', quando: T }] }), env);
  await ogniMinuto(env, T, fetchFinto(410));
  assert.equal(voceTel(env, 'd1'), null);
  assert.deepEqual(JSON.parse(env.NOTIFICHE.m.get('indice')), []);
});

test('notifica di prova: arriva subito al telefono', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const tel = await telefonoFinto();
  await gestisci(richiesta('/iscrivi', { dispositivo: 'd1', abbonamento: tel.abbonamento }), env);
  const f = fetchFinto();
  const r = await (await gestisci(richiesta('/prova', { dispositivo: 'd1' }), env, f)).json();
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(await decifra(tel, f.chiamate[0].opz.body)).tipo, 'prova');
});

test('elenco promemoria: limiti e campi in più tolti', () => {
  assert.equal(promemoriaPuliti('x'), null);
  const tanti = Array.from({ length: 400 }, (_, i) => ({ codice: `c${i}`, tipo: 'frasi', quando: i }));
  assert.equal(promemoriaPuliti(tanti).length, 300);
});

test('21/12: elenco mandato subito dopo l\'iscrizione, mentre KV legge ancora la copia vecchia → accettato lo stesso', async () => {
  const env = { NOTIFICHE: kvFinto((k) => k.startsWith('tel:')) }; // il telefono appena iscritto "non si vede" ancora
  const t = await telefonoFinto();
  await gestisci(richiesta('/iscrivi', { dispositivo: 'd1', abbonamento: t.abbonamento }), env);
  const r = await gestisci(richiesta('/promemoria', { dispositivo: 'd1', abbonamento: t.abbonamento, promemoria: [{ codice: 'c', tipo: 'appuntamento', quando: 5 }] }), env);
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(env.NOTIFICHE.m.get('tel:d1')).promemoria.length, 1);
});

test('l\'elenco con l\'iscrizione dentro vale anche come iscrizione (telefono mai visto prima)', async () => {
  const env = { NOTIFICHE: kvFinto() };
  const t = await telefonoFinto();
  const T = Date.UTC(2026, 11, 21, 12, 30);
  const r = await gestisci(richiesta('/promemoria', { dispositivo: 'nuovo', abbonamento: t.abbonamento, promemoria: [{ codice: 'c', tipo: 'appuntamento', quando: T }] }), env);
  assert.equal(r.status, 200);
  const f = fetchFinto();
  assert.equal((await ogniMinuto(env, T, f)).length, 1);
});

test('prova con l\'iscrizione dentro: funziona anche subito dopo l\'attivazione', async () => {
  const env = { NOTIFICHE: kvFinto((k) => k.startsWith('tel:')) };
  const t = await telefonoFinto();
  await gestisci(richiesta('/iscrivi', { dispositivo: 'd1', abbonamento: t.abbonamento }), env);
  const f = fetchFinto();
  const r = await (await gestisci(richiesta('/prova', { dispositivo: 'd1', abbonamento: t.abbonamento }), env, f)).json();
  assert.equal(r.ok, true);
});

test('1.12.0: tipi nuovi (esito, richiamo) accettati senza cambiare il servizio', () => {
  const l = promemoriaPuliti([{ codice: 'a', tipo: 'esito', quando: 1 }, { codice: 'b', tipo: 'richiamo', quando: 2 }, { codice: 'c', tipo: 'x'.repeat(21), quando: 3 }]);
  assert.deepEqual(l.map((p) => p.tipo), ['esito', 'richiamo']);
});
