// Servizio notifiche di Agente Folletto (Cloudflare Workers, piano gratuito).
//
// Cosa sa questo servizio: per ogni telefono iscritto, l'indirizzo push del browser
// e un elenco di promemoria {codice, tipo, quando}. Il codice è un identificativo casuale:
// cognomi, vie e paesi NON arrivano mai qui. Il testo della notifica lo scrive il telefono.
//
// Cosa fa: ogni minuto (attività programmata "* * * * *") guarda se c'è un promemoria
// arrivato all'ora e manda il segnale push cifrato al telefono.
//
// Dal 22/12 custodisce anche i backup dell'app: blocchi già cifrati dal telefono, che qui nessuno può aprire
// (la chiave nasce dalla password di Dani e non arriva mai). Per ogni archivio si tengono gli ultimi 7 giorni.
//
// Configurazione su Cloudflare (dalla pagina del Worker):
//   - Binding KV chiamato NOTIFICHE (un archivio KV qualsiasi, es. "folletto-notifiche")
//   - Trigger Cron: * * * * *
// Nessuna chiave da inserire a mano: la coppia di chiavi VAPID viene creata da sola
// alla prima richiesta e salvata in KV.
//
// File unico, nessuna libreria: va incollato così com'è nell'editor di Cloudflare.

const SOGGETTO = 'https://simonabasone-source.github.io/agente-folletto/';
const MAX_DISPOSITIVI = 10;
const MAX_PROMEMORIA = 300;
const RITARDO_MASSIMO_MS = 20 * 60 * 1000; // promemoria scaduto da più di 20 minuti: non si manda più
const ANTICIPO_MS = 30 * 1000; // l'attività gira una volta al minuto: si manda chi scade nei prossimi 30 s

// backup: con questi limiti lo spazio occupato resta sotto 1 GB (piano gratuito) anche nel caso peggiore
const MAX_ARCHIVI = 6;
const MAX_BYTE_BACKUP = 20 * 1024 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Archivio, X-Giorno',
  'Access-Control-Max-Age': '86400',
};

// ------------------------------------------------------------ base64url e byte
const enc = new TextEncoder();
export function b64u(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function daB64u(s) {
  const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
const unisci = (...parti) => {
  const tot = new Uint8Array(parti.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parti) { tot.set(p, i); i += p.length; }
  return tot;
};

async function hmac(chiave, dati) {
  const k = await crypto.subtle.importKey('raw', chiave, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, dati));
}

// ------------------------------------------------------------ chiavi VAPID
export async function nuoveChiavi() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    pubblica: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)),
    privata: await crypto.subtle.exportKey('jwk', kp.privateKey),
  };
}

async function chiavi(env) {
  let k = await env.NOTIFICHE.get('vapid', 'json');
  if (!k) {
    k = await nuoveChiavi();
    await env.NOTIFICHE.put('vapid', JSON.stringify(k));
  }
  return k;
}

// JWT firmato ES256 per l'intestazione Authorization (RFC 8292)
export async function firmaVapid(k, endpoint, adesso = Date.now()) {
  const aud = new URL(endpoint).origin;
  const testa = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const corpo = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(adesso / 1000) + 12 * 3600, sub: SOGGETTO })));
  const privata = await crypto.subtle.importKey('jwk', k.privata, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privata, enc.encode(`${testa}.${corpo}`));
  return `vapid t=${testa}.${corpo}.${b64u(firma)}, k=${k.pubblica}`;
}

// ------------------------------------------------------------ cifratura del messaggio (RFC 8291, aes128gcm)
// `prova` serve solo ai test: fissa sale e chiave temporanea.
export async function cifra(abbonamento, testo, prova = null) {
  const uaPub = daB64u(abbonamento.keys.p256dh);
  const auth = daB64u(abbonamento.keys.auth);
  const temp = prova?.chiaveTemp ?? await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', temp.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const segreto = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, temp.privateKey, 256));

  const prkKey = await hmac(auth, segreto);
  const ikm = await hmac(prkKey, unisci(enc.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])));
  const sale = prova?.sale ?? crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(sale, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);

  const chiaveAes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const chiaro = unisci(enc.encode(testo), new Uint8Array([2])); // 2 = ultimo (e unico) blocco
  const cifrato = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, chiaveAes, chiaro));

  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return unisci(sale, rs, new Uint8Array([asPub.length]), asPub, cifrato);
}

