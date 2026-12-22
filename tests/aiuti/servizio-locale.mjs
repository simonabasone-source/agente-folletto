// Il programma VERO di Cloudflare (cloudflare/worker.js) fatto girare in locale per le prove del telefono simulato.
// Stampa la porta. GET /_kv = cosa c'è nell'archivio (solo per le prove).
import http from 'node:http';
import { gestisci } from '../../cloudflare/worker.js';
import { kvFinto } from './kv-finto.mjs';

const env = { NOTIFICHE: kvFinto() };
http.createServer(async (req, res) => {
  if (req.url === '/_kv') {
    const voci = [...env.NOTIFICHE.m].map(([k, x]) => ({ k, metadata: x.metadata, latin1: typeof x.v === 'string' ? x.v : Buffer.from(x.v).toString('latin1') }));
    res.end(JSON.stringify(voci)); return;
  }
  const pezzi = [];
  for await (const p of req) pezzi.push(p);
  const r = await gestisci(new Request(`http://servizio${req.url}`, {
    method: req.method, headers: req.headers, body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? undefined : Buffer.concat(pezzi),
  }), env, async () => new Response(null, { status: 201 }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(0, '127.0.0.1', function pronto() { console.log(this.address().port); });