// Manda un messaggio push. Restituisce lo stato HTTP del servizio push (201 = consegnato a Google).
export async function mandaPush(env, abbonamento, messaggio, ttlSecondi, fai = fetch) {
  const k = await chiavi(env);
  const corpo = await cifra(abbonamento, JSON.stringify(messaggio));
  const r = await fai(abbonamento.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await firmaVapid(k, abbonamento.endpoint),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(Math.max(60, Math.round(ttlSecondi))),
      Urgency: 'high',
    },
    body: corpo,
  });
  return r.status;
}

// ------------------------------------------------------------ archivio
// Ogni telefono ha la sua voce "tel:<id>" con iscrizione + promemoria, e "indice" elenca i telefoni.
// L'app manda ogni volta iscrizione e promemoria insieme: il servizio scrive senza dover prima leggere.
// (21/12: KV può far leggere per qualche secondo una copia vecchia; con la vecchia voce unica "telefoni"
// un elenco mandato subito dopo l'iscrizione veniva rifiutato come "telefono non iscritto".)
const chiaveTel = (id) => `tel:${id}`;
const leggiIndice = async (env) => (await env.NOTIFICHE.get('indice', 'json')) ?? [];
const leggiTel = (env, id) => env.NOTIFICHE.get(chiaveTel(id), 'json');
const scriviTel = (env, id, tel) => env.NOTIFICHE.put(chiaveTel(id), JSON.stringify(tel));

// aggiunge il telefono all'indice (se non c'è già); false se si superano i telefoni ammessi
async function inIndice(env, id) {
  const indice = await leggiIndice(env);
  if (indice.includes(id)) return true;
  if (indice.length >= MAX_DISPOSITIVI) return false;
  await env.NOTIFICHE.put('indice', JSON.stringify([...indice, id]));
  return true;
}

async function togliTelefono(env, id) {
  await env.NOTIFICHE.delete(chiaveTel(id));
  const indice = await leggiIndice(env);
  if (indice.includes(id)) await env.NOTIFICHE.put('indice', JSON.stringify(indice.filter((x) => x !== id)));
}

function abbonamentoValido(a) {
  if (!valido(a?.endpoint, 1000) || !a.endpoint.startsWith('https://') || !valido(a?.keys?.p256dh, 200) || !valido(a?.keys?.auth, 100)) return null;
  return { endpoint: a.endpoint, keys: { p256dh: a.keys.p256dh, auth: a.keys.auth } };
}

const valido = (s, max = 100) => typeof s === 'string' && s.length > 0 && s.length <= max;

export function promemoriaPuliti(lista) {
  if (!Array.isArray(lista)) return null;
  // qualsiasi tipo scritto in minuscolo (appuntamento, ripasso, frasi, esito, richiamo, …): il testo lo
  // scrive il telefono, quindi per un tipo di promemoria nuovo non serve cambiare questo servizio (21/12)
  const tipoValido = (t) => typeof t === 'string' && /^[a-z_]{1,20}$/.test(t);
  return lista
    .filter((p) => p && valido(p.codice, 80) && tipoValido(p.tipo) && Number.isFinite(p.quando))
    .slice(0, MAX_PROMEMORIA)
    .map((p) => ({ codice: p.codice, tipo: p.tipo, quando: Math.round(p.quando) }));
}

// ------------------------------------------------------------ backup cifrati
// Un posto per ogni giorno della settimana ("backup:<archivio>:0…6"): il lunedì nuovo prende il posto del lunedì vecchio.
// Il nome dell'archivio è un codice segreto ricavato dalla password: chi non ha la password non lo può indovinare.
const archivioValido = (a) => typeof a === 'string' && /^[0-9a-f]{64}$/.test(a);
const chiaveBackup = (a, slot) => `backup:${a}:${slot}`;

async function gestisciBackup(request, env, percorso) {
  const kv = env.NOTIFICHE;
  if (percorso === '/backup/salva') {
    const archivio = request.headers.get('X-Archivio');
    const giorno = request.headers.get('X-Giorno') ?? '';
    const slot = /^\d{4}-\d{2}-\d{2}$/.test(giorno) ? new Date(`${giorno}T12:00:00Z`).getUTCDay() : NaN;
    if (!archivioValido(archivio) || !Number.isInteger(slot)) return risposta({ errore: 'richiesta non valida' }, 400);
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BYTE_BACKUP) return risposta({ errore: 'backup troppo grande' }, 413);
    const corpo = await request.arrayBuffer();
    if (corpo.byteLength > MAX_BYTE_BACKUP) return risposta({ errore: 'backup troppo grande' }, 413);
    // solo il formato dell'app ("FBK1"), mai dati in chiaro
    if (corpo.byteLength < 32 || new TextDecoder().decode(corpo.slice(0, 4)) !== 'FBK1') return risposta({ errore: 'formato non valido' }, 400);
    const archivi = (await kv.get('backup-indice', 'json')) ?? [];
    if (!archivi.includes(archivio)) {
      if (archivi.length >= MAX_ARCHIVI) return risposta({ errore: 'troppi archivi' }, 403);
      await kv.put('backup-indice', JSON.stringify([...archivi, archivio]));
    }
    await kv.put(chiaveBackup(archivio, slot), corpo, { metadata: { giorno, quando: Date.now(), byte: corpo.byteLength } });
    return risposta({ ok: true, byte: corpo.byteLength });
  }

  let dati;
  try { dati = await request.json(); } catch { return risposta({ errore: 'dati non leggibili' }, 400); }
  const archivio = dati?.archivio;
  if (!archivioValido(archivio)) return risposta({ errore: 'richiesta non valida' }, 400);

  if (percorso === '/backup/elenco') {
    const { keys } = await kv.list({ prefix: `backup:${archivio}:` });
    const backup = keys.map((k) => ({ slot: Number(k.name.split(':')[2]), ...k.metadata })).sort((a, b) => b.quando - a.quando);
    return risposta({ backup });
  }
  if (percorso === '/backup/leggi') {
    if (!Number.isInteger(dati.slot) || dati.slot < 0 || dati.slot > 6) return risposta({ errore: 'richiesta non valida' }, 400);
    const corpo = await kv.get(chiaveBackup(archivio, dati.slot), 'arrayBuffer');
    if (!corpo) return risposta({ errore: 'backup non trovato' }, 404);
    return new Response(corpo, { headers: { ...CORS, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } });
  }
  if (percorso === '/backup/elimina') {
    for (let slot = 0; slot < 7; slot++) await kv.delete(chiaveBackup(archivio, slot));
    const archivi = (await kv.get('backup-indice', 'json')) ?? [];
    if (archivi.includes(archivio)) await kv.put('backup-indice', JSON.stringify(archivi.filter((a) => a !== archivio)));
    return risposta({ ok: true });
  }
  return risposta({ errore: 'non trovato' }, 404);
}

// ------------------------------------------------------------ richieste dall'app
const risposta = (dati, stato = 200) => new Response(JSON.stringify(dati), {
  status: stato,
  headers: { ...CORS, 'Content-Type': 'application/json' },
});

export async function gestisci(request, env, fai = fetch) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);

  if (request.method === 'GET' && url.pathname === '/chiave') {
    return risposta({ chiave: (await chiavi(env)).pubblica });
  }
  if (request.method === 'GET' && url.pathname === '/') {
    return risposta({ servizio: 'Agente Folletto - notifiche', ok: true });
  }
  if (request.method !== 'POST') return risposta({ errore: 'non trovato' }, 404);

  if (url.pathname.startsWith('/backup/')) return gestisciBackup(request, env, url.pathname);

  let dati;
  try { dati = await request.json(); } catch { return risposta({ errore: 'dati non leggibili' }, 400); }
  if (!valido(dati?.dispositivo, 64)) return risposta({ errore: 'dispositivo mancante' }, 400);
  const id = dati.dispositivo;

  if (url.pathname === '/iscrivi' || url.pathname === '/promemoria') {
    let lista = [];
    if (url.pathname === '/promemoria') {
      lista = promemoriaPuliti(dati.promemoria);
      if (!lista) return risposta({ errore: 'elenco non valido' }, 400);
    }
    let abbonamento = dati.abbonamento == null ? null : abbonamentoValido(dati.abbonamento);
    if (dati.abbonamento != null && !abbonamento) return risposta({ errore: 'abbonamento non valido' }, 400);
    if (!abbonamento) {
      if (url.pathname === '/iscrivi') return risposta({ errore: 'abbonamento non valido' }, 400);
      // app vecchia che manda solo l'elenco: serve l'iscrizione già salvata
      abbonamento = (await leggiTel(env, id))?.abbonamento;
      if (!abbonamento) return risposta({ errore: 'telefono non iscritto' }, 404);
    }
    if (!(await inIndice(env, id))) return risposta({ errore: 'troppi telefoni iscritti' }, 403);
    await scriviTel(env, id, { abbonamento, promemoria: lista, aggiornato: Date.now() });
    return risposta({ ok: true, promemoria: lista.length });
  }

  if (url.pathname === '/prova') {
    const abbonamento = abbonamentoValido(dati.abbonamento) ?? (await leggiTel(env, id))?.abbonamento;
    if (!abbonamento) return risposta({ errore: 'telefono non iscritto' }, 404);
    const stato = await mandaPush(env, abbonamento, { tipo: 'prova', quando: Date.now() }, 600, fai);
    return risposta({ ok: stato < 300, stato });
  }

  if (url.pathname === '/disiscrivi') {
    await togliTelefono(env, id);
    return risposta({ ok: true });
  }

  return risposta({ errore: 'non trovato' }, 404);
}

// ------------------------------------------------------------ ogni minuto
// I promemoria già mandati si annotano in una voce separata ("mandati"): così questa attività
// non riscrive mai l'elenco mandato dall'app (KV può far leggere per qualche secondo una copia vecchia,
// e riscrivendola si perderebbe un promemoria appena aggiunto da Dani).
const chiaveMandato = (id, p) => `${id}|${p.tipo}|${p.codice}|${p.quando}`;

export async function ogniMinuto(env, adesso = Date.now(), fai = fetch) {
  const giaMandati = (await env.NOTIFICHE.get('mandati', 'json')) ?? {};
  const fatti = [];
  for (const id of await leggiIndice(env)) {
    const tel = await leggiTel(env, id);
    if (!tel) continue;
    for (const p of tel.promemoria ?? []) {
      if (p.quando > adesso + ANTICIPO_MS) continue; // non ancora
      if (adesso - p.quando > RITARDO_MASSIMO_MS) continue; // troppo vecchio: non si manda più
      const ch = chiaveMandato(id, p);
      if (giaMandati[ch]) continue;
      // se il telefono è spento o senza rete, Google tiene il messaggio al massimo 30 minuti
      const stato = await mandaPush(env, tel.abbonamento, p, 30 * 60, fai);
      giaMandati[ch] = adesso;
      fatti.push({ id, codice: p.codice, tipo: p.tipo, stato });
      if (stato === 404 || stato === 410) { await togliTelefono(env, id); break; } // iscrizione scaduta: l'app si reiscrive da sola
    }
  }
  if (fatti.length) {
    for (const [ch, t] of Object.entries(giaMandati)) if (adesso - t > 24 * 3600 * 1000) delete giaMandati[ch];
    await env.NOTIFICHE.put('mandati', JSON.stringify(giaMandati));
  }
  return fatti;
}

export default {
  fetch: (request, env) => gestisci(request, env),
  scheduled: (evento, env, ctx) => { ctx.waitUntil(ogniMinuto(env)); },
};
