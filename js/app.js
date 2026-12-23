// Interfaccia dell'app. Usa: parser (capire le frasi), db (salvare), stats (numeri), agenda.
import { analizza } from './parser/index.js';
import { isoDate, isoTime, dataEstesa, dataBreve, addDays } from './parser/dates.js';
import * as db from './db.js';
import { statistiche, riepilogoCondominio, testoRiepilogoCondominio, riepilogoVia } from './stats.js';
import { vociAgenda, daFissare, sovrapposizioni, raggruppaPerGiorno, appuntamentiDelGiorno } from './agenda.js';
import { istantanea, differenze, parti, nuovaSegnalazione } from './segnalazioni.js';
import { raggruppaPerVia, chiaveVia, giorniRecenti, filtraGruppi, toccaFiltro } from './raggruppa.js';
import { novitaDaMostrare, nonLette } from './notifiche.js';
import { candidati, applica, correggiCivico, civicoDalNome, soloCivico } from './aggiorna.js';
import { promemoriaDaProgrammare, ANTICIPO_MINUTI, ORA_FRASI } from './promemoria.js';
import * as push from './push.js';
import * as backup from './backup.js';
import { daAggiornare, rifissato, analizzaEsito, dataRichiamo, RISULTATI, RICHIAMO_BASE_MESI, CON_RICHIAMO, mesiDopo } from './esito.js';
import { grigliaMese, spostaMese, eventiDelGiorno, segniDelMese, NOMI_MESI, INIZIALI } from './calendario.js';
import { nuovoErrore, aggiungi, daMandare, messaggioErrori, AVVISO_NON_SALVATO, AVVISO_SALVATO_MA, AVVISO_GENERICO, AVVISO_NOTIFICHE_TELEFONO, AVVISO_NOTIFICHE_SERVIZIO } from './errori.js';

const VERSIONE_APP = '1.17.0 (Step 2)';
const NUMERO_VERSIONE = VERSIONE_APP.split(' ')[0];

const stato = {
  vista: 'giro',
  ctx: { comune: null, via: null, civico: null, condominio: null },
  contatti: [],
  posizioni: [],
  correzioni: [],
  coda: [],
  dettaglioNumeri: false,
  calMese: null, // mese mostrato nel calendario dell'Agenda (null = questo mese)
  calGiorno: null, // giorno scelto nel calendario (null = oggi)
  tendine: {}, // chiave via -> aperta/chiusa scelta da Dani
  giornoVisto: null, // null = oggi; altrimenti un giorno precedente scelto con i tasti sopra la lista
  filtro: [], // filtri per tipo sopra la lista (Dani 04/12), anche più insieme (Dani 22/12): assente, non_interessato, appuntamento, ripassare. Vuoto = tutti
  tendineFiltro: {}, // con un filtro le vie partono aperte: qui quelle che Dani chiude, finché non cambia filtro o giorno
  notifiche: [], // campanella: {id, tipo, titolo, righe, quando, letta}
  protetto: false,
  errori: [], // errori dell'app da mandare a Simona (Simona 01/12)
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oggi = () => isoDate(new Date());
const ETICHETTA = { appuntamento: 'Appuntamento', ripassare: 'Ripassare', non_interessato: 'Non interessato', assente: 'Assente', null: 'Da scegliere' };
const ETICHETTA_AGENDA = { appuntamento: 'Appuntamento', ripasso: 'Ripasso', richiamo: 'Richiamare' };
const prefissoOra = (t) => ({ dopo: 'dopo le ', verso: 'verso le ', prima: 'prima delle ' }[t] ?? '');

// ---------------------------------------------------------------- avvio
async function avvio() {
  stato.contatti = await db.tutti('contatti');
  stato.posizioni = await db.tutti('posizioni');
  stato.correzioni = await db.tutti('correzioni');
  stato.ctx = await db.leggiMeta('ctx', stato.ctx);
  stato.protetto = await db.proteggiArchivio();

  document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => vai(b.dataset.vista)));
  stato.notifiche = await db.leggiMeta('notifiche', []);
  stato.errori = [...(await db.leggiMeta('errori', [])), ...stato.errori];
  await registraNovita();
  collegaListe();
  render();
  ripristinaBozzaDettatura();

  if ('serviceWorker' in navigator) {
    const avevaVersione = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then((reg) => {
      // senza rete il controllo fallisce: non è un guasto, si riprova al prossimo giro (15 min o telefono ripreso in mano)
      reg.update().catch(() => {});
      // controlla gli aggiornamenti ogni 15 minuti e ogni volta che Dani riprende in mano il telefono
      setInterval(() => reg.update().catch(() => {}), 15 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') { reg.update().catch(() => {}); aggiornaPromemoria(); programmaBackup(); rinfrescaDaAggiornare(); }
        // Dani chiude l'app o blocca il telefono: quello che è cambiato parte subito, senza aspettare
        else if (push.configurato()) mandaPromemoria();
      });
    }).catch(() => {});
    // nuova versione installata: notifica nella campanella (mai ricarica automatica)
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (avevaVersione) segnalaAggiornamento(); });
  }
  window.addEventListener('online', () => { aggiornaPromemoria(); programmaBackup(); });
  // Step 2: tocco sulla notifica "Com'è andata?" → si apre la scheda dell'esito di quell'appuntamento
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.apri === 'esito') apriEsitoDaId(e.data.id); });
  }
  const daNotifica = new URLSearchParams(location.search).get('esito');
  if (daNotifica) { history.replaceState(null, '', location.pathname); apriEsitoDaId(daNotifica); }
  window.__folletto = { segnalaAggiornamento, stato, registraErrore, apriEsitoDaId }; // usato dalle prove automatiche
}

// ---------------------------------------------------------------- campanella
async function salvaNotifiche() {
  stato.notifiche = stato.notifiche.slice(0, 30);
  await db.scriviMeta('notifiche', stato.notifiche);
  disegnaCampanella();
}

async function registraNovita() {
  const vista = await db.leggiMeta('ultimaVersioneVista', null);
  const nuove = novitaDaMostrare(vista, NUMERO_VERSIONE);
  for (const n of nuove.reverse()) {
    stato.notifiche.unshift({ id: db.nuovoId(), tipo: 'novita', titolo: `Novità della versione ${n.versione}`, righe: n.righe, quando: new Date().toISOString(), letta: false });
  }
  // l'aggiornamento è avvenuto: la notifica "versione pronta" non serve più
  stato.notifiche = stato.notifiche.filter((n) => n.tipo !== 'aggiornamento');
  await db.scriviMeta('ultimaVersioneVista', NUMERO_VERSIONE);
  await db.scriviMeta('notifiche', stato.notifiche);
}

async function segnalaAggiornamento() {
  if (stato.notifiche.some((n) => n.tipo === 'aggiornamento')) return;
  stato.notifiche.unshift({ id: db.nuovoId(), tipo: 'aggiornamento', titolo: 'Nuova versione pronta', righe: ['Tocca Aggiorna quando sei tra un citofono e l\'altro.'], quando: new Date().toISOString(), letta: false });
  await salvaNotifiche();
}

function disegnaCampanella() {
  const b = $('#campanella');
  if (!b) return;
  const n = nonLette(stato.notifiche);
  const pronta = stato.notifiche.some((x) => x.tipo === 'aggiornamento');
  b.classList.toggle('pronta', pronta);
  b.innerHTML = `<span aria-hidden="true">🔔</span>${n ? `<span class="pallino">${n}</span>` : ''}`;
  b.setAttribute('aria-label', n ? `Notifiche: ${n} nuove` : 'Notifiche');
}

function apriNotifiche() {
  const p = $('#pannello-notifiche');
  const lista = stato.notifiche;
  p.innerHTML = `
    <div class="contenuto">
      <div class="testata"><b>Notifiche</b><button type="button" class="secondario" id="n-chiudi">Chiudi</button></div>
      ${lista.length ? lista.map((n) => `
        <div class="notifica ${n.letta ? '' : 'nuova'} n-${n.tipo}">
          <div class="titolo">${esc(n.titolo)}</div>
          ${n.righe.map((r) => `<p>${esc(r)}</p>`).join('')}
          <div class="n-ora">${esc(dataBreve(isoDate(new Date(n.quando))))} ${esc(isoTime(new Date(n.quando)))}</div>
          ${n.tipo === 'aggiornamento' ? '<button type="button" class="conferma" id="n-aggiorna">Aggiorna</button>' : ''}
        </div>`).join('') : '<p class="vuoto">Nessuna notifica.</p>'}
    </div>`;
  p.hidden = false;
  $('#n-chiudi').addEventListener('click', chiudiNotifiche);
  $('#n-aggiorna')?.addEventListener('click', aggiornaOra);
  stato.notifiche = stato.notifiche.map((n) => ({ ...n, letta: true }));
  salvaNotifiche();
}

function chiudiNotifiche() {
  $('#pannello-notifiche').hidden = true;
  $('#pannello-notifiche').innerHTML = '';
}

// Ricarica conservando quello che Dani stava dettando.
function aggiornaOra() {
  const testo = $('#testo')?.value ?? '';
  try { if (testo.trim()) sessionStorage.setItem('bozzaDettatura', testo); } catch { /* niente */ }
  location.reload();
}

function ripristinaBozzaDettatura() {
  try {
    const t = sessionStorage.getItem('bozzaDettatura');
    if (t && $('#testo')) { $('#testo').value = t; sessionStorage.removeItem('bozzaDettatura'); }
  } catch { /* niente */ }
}

function vai(vista) {
  stato.vista = vista;
  $('#toast').hidden = true;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('attivo', b.dataset.vista === vista));
  render();
  window.scrollTo(0, 0);
}

function render() {
  const app = $('#app');
  if (stato.vista === 'giro') { app.innerHTML = htmlGiro(); collegaGiro(); aggiornaGiro(); }
  if (stato.vista === 'agenda') { app.innerHTML = htmlAgenda(); }
  if (stato.vista === 'menu') { app.innerHTML = htmlMenu(); collegaMenu(); }
  aggiornaPromemoria();
  programmaBackup();
}

// ---------------------------------------------------------------- backup automatico cifrato (v1.14.0)
// Parte da solo mentre Dani usa l'app: al massimo ogni 2 ore e solo se è cambiato qualcosa.
// (Un'app web chiusa non può lavorare di notte: per questo il backup si fa durante il giorno.)
let timerBackup = null;
function programmaBackup() {
  if (!backup.configurato()) return;
  clearTimeout(timerBackup);
  // aspetta qualche secondo di calma: non deve rallentare Dani mentre detta
  timerBackup = setTimeout(async () => {
    try {
      const r = await backup.faiBackup();
      if (r !== 'spento' && r !== 'presto') await avvisaBackupVecchio();
    } catch { /* si riprova al prossimo giro */ }
    disegnaBackupMenu();
  }, window.__attesaBackup ?? 5000);
}

// backup fermo da più di 3 giorni: una riga nella campanella (una sola), che sparisce quando torna a funzionare
async function avvisaBackupVecchio() {
  const vecchio = backup.daAvvisare(await backup.leggiStato());
  const presente = stato.notifiche.some((n) => n.tipo === 'backup');
  if (vecchio === presente) return;
  if (vecchio) stato.notifiche.unshift({ id: db.nuovoId(), tipo: 'backup', titolo: 'Backup fermo da più di 3 giorni', righe: ['Quando hai rete apri Menu e tocca "Fai il backup adesso". Se non va, dillo a Simona.'], quando: new Date().toISOString(), letta: false });
  else stato.notifiche = stato.notifiche.filter((n) => n.tipo !== 'backup');
  await salvaNotifiche();
}

const quandoTesto = (ms) => `${dataBreve(isoDate(new Date(ms)))} ${isoTime(new Date(ms))}`;
function motivoErrore(e) {
  if (e?.stato === 404 || e?.stato === 400) return 'Il servizio dei backup non è ancora pronto: dillo a Simona.';
  if (e?.stato) return `Il servizio dei backup ha risposto con un errore (${e.stato}): dillo a Simona.`;
  return 'Non riesco a collegarmi: controlla di avere rete e riprova.';
}

async function disegnaBackupMenu() {
  if (!$('#m-backup')) return;
  const s = await backup.leggiStato();
  const box = $('#m-backup');
  if (!box) return;
  if (!s) {
    box.innerHTML = `<button class="menu-voce" id="m-backup-attiva" style="border:2px solid var(--verde);font-weight:700">Attiva il backup automatico</button>
      <p class="nota">Se perdi o rompi il telefono, ritrovi clienti e appuntamenti su quello nuovo. I dati partono già cifrati: senza la tua password non li legge nessuno.</p>
      <button class="menu-voce" id="m-backup-recupera">Recupera i dati da un backup</button>`;
  } else {
    const rosso = s.errore || backup.daAvvisare(s);
    const riga = `${s.riuscito ? `Ultimo backup: ${quandoTesto(s.riuscito)}.` : 'Nessun backup ancora fatto.'}${s.errore ? ` Ultimo tentativo non riuscito (${quandoTesto(s.errore.quando)}): riprovo da solo.` : ''}`;
    box.innerHTML = `<p class="nota"><b>✓ Backup automatico attivo</b></p>
      <p class="nota" id="m-backup-stato"${rosso ? ' style="color:var(--rosso-testo)"' : ''}>${esc(riga)}</p>
      <button class="menu-voce" id="m-backup-ora">Fai il backup adesso</button>
      <button class="menu-voce" id="m-backup-recupera">Recupera i dati da un backup</button>
      <button class="menu-voce" id="m-backup-attiva">Cambia la password del backup</button>`;
  }
  $('#m-backup-attiva').addEventListener('click', attivaBackup);
  $('#m-backup-recupera').addEventListener('click', () => recuperaBackup());
  $('#m-backup-ora')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const r = await backup.faiBackup({ subito: true }).catch(() => 'errore');
    const st = await backup.leggiStato();
    toast({ fatto: 'Backup fatto.', vuoto: 'Non c\'è ancora nessun contatto da salvare.', 'senza-rete': 'Sei senza rete: lo faccio appena torna.' }[r] ?? motivoErrore(st?.errore));
    await avvisaBackupVecchio();
    disegnaBackupMenu();
  });
}

// finestra a tutta larghezza con un messaggio di stato; `azione` restituisce null = fatto, chiudi · '' = resta aperta (passo successivo) · testo = errore da mostrare
function finestraBackup(html, azione) {
  const d = document.createElement('dialog');
  d.className = 'dialog-backup';
  d.innerHTML = `<form>${html}<p class="nota" id="b-esito" role="status"></p>
    <div style="display:flex;gap:8px;margin-top:8px"><button type="button" class="secondario" id="b-annulla" style="flex:1">Annulla</button>
    <button type="submit" class="conferma" id="b-ok" style="flex:2">Continua</button></div></form>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  d.querySelector('#b-annulla').addEventListener('click', () => d.close());
  d.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const ok = d.querySelector('#b-ok'), esito = d.querySelector('#b-esito');
    ok.disabled = true; esito.style.color = ''; esito.textContent = 'Un momento…';
    let errore;
    try { errore = await azione(d); } catch (err) { errore = 'stato' in err || err instanceof TypeError ? motivoErrore(err) : err.message; }
    if (errore === null) { d.close(); return; }
    esito.style.color = errore ? 'var(--rosso-testo)' : ''; esito.textContent = errore; ok.disabled = false;
  });
  d.showModal();
  return d;
}

function attivaBackup() {
  const d = finestraBackup(`
    <p class="via-nome" style="margin:0 4px 8px">Password del backup</p>
    <p class="nota"><b>Scrivila su carta e tienila a casa, non nel telefono.</b> Se perdi il telefono e anche la password, i dati non li recupera nessuno, nemmeno Simona.</p>
    <label class="campo"><span>Puoi tenere questa o scriverne una tua</span><textarea name="password" rows="2" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label>
    <label class="spunta"><input type="checkbox" name="scritta"> L'ho scritta su carta</label>`, async (dlg) => {
    const f = new FormData(dlg.querySelector('form'));
    const problema = backup.problemaPassword(f.get('password'));
    if (problema) return problema;
    if (!f.get('scritta')) return 'Prima scrivila su carta, poi metti la spunta.';
    const chiavi = await backup.ricavaChiavi(f.get('password'));
    const attuale = await backup.leggiStato();
    // telefono nuovo + password vecchia: c'è già un backup, non va coperto con un'app quasi vuota
    if (attuale?.archivio !== chiavi.archivio && (await backup.elenco(chiavi.archivio)).length) {
      return 'Con questa password c\'è già un backup. Tocca Annulla e poi "Recupera i dati da un backup".';
    }
    await backup.accendi(chiavi);
    const r = await backup.faiBackup({ subito: true });
    toast(r === 'fatto' ? 'Backup attivo: il primo è già fatto.' : r === 'vuoto' ? 'Backup attivo: parte col primo contatto.' : 'Backup attivo: il primo parte appena possibile.');
    disegnaBackupMenu();
    return null;
  });
  d.querySelector('textarea').value = backup.proponiPassword();
}

function recuperaBackup() {
  let chiavi = null, lista = null, dati = null;
  finestraBackup(`
    <p class="via-nome" style="margin:0 4px 8px">Recupera i dati</p>
    <div id="b-passo"><label class="campo"><span>La password scritta sul foglio</span><textarea name="password" rows="2" autocomplete="off" autocapitalize="none" spellcheck="false"></textarea></label>
    <p class="nota">Maiuscole e accenti non contano.</p></div>`, async (dlg) => {
    const passo = dlg.querySelector('#b-passo');
    const avanti = (html, tasto) => { passo.innerHTML = html; dlg.querySelector('#b-ok').textContent = tasto; };
    if (!lista) {
      const p = new FormData(dlg.querySelector('form')).get('password');
      chiavi = await backup.ricavaChiavi(p);
      const trovati = await backup.elenco(chiavi.archivio);
      if (!trovati.length) return 'Nessun backup con questa password. Ricontrolla le parole sul foglio, una per una.';
      lista = trovati;
      avanti(`<p class="nota">Scegli il giorno. Di solito va bene il primo.</p>${lista.map((b, i) => `<label class="spunta"><input type="radio" name="slot" value="${b.slot}" ${i ? '' : 'checked'}> ${esc(quandoTesto(b.quando))}</label>`).join('')}`, 'Continua');
      return '';
    }
    if (!dati) {
      dati = await backup.scarica(chiavi, Number(new FormData(dlg.querySelector('form')).get('slot')));
      const qui = stato.contatti.length;
      avanti(`<p>Nel backup ci sono <b>${dati.contatti.length} contatti</b>.</p>${qui ? `<p class="nota" style="color:var(--rosso-testo)">Su questo telefono ce ne sono già ${qui}: quelli presenti anche nel backup tornano com'erano allora. Quelli nuovi restano.</p>` : ''}`, 'Recupera');
      return '';
    }
    await db.importa(dati);
    await rileggiTutto();
    // da qui in poi anche questo telefono fa il backup, con la stessa password
    if ((await backup.leggiStato())?.archivio !== chiavi.archivio) await backup.accendi(chiavi);
    toast(`Recuperati ${dati.contatti.length} contatti.`);
    render();
    return null;
  });
}

// dopo un recupero o un'importazione la memoria dell'app va riletta dal database
async function rileggiTutto() {
  stato.contatti = await db.tutti('contatti');
  stato.posizioni = await db.tutti('posizioni');
  stato.correzioni = await db.tutti('correzioni');
  stato.ctx = await db.leggiMeta('ctx', stato.ctx);
  // "nuova versione" e "backup fermo" riguardavano il telefono di allora
  stato.notifiche = (await db.leggiMeta('notifiche', stato.notifiche)).filter((n) => !['aggiornamento', 'backup'].includes(n.tipo));
  stato.errori = await db.leggiMeta('errori', stato.errori);
}

// ---------------------------------------------------------------- notifiche vere (v1.10.0)
// Dopo ogni modifica (ogni render) l'elenco dei promemoria viene ricalcolato e, se è cambiato,
// mandato al servizio Cloudflare: solo codice casuale, tipo e ora. Senza rete si riprova dopo.
// Se l'invio non riesce (niente campo, servizio lento) si riprova da soli: dopo 30 s, 1, 2, 5 e poi ogni 10 minuti
// (21/12: un invio fallito non veniva più ripetuto finché l'app non si riapriva, e l'avviso delle 13:00 non è partito).
const RIPROVE_MS = [30e3, 60e3, 120e3, 300e3, 600e3];
let timerPromemoria = null, timerRiprova = null, tentativi = 0;
function aggiornaPromemoria(subito = false) {
  if (!push.configurato()) return;
  clearTimeout(timerPromemoria);
  timerPromemoria = setTimeout(mandaPromemoria, subito ? 0 : 500);
}

async function mandaPromemoria() {
  clearTimeout(timerPromemoria);
  let esito;
  try {
    const frasi = daSegnalare().length;
    const lista = promemoriaDaProgrammare(stato.contatti, frasi, new Date());
    esito = await push.sincronizza(lista, { frasi, anticipo: ANTICIPO_MINUTI });
  } catch { esito = 'errore'; }
  clearTimeout(timerRiprova);
  if (esito === 'errore' || esito === 'senza-rete') {
    const attesa = (window.__ritardoRiprova ?? null) ?? RIPROVE_MS[Math.min(tentativi, RIPROVE_MS.length - 1)];
    tentativi += 1;
    timerRiprova = setTimeout(mandaPromemoria, attesa);
  } else {
    tentativi = 0;
  }
  if ($('#m-notifiche-invio')) disegnaNotificheMenu();
}

// ---------------------------------------------------------------- giro
function testoPosizione() {
  const { comune, via, civico, condominio } = stato.ctx;
  if (!comune && !via && !condominio && !civico) return 'Tocca per impostare paese e via';
  let t = [via, comune].filter(Boolean).join(' · ') || 'Via non detta';
  if (condominio) t += ` · condominio civico ${condominio.civico} (${condominio.campanelli ?? '?'} campanelli)`;
  else if (civico) t += ` · civico ${civico}`;
  return t;
}

function htmlGiro() {
  return `
    <div class="testata-giro">
      <button class="posizione" id="btn-pos"><small>Sei in</small><strong id="pos"></strong></button>
      <button class="campanella" id="campanella" type="button" aria-label="Notifiche"></button>
    </div>
    <div id="da-aggiornare"></div>
    <div class="contatori" id="contatori"></div>
    <div id="dettaglio-num"></div>
    <div class="dettatura">
      <textarea id="testo" rows="3" placeholder="Tocca qui, poi il microfono della tastiera e detta…" autocapitalize="sentences" enterkeyhint="send"></textarea>
      <div class="riga">
        <button class="svuota" id="svuota" type="button">Svuota</button>
        <button class="invia" id="invia" type="button">Invia</button>
      </div>
      <p class="aiuto">«Civico 12 Rossi assente» · «Adesso via Roma» · «Civico 30 condominio 12 campanelli»</p>
    </div>
    <div class="giorni" id="giorni"></div>
    <div class="filtri" id="filtri"></div>
    <h2 id="titolo-lista">Oggi</h2>
    <div id="lista-oggi"></div>`;
}

function collegaGiro() {
  $('#invia').addEventListener('click', invia);
  $('#svuota').addEventListener('click', () => { $('#testo').value = ''; $('#testo').focus(); });
  $('#testo').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); invia(); } });
  $('#btn-pos').addEventListener('click', modificaPosizione);
  $('#campanella').addEventListener('click', apriNotifiche);
  disegnaCampanella();
  $('#contatori').addEventListener('click', () => { stato.dettaglioNumeri = !stato.dettaglioNumeri; aggiornaGiro(); });
  $('#da-aggiornare').addEventListener('click', () => {
    const lista = daAggiornare(stato.contatti);
    if (lista.length === 1) apriEsito(lista[0]); else if (lista.length) vai('agenda');
  });
  $('#giorni').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-giorno]');
    if (!b) return;
    stato.giornoVisto = b.dataset.giorno === oggi() ? null : b.dataset.giorno;
    stato.tendineFiltro = {};
    aggiornaGiro();
  });
  $('#filtri').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-filtro]');
    if (!b) return;
    // ogni tocco aggiunge o toglie un tipo; tolto l'ultimo si torna a "Tutti"
    stato.filtro = toccaFiltro(stato.filtro, b.dataset.filtro);
    stato.tendineFiltro = {};
    aggiornaGiro();
  });
}

const NOME_FILTRO = { tutti: 'Tutti', assente: 'Assenti', non_interessato: 'Non interessati', appuntamento: 'Appuntamenti', ripassare: 'Ripassi' };
// sui tasti nomi corti come nei contatori in alto: così stanno tutti sullo schermo, senza scorrere di lato
const TASTO_FILTRO = { tutti: 'Tutti', assente: 'Assenti', non_interessato: 'Non int.', appuntamento: 'Appuntam.', ripassare: 'Ripassi' };

function etichettaGiorno(g) {
  const o = oggi();
  if (g === o) return 'Oggi';
  if (g === addDays(o, -1)) return 'Ieri';
  return dataBreve(g);
}

function disegnaStriscia() {
  // Step 2: una striscia, non una finestra che si apre da sola (non deve fermarlo davanti a un citofono)
  const nAgg = daAggiornare(stato.contatti).length;
  $('#da-aggiornare').innerHTML = nAgg
    ? `<button type="button" class="striscia-esito">${nAgg === 1 ? '1 appuntamento da aggiornare' : `${nAgg} appuntamenti da aggiornare`}: com'è andata? ›</button>`
    : '';
}

// Dani riapre l'app dopo un appuntamento: "com'è andata?" deve esserci già, senza toccare altro (22/12)
function rinfrescaDaAggiornare() {
  if (stato.vista === 'giro' && $('#da-aggiornare')) disegnaStriscia();
  else if (stato.vista === 'agenda' && $('#scheda').hidden) { const y = window.scrollY; render(); window.scrollTo(0, y); }
}

function aggiornaGiro() {
  if (stato.vista !== 'giro') return;
  $('#pos').textContent = testoPosizione();
  disegnaStriscia();
  const giorni = giorniRecenti(stato.contatti, stato.posizioni, oggi());
  // un giorno scelto dal calendario dell'Agenda può essere più vecchio degli ultimi 7 lavorati: si aggiunge il suo tasto
  if (stato.giornoVisto && !giorni.includes(stato.giornoVisto)) {
    const haDati = [...stato.contatti, ...stato.posizioni].some((x) => x.giorno === stato.giornoVisto);
    if (haDati) giorni.push(stato.giornoVisto); else stato.giornoVisto = null;
  }
  const giorno = stato.giornoVisto ?? oggi();
  const passato = giorno !== oggi();
  $('#giorni').innerHTML = giorni.length > 1
    ? giorni.map((g) => `<button type="button" data-giorno="${g}" class="${g === giorno ? 'scelto' : ''}">${esc(etichettaGiorno(g))}</button>`).join('')
    : '';
  const titoloGiorno = passato ? `${etichettaGiorno(giorno) === 'Ieri' ? 'Ieri · ' : ''}${dataEstesa(giorno)}` : 'Oggi';
  const { filtro } = stato;
  const nomiFiltro = filtro.map((f) => NOME_FILTRO[f].toLowerCase()).join(' + ');
  $('#titolo-lista').textContent = filtro.length ? `${titoloGiorno} · solo ${nomiFiltro}` : titoloGiorno;
  const s = statistiche(stato.posizioni, stato.contatti, giorno);
  // numeri dei filtri = stessi numeri dei contatori in alto (gli assenti contano anche i campanelli dei condomini senza esito)
  const numeroFiltro = { tutti: s.campanelli, assente: s.assenti, non_interessato: s.nonInteressati, appuntamento: s.appuntamenti, ripassare: s.ripassi };
  $('#filtri').innerHTML = s.campanelli
    ? Object.keys(NOME_FILTRO).map((f) => `<button type="button" data-filtro="${f}" class="${(filtro.length ? filtro.includes(f) : f === 'tutti') ? 'scelto' : ''}">${TASTO_FILTRO[f]} <b>${numeroFiltro[f]}</b></button>`).join('')
    : '';
  $('#contatori').innerHTML = `
    <button><b>${s.campanelli}</b><span>Campanelli</span></button>
    <button><b>${s.appuntamenti}</b><span>Appuntam.</span></button>
    <button><b>${s.ripassi}</b><span>Ripassi</span></button>
    <button><b>${s.nonInteressati}</b><span>Non int.</span></button>`;
  $('#dettaglio-num').innerHTML = stato.dettaglioNumeri
    ? `<div class="dettaglio-num">Parlato con <b>${s.parlati}</b> · Assenti <b>${s.assenti}</b>${s.daConfermare ? ` · <span style="color:var(--rosso-testo)">Da confermare <b>${s.daConfermare}</b></span>` : ''}</div>`
    : '';
  const condominiOggi = stato.posizioni.filter((p) => p.giorno === giorno && p.sottotipo === 'condominio');
  const tuttiGruppi = raggruppaPerVia(stato.contatti.filter((c) => c.giorno === giorno), condominiOggi);
  const senzaEsito = (p) => riepilogoCondominio(p, stato.contatti).tot - stato.contatti.filter((c) => c.condominioId === p.id).length;
  const gruppi = filtraGruppi(tuttiGruppi, filtro, senzaEsito);
  const qui = chiaveVia(stato.ctx.comune, stato.ctx.via);
  // giorno passato: in cima gli appuntamenti e i ripassi fissati per quel giorno (Dani 04/12)
  const delGiorno = passato && !filtro.length ? appuntamentiDelGiorno(stato.contatti, giorno) : [];
  const sezioneApp = delGiorno.length
    ? `<div class="giorno-titolo sezione-giorno" id="app-del-giorno">Appuntamenti e ripassi di questo giorno (${delGiorno.length})</div>
       <ul class="lista">${delGiorno.map((c) => rigaContatto(c, c.ora ?? '—')).join('')}</ul>
       <div class="giorno-titolo sezione-giorno">Citofoni di questo giorno</div>`
    : '';
  $('#lista-oggi').innerHTML = sezioneApp + (gruppi.length
    ? gruppi.map((g) => {
      // con un filtro scelto le vie si aprono tutte: Dani vuole vedere subito le righe di quel tipo
      const aperta = filtro.length ? stato.tendineFiltro[g.chiave] ?? true : (stato.tendine[g.chiave] ?? (g.chiave === qui));
      const n = g.conteggi;
      const rv = riepilogoVia(g.contatti, g.condomini);
      const nc = g.condomini.length;
      const conti = [`${rv.tot} citofoni`, nc && `${nc} ${nc === 1 ? 'condominio' : 'condomini'}`].filter(Boolean).join(' · ');
      return `<details class="via" data-chiave="${esc(g.chiave)}" ${aperta ? 'open' : ''}>
        <summary>
          <span class="via-nome">${esc(g.via || 'Via non detta')}${n.daConfermare ? ' <span class="badge b-null">' + n.daConfermare + '</span>' : ''}</span>
          <span class="via-sotto">${esc([g.comune, conti].filter(Boolean).join(' · '))}</span>
          ${rv.tot ? `<span class="via-esiti">${esc(testoRiepilogoCondominio(rv))}</span>` : ''}
        </summary>
        <ul class="lista">${g.righe.map((r) => (r.tipo === 'condominio'
    ? rigaCondominio(r.posizione) + r.contatti.map((c) => rigaContatto(c, c.civico ?? '–', { senzaIndirizzo: true, nelCondominio: true })).join('')
    : rigaContatto(r.contatto, r.contatto.civico ?? '–', { senzaIndirizzo: true }))).join('')}</ul>
      </details>`;
    }).join('')
    : `<p class="vuoto">${filtro.length && tuttiGruppi.length ? `Nessun citofono «${nomiFiltro}» in questo giorno.` : passato ? 'Nessun citofono in questo giorno.' : 'Ancora nessun citofono oggi.'}</p>`);
}

function rigaCondominio(p) {
  const r = riepilogoCondominio(p, stato.contatti);
  return `<li class="condominio"><button data-condo="${p.id}">
      <span class="ora">${esc(p.civico ?? '–')}</span>
      <span><span class="nome">Condominio · ${r.tot} campanelli</span></span>
      <span class="sotto">${testoRiepilogoCondominio(r)} — tocca per correggere o eliminare</span>
    </button></li>`;
}

function indirizzo(c) {
  const civ = c.identificativo?.startsWith('Civico') ? '' : (c.civico ? ` ${c.civico}` : '');
  return [c.via ? c.via + civ : null, c.comune].filter(Boolean).join(', ');
}

function rigaContatto(c, sinistra, { senzaIndirizzo = false, nelCondominio = false } = {}) {
  const quando = (c.esito === 'appuntamento' || c.esito === 'ripassare')
    ? (c.daFissare || !c.data ? 'da fissare' : `${dataBreve(c.data)}${c.ora ? ' ' + prefissoOra(c.oraTipo) + c.ora : ''}`)
    : '';
  const sotto = [c.esitoApp && RISULTATI[c.esitoApp.risultato], c.esitoApp?.motivo, quando, senzaIndirizzo ? null : indirizzo(c), c.note].filter(Boolean).join(' · ');
  return `<li class="e-${c.esito}${c.confermato ? '' : ' da-confermare'}${nelCondominio ? ' in-condominio' : ''}"><button data-id="${c.id}">
      <span class="ora">${esc(sinistra)}</span>
      <span><span class="nome">${soloCivico(c) ? '' : esc(c.identificativo || '?')}</span> <span class="badge b-${c.esito}">${ETICHETTA[c.esito]}</span>${c.confermato ? '' : ' <span class="badge b-null">da confermare</span>'}</span>
      <span class="sotto">${esc(sotto)}</span>
    </button></li>`;
}

// Un solo ascoltatore per tutte le liste: funziona anche sulle righe aggiunte dopo.
function collegaListe() {
  $('#app').addEventListener('click', (e) => {
    // ricorda quali tendine Dani ha aperto o chiuso con un tocco
    const sum = e.target.closest('details.via > summary');
    if (sum) { const d = sum.parentElement; (stato.filtro.length ? stato.tendineFiltro : stato.tendine)[d.dataset.chiave] = !d.open; return; }
    const cm = e.target.closest('button[data-cal-mese]');
    if (cm) { stato.calMese = spostaMese(stato.calMese ?? oggi().slice(0, 7), Number(cm.dataset.calMese)); render(); return; }
    const cg = e.target.closest('button[data-cal-giorno]');
    if (cg) { stato.calGiorno = cg.dataset.calGiorno; render(); return; }
    const cc = e.target.closest('button[data-cal-citofoni]');
    if (cc) {
      const g = cc.dataset.calCitofoni;
      stato.giornoVisto = g === oggi() ? null : g;
      stato.filtro = [];
      vai('giro');
      return;
    }
    const ba = e.target.closest('.lista button[data-aggiorna]');
    if (ba) { const c = stato.contatti.find((x) => x.id === ba.dataset.aggiorna); if (c) apriEsito(c); return; }
    const bc = e.target.closest('.lista button[data-condo]');
    if (bc) { modificaCondominio(bc.dataset.condo); return; }
    const b = e.target.closest('.lista button[data-id]');
    if (!b) return;
    const c = stato.contatti.find((x) => x.id === b.dataset.id);
    if (c) apriScheda(c, { daLista: true });
  });
}

// Invia protetto (Simona 01/12): se qualcosa va in errore Dani lo vede subito, la frase non si perde
// e l'errore resta annotato per Simona. Prima il tasto restava muto senza dire niente.
async function invia() {
  const ta = $('#testo');
  const testo = ta?.value.trim() ?? '';
  try {
    await salvaDettatura();
  } catch (err) {
    const salvato = !!testo && !ta.value.trim(); // il campo si svuota solo dopo il salvataggio
    if (!salvato && testo) ta.value = testo;
    await registraErrore('Invia', err, testo, { avviso: salvato ? AVVISO_SALVATO_MA : AVVISO_NON_SALVATO });
  }
}

async function salvaDettatura() {
  const ta = $('#testo');
  const testo = ta.value.trim();
  if (!testo) { ta.focus(); return; }
  const now = new Date();
  const r = analizza(testo, { now, ctx: stato.ctx, correzioni: stato.correzioni });
  const salvati = [];
  const messaggi = [];
  let nuovoCondo = null;
  let alVolo = null; // { id, testo }: dimostrazione appena fatta, si apre subito "Com'è andata?"
  const prima = [...stato.contatti]; // si aggiornano solo contatti dettati prima di questa frase

  for (const it of r.items) {
    if (it.tipo === 'posizione') {
      const rec = {
        id: db.nuovoId(), creato: now.toISOString(), giorno: isoDate(now), sottotipo: it.sottotipo,
        comune: it.comune, via: it.via, civico: it.civico ?? null, campanelli: it.campanelli ?? null, testoOriginale: it.testoOriginale,
      };
      await db.metti('posizioni', rec);
      stato.posizioni.push(rec);
      salvati.push({ store: 'posizioni', id: rec.id });
      if (it.sottotipo === 'condominio') nuovoCondo = { id: rec.id, civico: rec.civico, campanelli: rec.campanelli };
      messaggi.push(it.avvisi?.length ? it.avvisi[0] : `Ora sei in: ${[it.via, it.comune].filter(Boolean).join(', ')}${it.sottotipo === 'condominio' ? ` · condominio ${it.civico}` : it.civico ? ` ${it.civico}` : ''}`);
      continue;
    }
    // stesso cognome + stesso civico già in lista oggi → si aggiorna quello (richiesta di Dani 27/11)
    const cand = candidati(prima, it, isoDate(now));
    const daAggiornare = cand.length === 1 ? cand[0] : cand.length > 1 ? await scegliContatto(cand, it) : null;
    if (daAggiornare) {
      const vecchio = structuredClone(daAggiornare);
      const n = applica(daAggiornare, it, now);
      await db.metti('contatti', n);
      stato.contatti = stato.contatti.map((x) => (x.id === n.id ? n : x));
      salvati.push({ store: 'contatti', id: n.id, vecchio });
      if (it.alVolo) alVolo = { id: n.id, testo: it.testoEsito };
      if (n.confermato) messaggi.push(`Aggiornato: ${n.identificativo} — ${ETICHETTA[n.esito].toLowerCase()}`);
      else stato.coda.push(n.id);
      continue;
    }
    let condominioId = it.condominio?.id ?? null;
    if (!condominioId && it.condominio && nuovoCondo && it.condominio.civico === nuovoCondo.civico) condominioId = nuovoCondo.id;
    const rec = {
      id: db.nuovoId(), creato: now.toISOString(), giorno: isoDate(now),
      comune: it.comune, via: it.via, civico: it.civico, condominioId,
      identificativo: it.identificativo, identificativoLetto: it.identificativo,
      esito: it.esito, data: it.data, ora: it.ora, oraTipo: it.oraTipo, daFissare: it.daFissare,
      pretesto: it.pretesto, modello: it.modello, concorrente: it.concorrente, telefono: it.telefono, richiamo: it.richiamo,
      note: it.note, avvisi: it.avvisi, testoOriginale: it.testoOriginale,
      confermato: !it.daConfermare,
    };
    if (it.alVolo) { rec.alVolo = true; alVolo = { id: rec.id, testo: it.testoEsito }; }
    rec.letto = istantanea(rec);
    await db.metti('contatti', rec);
    stato.contatti.push(rec);
    salvati.push({ store: 'contatti', id: rec.id });
    if (rec.confermato) messaggi.push(`Salvato: ${rec.identificativo} — ${ETICHETTA[rec.esito].toLowerCase()}`);
    else stato.coda.push(rec.id);
  }

  if (chiaveVia(r.ctx.comune, r.ctx.via) !== chiaveVia(stato.ctx.comune, stato.ctx.via)) delete stato.tendine[chiaveVia(r.ctx.comune, r.ctx.via)];
  stato.ctx = { ...r.ctx };
  if (stato.ctx.condominio && !stato.ctx.condominio.id && nuovoCondo && stato.ctx.condominio.civico === nuovoCondo.civico) {
    stato.ctx.condominio = nuovoCondo;
  }
  await db.scriviMeta('ctx', stato.ctx);

  ta.value = '';
  // Se ha solo aggiornato contatti già in lista oggi, il filtro resta: sta ripassando e non deve rimetterlo ogni volta (Dani 22/12).
  // Con una riga nuova si torna a vedere tutto, così la riga appena dettata si vede sempre.
  const soloAggiornamenti = salvati.length > 0 && salvati.every((s) => s.vecchio);
  if (stato.giornoVisto || !soloAggiornamenti) { stato.filtro = []; stato.tendineFiltro = {}; }
  stato.giornoVisto = null; // quello che detta va sempre in oggi: si torna a oggi per vederlo
  aggiornaGiro();

  if (stato.coda.length) {
    apriScheda(stato.contatti.find((c) => c.id === stato.coda[0]));
  } else if (alVolo) {
    apriEsito(stato.contatti.find((c) => c.id === alVolo.id), alVolo.testo);
  } else {
    ta.focus();
  }
  if (messaggi.length) {
    toast(messaggi.join(' · '), async () => {
      for (const s of salvati) {
        if (s.vecchio) { // era un aggiornamento: si torna a com'era prima
          await db.metti('contatti', s.vecchio);
          stato.contatti = stato.contatti.map((c) => (c.id === s.id ? s.vecchio : c));
          continue;
        }
        await db.togli(s.store, s.id);
        if (s.store === 'contatti') stato.contatti = stato.contatti.filter((c) => c.id !== s.id);
        else stato.posizioni = stato.posizioni.filter((p) => p.id !== s.id);
      }
      stato.coda = stato.coda.filter((id) => !salvati.some((s) => s.id === id));
      aggiornaGiro();
    });
  }
}

// Più contatti di oggi con lo stesso cognome e civico: Dani sceglie con un tocco, l'app non indovina.
function scegliContatto(cand, it) {
  return new Promise((ok) => {
    const d = document.createElement('dialog');
    d.id = 'scegli-contatto';
    const voce = (c, i) => `<button value="${i}" class="menu-voce">${esc(c.identificativo)}${c.civico ? ` · civico ${esc(c.civico)}` : ''}${c.via ? ` · ${esc(c.via)}` : ''} · ${esc(ETICHETTA[c.esito])} · ${isoTime(new Date(c.creato))}</button>`;
    d.innerHTML = `
      <form method="dialog">
        <p><b>${cand.length} ${esc(it.identificativo)} oggi.</b> Quale aggiorno?</p>
        ${cand.map(voce).join('')}
        <button value="nuovo" class="secondario" style="width:100%">È un altro: nuovo contatto</button>
      </form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => {
      const i = Number(d.returnValue);
      d.remove();
      ok(Number.isInteger(i) && d.returnValue !== '' && cand[i] ? cand[i] : null);
    });
    d.showModal();
  });
}

// ---------------------------------------------------------------- scheda di conferma
let bozza = null;
let bozzaPrima = null; // nome e civico come erano all'apertura della scheda
let toccatoData = false;
let toccatoNome = false;
let eliminaArmato = false;
// Scheda aperta toccando una riga della lista (non da una dettatura): alla chiusura
// si resta dov'eri, senza tornare in cima e senza aprire la tastiera (segnalazione di Dani 27/11).
let apertaDaLista = null; // { scroll } oppure null

function apriScheda(c, { daLista = false } = {}) {
  if (daLista && $('#scheda').hidden) apertaDaLista = { scroll: window.scrollY };
  bozza = structuredClone(c);
  bozzaPrima = { identificativo: c.identificativo, civico: c.civico ?? null };
  toccatoData = false;
  toccatoNome = false;
  eliminaArmato = false;
  $('#scheda').hidden = false;
  disegnaScheda();
  $('#scheda').scrollTo(0, 0);
}

function chiudiScheda() {
  $('#scheda').hidden = true;
  $('#scheda').innerHTML = '';
  bozza = null;
}

function avvisiCorrenti() {
  const base = (bozza.confermato ? [] : bozza.avvisi ?? []).filter((a) => {
    if (/cognome/i.test(a)) return !toccatoNome;
    if (/Esito non capito/.test(a)) return !bozza.esito;
    return !toccatoData;
  });
  const extra = [];
  const conData = bozza.esito === 'appuntamento' || bozza.esito === 'ripassare';
  if (conData && toccatoData) {
    if (bozza.data && !bozza.daFissare && !bozza.ora && bozza.esito === 'appuntamento') extra.push("Manca l'ora.");
    if (bozza.data && bozza.ora && !bozza.daFissare && `${bozza.data}T${bozza.ora}` < `${oggi()}T${isoTime(new Date())}`) extra.push('Questo orario è già passato.');
  }
  for (const s of sovrapposizioni(bozza, stato.contatti)) {
    extra.push(`Hai già ${s.identificativo} alle ${s.ora} (${ETICHETTA[s.esito].toLowerCase()}).`);
  }
  return [...base, ...extra];
}

function htmlQuando() {
  const conData = bozza.esito === 'appuntamento' || bozza.esito === 'ripassare';
  if (!conData) return '';
  if (bozza.daFissare || !bozza.data) {
    return `<div class="quando fissare"><div class="giorno">Da fissare</div>${bozza.ora ? `<div>${prefissoOra(bozza.oraTipo)}${bozza.ora}</div>` : ''}</div>`;
  }
  return `<div class="quando"><div class="giorno">${esc(dataEstesa(bozza.data))}</div>
    <div class="orario">${bozza.ora ? esc(prefissoOra(bozza.oraTipo) + bozza.ora) : '— : —'}</div></div>`;
}

function disegnaScheda() {
  const conData = bozza.esito === 'appuntamento' || bozza.esito === 'ripassare';
  const avvisi = avvisiCorrenti();
  const dett = [
    bozza.pretesto && `<span>${esc(bozza.pretesto)}</span>`,
    bozza.modello && `<span>Ha ${esc(bozza.modello)}</span>`,
    bozza.concorrente && `<span>Ha ${esc(bozza.concorrente)}</span>`,
    bozza.richiamo?.data && `<span>Richiamare ${esc(dataBreve(bozza.richiamo.data))}</span>`,
    bozza.esitoApp && `<span><b>${esc(RISULTATI[bozza.esitoApp.risultato] ?? '')}</b>${bozza.esitoApp.motivo ? ' · ' + esc(bozza.esitoApp.motivo) : ''}</span>`,
  ].filter(Boolean).join('');
  const rimasti = stato.coda.filter((id) => id !== bozza.id).length;

  $('#scheda').innerHTML = `
    <div class="contenuto">
      ${rimasti ? `<p class="coda">Ancora ${rimasti} da confermare dopo questo</p>` : ''}
      <div class="nome-civico">
        <label class="campo"><span>Cognome</span><input id="s-nome" value="${soloCivico(bozza) ? '' : esc(bozza.identificativo)}" autocomplete="off"></label>
        <label class="campo"><span>Civico</span><input id="s-civico" value="${esc(bozza.civico ?? '')}" autocomplete="off"></label>
      </div>
      <div class="esiti">
        ${['appuntamento', 'ripassare', 'non_interessato', 'assente'].map((e) => `<button type="button" data-esito="${e}" class="${bozza.esito === e ? 'scelto' : ''}">${ETICHETTA[e]}</button>`).join('')}
      </div>
      <div id="s-quando">${htmlQuando()}</div>
      ${bozza.esito === 'appuntamento' && bozza.confermato ? `<button type="button" class="striscia-esito" id="s-esito">${bozza.esitoApp ? `Com'è andata: ${esc(RISULTATI[bozza.esitoApp.risultato] ?? '')} · cambia ›` : 'Com\'è andata? Segna l\'esito ›'}</button>` : ''}
      <ul class="avvisi" id="s-avvisi">${avvisi.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
      ${conData ? `
        <div class="data-ora">
          <label class="campo"><span>Giorno</span><input type="date" id="s-data" value="${esc(bozza.data ?? '')}"></label>
          <label class="campo"><span>Ora</span><input type="time" id="s-ora" value="${esc(bozza.ora ?? '')}"></label>
        </div>
        <label class="spunta"><input type="checkbox" id="s-fissare" ${bozza.daFissare ? 'checked' : ''}> Da fissare (giorno non deciso)</label>` : ''}
      ${dett ? `<div class="dettagli">${dett}</div>` : ''}
      <label class="campo"><span>Telefono</span><input type="tel" id="s-tel" value="${esc(bozza.telefono ?? '')}" inputmode="tel"></label>
      ${bozza.telefono ? `<div class="dettagli"><a href="tel:${esc(bozza.telefono)}">Chiama ${esc(bozza.telefono)}</a></div>` : ''}
      <label class="campo"><span>Note</span><textarea id="s-note">${esc(bozza.note)}</textarea></label>
      <div class="campo"><span>Hai detto</span><div class="originale">${esc(bozza.testoOriginale)}</div></div>
      <p class="nota">${esc(indirizzo(bozza))} · dettato ${esc(dataBreve(isoDate(new Date(bozza.creato))))} alle ${esc(isoTime(new Date(bozza.creato)))}</p>
    </div>
    <div class="azioni"><div class="dentro">
      <button type="button" class="elimina" id="s-elimina">${eliminaArmato ? 'Sicuro?' : 'Elimina'}</button>
      <button type="button" class="secondario" id="s-dopo">Dopo</button>
      <button type="button" class="conferma" id="s-conferma">Conferma</button>
    </div></div>`;

  $('#s-nome').addEventListener('input', (e) => { bozza.identificativo = e.target.value; if (!toccatoNome) { toccatoNome = true; aggiornaAvvisi(); } });
  document.querySelectorAll('#scheda .esiti button').forEach((b) => b.addEventListener('click', () => {
    bozza.esito = b.dataset.esito;
    toccatoData = true;
    if ((bozza.esito === 'appuntamento' || bozza.esito === 'ripassare') && !bozza.data) bozza.daFissare = true;
    salvaCampiTesto();
    disegnaScheda();
  }));
  $('#s-data')?.addEventListener('change', (e) => { bozza.data = e.target.value || null; bozza.daFissare = !bozza.data; toccatoData = true; aggiornaQuando(); });
  $('#s-ora')?.addEventListener('change', (e) => { bozza.ora = e.target.value || null; bozza.oraTipo = 'esatta'; toccatoData = true; aggiornaQuando(); });
  $('#s-fissare')?.addEventListener('change', (e) => { bozza.daFissare = e.target.checked; toccatoData = true; aggiornaQuando(); });
  $('#s-conferma').addEventListener('click', conferma);
  $('#s-esito')?.addEventListener('click', esitoDaScheda);
  $('#s-dopo').addEventListener('click', () => { salvaCampiTesto(); salvaBozza(false).then(prossimo); });
  $('#s-elimina').addEventListener('click', elimina);
}

function salvaCampiTesto() {
  bozza.note = $('#s-note')?.value.trim() ?? bozza.note;
  bozza.telefono = ($('#s-tel')?.value ?? bozza.telefono ?? '').replace(/[^\d+]/g, '') || null;
  bozza.identificativo = $('#s-nome')?.value.trim() ?? bozza.identificativo;
  // contatto segnato solo col civico: il cognome si vede vuoto; lasciato vuoto resta "Civico N" dentro l'app
  if (!bozza.identificativo && soloCivico(bozzaPrima)) bozza.identificativo = bozzaPrima.identificativo;
  // civico corretto a mano (Dani 02/12); "Civico 14" scritto nel nome vale anche come civico
  const nomeCambiato = bozza.identificativo !== bozzaPrima?.identificativo;
  const civicoScritto = $('#s-civico') ? $('#s-civico').value : bozza.civico;
  const civicoNome = nomeCambiato ? civicoDalNome(bozza.identificativo) : null;
  const nuovoCivico = civicoNome && (civicoScritto ?? '') === (bozzaPrima?.civico ?? '') ? civicoNome : civicoScritto;
  const condo = bozza.condominioId ? stato.posizioni.find((p) => p.id === bozza.condominioId) : null;
  bozza = correggiCivico(bozza, nuovoCivico, condo?.civico ?? null);
}

function aggiornaQuando() {
  $('#s-quando').innerHTML = htmlQuando();
  const f = $('#s-fissare'); if (f) f.checked = !!bozza.daFissare;
  aggiornaAvvisi();
}

function aggiornaAvvisi() {
  $('#s-avvisi').innerHTML = avvisiCorrenti().map((a) => `<li>${esc(a)}</li>`).join('');
}

async function salvaBozza(confermato) {
  const conData = bozza.esito === 'appuntamento' || bozza.esito === 'ripassare';
  if (!conData) { bozza.data = null; bozza.ora = null; bozza.daFissare = false; bozza.richiamo = null; }
  if (bozza.richiamo?.giorniPrima && bozza.data && !bozza.daFissare) bozza.richiamo.data = addDays(bozza.data, -bozza.richiamo.giorniPrima);
  if (confermato) { bozza.confermato = true; bozza.avvisi = []; }
  const salvato = stato.contatti.find((c) => c.id === bozza.id);
  if (salvato) bozza = rifissato(salvato, bozza);
  const segn = nuovaSegnalazione(bozza.segnalazione, bozza.letto, bozza);
  if (segn) bozza.segnalazione = segn; else delete bozza.segnalazione;
  await db.metti('contatti', bozza);
  stato.contatti = stato.contatti.map((c) => (c.id === bozza.id ? bozza : c));
}

async function conferma() {
  await salvaScheda();
  prossimo();
}

// Esito quando vuole Dani, senza aspettare la domanda (22/12). Quello che ha cambiato nella scheda si salva prima.
async function esitoDaScheda() {
  // esito di un appuntamento senza giorno = dimostrazione appena fatta: vale adesso
  if (!bozza.data) Object.assign(bozza, { data: oggi(), ora: isoTime(new Date()), oraTipo: 'esatta', daFissare: false, alVolo: true });
  await salvaScheda();
  const { id } = bozza;
  chiudiScheda();
  apriEsitoDaId(id);
}

async function salvaScheda() {
  salvaCampiTesto();
  // impara la correzione del cognome ("Con tardi" -> "Contardi")
  const letto = (bozza.identificativoLetto ?? '').trim();
  const nuovo = bozza.identificativo.trim();
  // si impara solo da cognome a cognome: mai verso un civico ("Civico 3"), che poi sostituirebbe il cognome (Dani 04/12)
  const etichettaCivico = /^(civico|interno|scala|piano)\b|^\d/i;
  if (letto && nuovo && letto.toLowerCase() !== nuovo.toLowerCase() && !etichettaCivico.test(letto) && !etichettaCivico.test(nuovo)) {
    const corr = { da: letto.toLowerCase(), a: nuovo };
    await db.metti('correzioni', corr);
    stato.correzioni = [...stato.correzioni.filter((c) => c.da !== corr.da), corr];
    bozza.identificativoLetto = nuovo;
  }
  await salvaBozza(true);
}

async function elimina() {
  if (!eliminaArmato) { eliminaArmato = true; $('#s-elimina').textContent = 'Sicuro?'; return; }
  await db.togli('contatti', bozza.id);
  stato.contatti = stato.contatti.filter((c) => c.id !== bozza.id);
  prossimo();
}

function prossimo(fatto = bozza?.id) {
  stato.coda = stato.coda.filter((id) => id !== fatto);
  const next = stato.coda.map((id) => stato.contatti.find((c) => c.id === id)).find(Boolean);
  if (next) { apriScheda(next); return; }
  chiudiScheda();
  render();
  if (apertaDaLista) {
    const { scroll } = apertaDaLista;
    apertaDaLista = null;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, scroll);
    return;
  }
  if (stato.vista === 'giro') $('#testo')?.focus();
}

// ---------------------------------------------------------------- Step 2: com'è andata
// Scheda dell'esito di un appuntamento: Dani detta (preferisce dettare, 21/12) o tocca un tasto grande.
let esitoAperto = null; // { id, risultato, richiamo, testo }

function apriEsitoDaId(id) {
  const c = stato.contatti.find((x) => x.id === id);
  if (c) apriEsito(c);
}

// `detto`: quello che Dani ha già dettato insieme a "dimostrazione al volo"
function apriEsito(c, detto = '') {
  if (!$('#scheda').hidden && !esitoAperto) return; // c'è già una scheda di conferma aperta: non la si chiude
  esitoAperto = { id: c.id, aMano: !!c.esitoApp, risultato: c.esitoApp?.risultato ?? null, richiamo: CON_RICHIAMO.includes(c.esitoApp?.risultato) ? c.richiamo?.data ?? null : null, testo: c.esitoApp?.testo ?? '' };
  if (detto) {
    const a = analizzaEsito(detto);
    Object.assign(esitoAperto, { testo: detto, risultato: a.risultato ?? esitoAperto.risultato, richiamo: a.richiamo ?? esitoAperto.richiamo });
    if (esitoAperto.risultato === 'non_momento') esitoAperto.richiamo ??= mesiDopo(new Date(), RICHIAMO_BASE_MESI);
  }
  $('#scheda').hidden = false;
  disegnaEsito();
  $('#scheda').scrollTo(0, 0);
}

function chiudiEsito() {
  esitoAperto = null;
  chiudiScheda();
}

function disegnaEsito() {
  const c = stato.contatti.find((x) => x.id === esitoAperto.id);
  if (!c) { chiudiEsito(); return; }
  const e = esitoAperto;
  const nome = soloCivico(c) ? c.identificativo : (c.identificativo || '?');
  const mesi = [1, 3, 6];
  $('#scheda').innerHTML = `
    <div class="contenuto">
      <h2 style="margin-top:4px">Com'è andata con ${esc(nome)}?</h2>
      <p class="nota">${c.alVolo ? 'Dimostrazione al volo' : 'Appuntamento'} di ${esc(dataEstesa(c.data))}${c.ora ? ` alle ${esc(c.ora)}` : ''} · ${esc(indirizzo(c))}</p>
      <div class="esiti esiti-app">
        ${Object.entries(RISULTATI).map(([k, v]) => `<button type="button" data-risultato="${k}" class="${e.risultato === k ? 'scelto' : ''}">${esc(v)}</button>`).join('')}
        <button type="button" data-risultato="spostato">Spostato</button>
      </div>
      <label class="campo"><span>Dettagli (detta quello che vuoi ricordare)</span><textarea id="e-testo" rows="3" placeholder="«Ci vuole pensare col marito, ha un VK150» · «Richiamare tra 3 mesi»…">${esc(e.testo)}</textarea></label>
      ${CON_RICHIAMO.includes(e.risultato) ? `
        <div class="campo"><span>Quando richiamare</span>
          <div class="filtri" id="e-mesi">${mesi.map((m) => `<button type="button" data-mesi="${m}" class="${e.richiamo === mesiDopo(new Date(), m) ? 'scelto' : ''}">Tra ${m} ${m === 1 ? 'mese' : 'mesi'}</button>`).join('')}${e.risultato !== 'non_momento' ? `<button type="button" data-mesi="0" class="${e.richiamo ? '' : 'scelto'}">Nessun richiamo</button>` : ''}</div>
          <label class="campo"><span>Giorno del richiamo</span><input type="date" id="e-richiamo" value="${esc(e.richiamo ?? '')}"></label>
        </div>` : ''}
      ${e.risultato === 'venduto' ? '<p class="nota">I dettagli della vendita (prezzo, rate, consegna) arrivano con il prossimo aggiornamento: intanto dettali qui sopra, restano salvati.</p>' : ''}
    </div>
    <div class="azioni"><div class="dentro">
      <button type="button" class="secondario" id="e-dopo">Dopo</button>
      <button type="button" class="conferma" id="e-salva" ${e.risultato ? '' : 'disabled'}>Salva</button>
    </div></div>`;

  $('#e-testo').addEventListener('input', (ev) => {
    e.testo = ev.target.value;
    const a = analizzaEsito(e.testo);
    if (a.spostato) { spostaDaEsito(c); return; }
    const prima = e.risultato;
    // prima il tasto, poi i dettagli (Simona 21/12): se Dani ha toccato un tasto, quello che detta va solo nei dettagli
    if (a.risultato && !e.aMano) e.risultato = a.risultato;
    const tra = dataRichiamo(e.testo); // "richiamare tra 2 mesi" vale anche per Altro e Dimostrativo/offerta
    if (CON_RICHIAMO.includes(e.risultato) && tra) e.richiamo = tra;
    if (e.risultato !== prima || a.richiamo) { disegnaEsito(); const t = $('#e-testo'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  });
  document.querySelectorAll('#scheda .esiti-app button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.risultato === 'spostato') { spostaDaEsito(c); return; }
    e.risultato = b.dataset.risultato;
    e.aMano = true;
    if (e.risultato === 'non_momento' && !e.richiamo) e.richiamo = mesiDopo(new Date(), RICHIAMO_BASE_MESI);
    disegnaEsito();
  }));
  document.querySelectorAll('#e-mesi button').forEach((b) => b.addEventListener('click', () => {
    const m = Number(b.dataset.mesi);
    e.richiamo = m ? mesiDopo(new Date(), m) : null; // 0 = nessun richiamo
    disegnaEsito();
  }));
  $('#e-richiamo')?.addEventListener('change', (ev) => { e.richiamo = ev.target.value || null; });
  $('#e-dopo').addEventListener('click', () => { chiudiEsito(); prossimo(c.id); });
  $('#e-salva').addEventListener('click', () => salvaEsito(c));
}

// "Spostato": si apre la solita scheda dell'appuntamento per cambiare giorno e ora
function spostaDaEsito(c) {
  esitoAperto = null;
  chiudiScheda();
  apriScheda(c, { daLista: true });
  toast('Cambia giorno e ora, poi Conferma.');
}

async function salvaEsito(c) {
  const e = esitoAperto;
  if (!e?.risultato) return;
  if (e.risultato === 'non_momento' && !e.richiamo) e.richiamo = mesiDopo(new Date(), RICHIAMO_BASE_MESI);
  const prima = structuredClone(c);
  c.esitoApp = { risultato: e.risultato, motivo: e.testo.trim() || null, testo: e.testo.trim() || null, quando: new Date().toISOString() };
  if (CON_RICHIAMO.includes(e.risultato) && e.richiamo) c.richiamo = { data: e.richiamo, dopoDimostrazione: true };
  else if (c.richiamo?.dopoDimostrazione) c.richiamo = null;
  await db.metti('contatti', c);
  chiudiEsito();
  prossimo(c.id); // torna dov'era nella lista, o al prossimo da confermare
  const nome = soloCivico(c) ? c.identificativo : c.identificativo;
  toast(`Salvato: ${nome} — ${RISULTATI[e.risultato].toLowerCase()}${c.richiamo?.dopoDimostrazione ? `, richiamare ${dataBreve(c.richiamo.data)}` : ''}`, async () => {
    Object.keys(c).forEach((k) => delete c[k]);
    Object.assign(c, prima);
    await db.metti('contatti', c);
    render();
  });
}

// ---------------------------------------------------------------- calendario (Simona 21/12)
// Un calendario vero in Agenda: il mese con i segni di ogni giorno; toccando un giorno, sotto, cosa è successo
// o cosa c'è in programma, con gli esiti. Serve a ritrovare appuntamenti ed esiti anche oltre gli ultimi 7 giorni.
function htmlCalendario(riga) {
  const g = oggi();
  const mese = stato.calMese ?? g.slice(0, 7);
  const scelto = stato.calGiorno ?? g;
  const segni = segniDelMese(stato.contatti, stato.posizioni, mese);
  const [y, m] = mese.split('-').map(Number);
  const casella = (d) => {
    if (!d) return '<span class="cal-vuota"></span>';
    const s = segni[d] ?? {};
    const marchi = [
      s.app && `<span class="s-app">${s.app}</span>`,
      s.rip && `<span class="s-rip">${s.rip}</span>`,
      s.ric && '<span class="s-ric">☎</span>',
      s.venduti && '<span class="s-ven">€</span>',
    ].filter(Boolean).join('');
    const classi = [d === g && 'oggi', d === scelto && 'scelto', s.citofoni && 'lavorato'].filter(Boolean).join(' ');
    return `<button type="button" data-cal-giorno="${d}" class="${classi}"><span class="n">${Number(d.slice(8))}</span><span class="segni">${marchi}</span></button>`;
  };
  const ev = eventiDelGiorno(stato.contatti, stato.posizioni, scelto);
  const voci = [
    ...ev.appuntamenti.map((c) => ({ tipo: 'appuntamento', contatto: c })),
    ...ev.ripassi.map((c) => ({ tipo: 'ripasso', contatto: c })),
    ...ev.richiami.map((c) => ({ tipo: 'richiamo', contatto: c })),
  ];
  const etichetta = scelto === g ? `Oggi · ${dataEstesa(scelto)}` : dataEstesa(scelto);
  return `
    <h2>Calendario</h2>
    <div class="calendario" id="calendario">
      <div class="cal-testa">
        <button type="button" data-cal-mese="-1" aria-label="Mese prima">‹</button>
        <b id="cal-mese">${NOMI_MESI[m - 1]} ${y}</b>
        <button type="button" data-cal-mese="1" aria-label="Mese dopo">›</button>
      </div>
      <div class="cal-griglia">
        ${INIZIALI.map((i) => `<span class="cal-iniz">${i}</span>`).join('')}
        ${grigliaMese(mese).flat().map(casella).join('')}
      </div>
      <p class="nota cal-legenda"><span class="s-app">1</span> appuntamenti · <span class="s-rip">1</span> ripassi · <span class="s-ric">☎</span> richiami · <span class="s-ven">€</span> venduto</p>
    </div>
    <div class="giorno-titolo" id="cal-giorno">${esc(etichetta)}</div>
    ${voci.length ? `<ul class="lista">${voci.map(riga).join('')}</ul>` : '<p class="vuoto">Niente in programma in questo giorno.</p>'}
    ${ev.citofoni ? `<button type="button" class="menu-voce" data-cal-citofoni="${scelto}">${ev.citofoni} citofoni suonati questo giorno · vedi ›</button>` : ''}`;
}

// ---------------------------------------------------------------- agenda
function htmlAgenda() {
  const g = oggi();
  // da domani: oggi è già sotto il calendario (Simona 21/12: "prossimi giorni dovrebbe partire da martedì")
  // e senza il giorno scelto nel calendario, che è già lì sopra (Simona 21/12: scelto il 22, non deve ripetersi)
  const scelto = stato.calGiorno ?? g;
  const voci = vociAgenda(stato.contatti, addDays(g, 1)).filter((v) => v.data !== scelto);
  const gruppi = raggruppaPerGiorno(voci);
  const sospesi = stato.contatti.filter((c) => !c.confermato).sort((a, b) => a.creato.localeCompare(b.creato));
  const fissare = daFissare(stato.contatti);

  const riga = (v) => {
    const c = v.contatto;
    const ora = v.tipo === 'richiamo' ? '☎' : (c.ora ? (c.oraTipo && c.oraTipo !== 'esatta' ? `${c.oraTipo === 'dopo' ? '>' : '~'}${c.ora}` : c.ora) : '—');
    const sotto = [
      v.tipo !== 'richiamo' && c.esitoApp ? [RISULTATI[c.esitoApp.risultato], c.esitoApp.motivo].filter(Boolean).join(' · ') : null,
      v.tipo === 'richiamo' ? (c.richiamo?.dopoDimostrazione ? `dimostrazione del ${dataBreve(c.data)}` : `appuntamento ${dataBreve(c.data)}${c.ora ? ' ' + c.ora : ''}`) : null,
      v.tipo === 'richiamo' ? c.esitoApp?.motivo : null,
      indirizzo(c), c.telefono, c.pretesto, c.modello, c.note,
    ].filter(Boolean).join(' · ');
    return `<li class="e-${c.esito}${c.confermato ? '' : ' da-confermare'}"><button data-id="${c.id}">
      <span class="ora">${esc(ora)}</span>
      <span><span class="nome">${esc(c.identificativo)}</span> <span class="badge b-${v.tipo}">${ETICHETTA_AGENDA[v.tipo]}</span></span>
      <span class="sotto">${esc(sotto)}</span></button></li>`;
  };

  let h = '';
  // Step 2: appuntamenti già cominciati e senza esito, finché Dani non li sistema (richiesta del 04/12)
  const agg = daAggiornare(stato.contatti);
  if (agg.length) {
    h += `<h2 style="color:var(--rosso-testo)" id="titolo-da-aggiornare">Da aggiornare (${agg.length})</h2><ul class="lista">${agg.map((c) => `<li class="e-appuntamento"><button data-aggiorna="${c.id}">
      <span class="ora">${esc(c.ora)}</span>
      <span><span class="nome">${soloCivico(c) ? esc(c.identificativo) : esc(c.identificativo || '?')}</span> <span class="badge b-appuntamento">Com'è andata?</span></span>
      <span class="sotto">${esc([dataBreve(c.data), indirizzo(c)].filter(Boolean).join(' · '))}</span></button></li>`).join('')}</ul>`;
  }
  if (sospesi.length) h += `<h2 style="color:var(--rosso-testo)">Da confermare</h2><ul class="lista">${sospesi.map((c) => rigaContatto(c, isoTime(new Date(c.creato)))).join('')}</ul>`;
  h += htmlCalendario(riga);
  h += '<h2>Prossimi giorni</h2>';
  if (!gruppi.length) h += `<p class="vuoto">${scelto > g ? 'Nessun altro appuntamento in agenda.' : 'Nessun appuntamento in agenda.'}</p>`;
  for (const [data, vv] of gruppi) {
    const etichetta = data === g ? `Oggi · ${dataEstesa(data)}` : data === addDays(g, 1) ? `Domani · ${dataEstesa(data)}` : dataEstesa(data);
    h += `<div class="giorno-titolo ${data === g ? 'oggi' : ''}">${esc(etichetta)}</div><ul class="lista">${vv.map(riga).join('')}</ul>`;
  }
  if (fissare.length) {
    h += `<h2>Da fissare</h2><ul class="lista">${fissare.map((c) => riga({ tipo: c.esito === 'appuntamento' ? 'appuntamento' : 'ripasso', contatto: c })).join('')}</ul>`;
  }
  return h;
}

// ---------------------------------------------------------------- menu
function htmlMenu() {
  const corr = [...stato.correzioni].sort((a, b) => a.a.localeCompare(b.a));
  const segn = daSegnalare();
  return `
    <h2>Frasi capite male</h2>
    <button class="menu-voce" id="m-segnala" ${segn.length ? 'style="border:2px solid var(--rosso);font-weight:700"' : ''}>Frasi da mandare a Simona (${segn.length})</button>
    <p class="nota">Ogni volta che correggi qualcosa che l'app aveva capito male, finisce qui. Tocca per mandarle su WhatsApp.</p>
    <div id="m-segnala-dopo"></div>
    ${giaInviate().length ? `<button class="menu-voce" id="m-rimetti">Rimetti in elenco le frasi già mandate (${giaInviate().length})</button><p class="nota">Se a Simona non sono arrivate tutte: tocca qui e mandale di nuovo.</p>` : ''}
    ${daMandare(stato.errori).length ? `<button class="menu-voce" id="m-errori" style="border:2px solid var(--rosso);font-weight:700">Errori dell'app da mandare a Simona (${daMandare(stato.errori).length})</button><p class="nota">Quando l'app ha un problema lo annota qui. Tocca per mandarlo su WhatsApp.</p>` : ''}
    ${push.configurato() ? '<h2>Notifiche sul telefono</h2><div id="m-notifiche"><p class="nota">…</p></div>' : ''}
    <h2>Posizione</h2>
    <button class="menu-voce" id="m-pos">Cambia paese / via / civico a mano</button>
    <h2>Tema</h2>
    <div class="temi" id="m-tema">${[['auto', 'Automatico'], ['chiaro', 'Chiaro'], ['scuro', 'Scuro']].map(([t, nome]) => `<button type="button" data-tema="${t}" class="${window.temaApp.scelta === t ? 'scelto' : ''}">${nome}</button>`).join('')}</div>
    <p class="nota">Automatico segue il telefono. Sotto il sole di solito si legge meglio il chiaro.</p>
    <h2>Backup</h2>
    ${backup.configurato() ? '<div id="m-backup"><p class="nota">…</p></div>' : ''}
    <button class="menu-voce" id="m-esporta">Esporta backup (file)</button>
    <button class="menu-voce" id="m-importa">Importa backup</button>
    <input type="file" id="m-file" accept="application/json,.json" hidden>
    <p class="nota">Il file del backup a mano non è cifrato: salvalo solo sul tuo Google Drive, una volta a settimana. Non mandarlo in chat: contiene i dati dei clienti.</p>
    <h2>Cognomi corretti (${corr.length})</h2>
    ${corr.length ? `<ul class="lista">${corr.map((c) => `<li><button data-corr="${esc(c.da)}"><span class="ora">✕</span><span><span class="nome">${esc(c.a)}</span></span><span class="sotto">quando la tastiera scrive «${esc(c.da)}»</span></button></li>`).join('')}</ul><p class="nota">Tocca una correzione per eliminarla.</p>` : '<p class="vuoto">Nessuna. Quando correggi un cognome nella scheda, l\'app lo ricorda qui.</p>'}
    <h2>Info</h2>
    <p class="nota">Versione ${VERSIONE_APP} · ${stato.contatti.length} contatti salvati · Archivio protetto: ${stato.protetto ? 'sì' : 'no (fai backup spesso)'}</p>`;
}

function daSegnalare() {
  return stato.contatti
    .filter((c) => c.segnalazione && !c.segnalazione.inviata && differenze(c.letto, c).length)
    .sort((a, b) => a.creato.localeCompare(b.creato));
}

function giaInviate() {
  return stato.contatti.filter((c) => c.segnalazione?.inviata && differenze(c.letto, c).length);
}

async function segnaInviate(lista, inviata = true) {
  for (const c of lista) {
    c.segnalazione.inviata = inviata;
    await db.metti('contatti', c);
  }
}

// Una parte alla volta: WhatsApp tronca i messaggi lunghi (27/11: 79 frasi, ne sono arrivate 30).
async function mandaParte(p) {
  if (navigator.share) {
    try { await navigator.share({ text: p.testo }); await segnaInviate(p.contatti); return true; } catch (e) { if (e?.name === 'AbortError') return false; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(p.testo)}`, '_blank');
  await segnaInviate(p.contatti);
  return true;
}

async function inviaSegnalazioni() {
  const lista = daSegnalare();
  if (!lista.length) { toast('Nessuna frase da mandare: per ora l\'app non ha sbagliato.'); return; }
  const pp = parti(lista);
  if (pp.length === 1) {
    if (await mandaParte(pp[0])) { toast(`${lista.length} frasi mandate. Grazie!`); render(); }
    return;
  }
  // più parti: un tasto per parte, Dani le manda una dopo l'altra
  const box = $('#m-segnala-dopo');
  box.innerHTML = `<p class="nota">Sono tante: vanno mandate in ${pp.length} messaggi. Tocca le parti una alla volta.</p>` +
    pp.map((p, k) => `<button class="menu-voce" data-parte="${k}">Manda parte ${k + 1} di ${pp.length} (frasi ${p.da}–${p.a})</button>`).join('');
  box.querySelectorAll('[data-parte]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await mandaParte(pp[+b.dataset.parte]))) return;
    b.disabled = true; b.textContent = `✓ Parte ${+b.dataset.parte + 1} mandata`;
    const restano = daSegnalare().length;
    $('#m-segnala').textContent = `Frasi da mandare a Simona (${restano})`;
    if (!restano) { toast('Tutte le parti mandate. Grazie!'); setTimeout(render, 1500); }
  }));
}

async function disegnaNotificheMenu() {
  const box = $('#m-notifiche');
  if (!box) return;
  let st;
  try { st = await push.statoNotifiche(); } catch { st = 'spento'; }
  if (!$('#m-notifiche')) return; // nel frattempo Dani ha cambiato schermata
  const spiega = `<p class="nota">Ti avvisa ${ANTICIPO_MINUTI === 60 ? '1 ora' : `${ANTICIPO_MINUTI} minuti`} prima di ogni appuntamento o ripasso con l'ora, e alle ${ORA_FRASI} se ci sono frasi da mandare a Simona. Arrivano anche a telefono bloccato.</p>`;
  if (st === 'non-supportato') box.innerHTML = '<p class="nota">Questo telefono o browser non permette le notifiche. Apri l\'app con Chrome.</p>';
  else if (st === 'negato') box.innerHTML = '<p class="nota">Le notifiche sono bloccate. Per sbloccarle: Impostazioni del telefono → App → Chrome → Notifiche → consenti, poi torna qui.</p>';
  else if (st === 'attivo') {
    const u = await push.ultimoInvio().catch(() => null);
    const quando = u ? `${dataBreve(isoDate(new Date(u.quando)))} ${isoTime(new Date(u.quando))}` : '';
    const invio = !u ? 'Promemoria non ancora mandati al servizio.'
      : u.ok ? `Ultimo invio al servizio: ${quando} · ${u.promemoria === 1 ? '1 promemoria' : `${u.promemoria} promemoria`}.`
        : `Ultimo invio non riuscito (${quando}): riprovo da solo appena c'è rete.`;
    box.innerHTML = `<p class="nota" id="m-notifiche-stato"><b>✓ Notifiche attive</b></p><p class="nota" id="m-notifiche-invio"${u && !u.ok ? ' style="color:var(--rosso-testo)"' : ''}>${esc(invio)}</p>${spiega}<button class="menu-voce" id="m-notifiche-prova">Manda una notifica di prova</button>`;
  }
  else box.innerHTML = `<button class="menu-voce" id="m-notifiche-attiva" style="border:2px solid var(--verde, #2e7d32);font-weight:700">Attiva le notifiche</button>${spiega}`;
  $('#m-notifiche-attiva')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      const r = await push.attiva();
      if (r === 'attivo') { toast('Notifiche attive.'); aggiornaPromemoria(true); }
      else toast('Senza il permesso le notifiche non possono arrivare.');
    } catch (err) {
      // prima diceva sempre "controlla di avere rete", anche con la rete buona (Dani 22/12): ora dice cosa si è fermato e lo annota
      if (navigator.onLine === false) toast('Non c\'è rete in questo momento: riprova appena torna.');
      else {
        await registraErrore('Attiva le notifiche', err, '', { avviso: err?.fase === 'telefono' ? AVVISO_NOTIFICHE_TELEFONO : AVVISO_NOTIFICHE_SERVIZIO });
        if (stato.vista === 'menu') { render(); return; } // compare "Errori dell'app da mandare a Simona"
      }
    }
    disegnaNotificheMenu();
  });
  $('#m-notifiche-prova')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    let ok = false;
    try { ok = await push.prova(); } catch { ok = false; }
    toast(ok ? 'Notifica di prova mandata: arriva tra pochi secondi.' : 'Non riesco a mandarla adesso: controlla di avere rete e riprova.');
    b.disabled = false;
  });
}

function collegaMenu() {
  disegnaNotificheMenu();
  disegnaBackupMenu();
  $('#m-tema').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tema]');
    if (!b) return;
    window.temaApp.scegli(b.dataset.tema);
    document.querySelectorAll('#m-tema button').forEach((x) => x.classList.toggle('scelto', x === b));
  });
  $('#m-segnala').addEventListener('click', inviaSegnalazioni);
  $('#m-errori')?.addEventListener('click', inviaErrori);
  $('#m-rimetti')?.addEventListener('click', async () => {
    const l = giaInviate();
    await segnaInviate(l, false);
    toast(`${l.length} frasi di nuovo in elenco.`);
    render();
  });
  $('#m-pos').addEventListener('click', modificaPosizione);
  $('#m-esporta').addEventListener('click', async () => {
    const dati = await db.esporta();
    const blob = new Blob([JSON.stringify(dati, null, 1)], { type: 'application/json' });
    const nome = `folletto-backup-${oggi()}.json`;
    const file = new File([blob], nome, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: nome }); return; } catch { /* annullato: scarica */ }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nome; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
  $('#m-importa').addEventListener('click', () => $('#m-file').click());
  $('#m-file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      await db.importa(JSON.parse(await f.text()));
      await rileggiTutto();
      toast('Backup importato.');
      render();
    } catch (err) { toast(err.message || 'File non valido.'); }
  });
  document.querySelectorAll('[data-corr]').forEach((b) => b.addEventListener('click', async () => {
    await db.togli('correzioni', b.dataset.corr);
    stato.correzioni = stato.correzioni.filter((c) => c.da !== b.dataset.corr);
    render();
  }));
}

// ---------------------------------------------------------------- posizione a mano
function modificaPosizione() {
  const d = document.createElement('dialog');
  const c = stato.ctx;
  d.innerHTML = `
    <form method="dialog">
      <label class="campo"><span>Paese</span><input name="comune" value="${esc(c.comune ?? '')}"></label>
      <label class="campo"><span>Via</span><input name="via" value="${esc(c.via ?? '')}"></label>
      <label class="campo"><span>Civico</span><input name="civico" value="${esc(c.condominio?.civico ?? c.civico ?? '')}"></label>
      <label class="campo"><span>Campanelli del condominio (vuoto se casa singola)</span><input name="campanelli" inputmode="numeric" value="${esc(c.condominio?.campanelli ?? '')}"></label>
      <div class="riga" style="display:flex;gap:8px">
        <button value="annulla" class="secondario" style="flex:1">Annulla</button>
        <button value="ok" class="conferma" style="flex:2">Salva</button>
      </div>
    </form>`;
  document.body.appendChild(d);
  d.addEventListener('close', async () => {
    if (d.returnValue === 'ok') {
      const f = new FormData(d.querySelector('form'));
      const val = (k) => String(f.get(k) ?? '').trim() || null;
      const campanelli = val('campanelli') ? Number(val('campanelli')) : null;
      const now = new Date();
      const rec = {
        id: db.nuovoId(), creato: now.toISOString(), giorno: isoDate(now),
        sottotipo: campanelli ? 'condominio' : 'via', comune: val('comune'), via: val('via'), civico: val('civico')?.toUpperCase() ?? null,
        campanelli, testoOriginale: '(modifica a mano)',
      };
      await db.metti('posizioni', rec);
      stato.posizioni.push(rec);
      stato.ctx = { comune: rec.comune, via: rec.via, civico: rec.civico, condominio: campanelli ? { id: rec.id, civico: rec.civico, campanelli } : null };
      await db.scriviMeta('ctx', stato.ctx);
      render();
    }
    d.remove();
  });
  d.showModal();
}

// ---------------------------------------------------------------- condominio: correggere o eliminare
function modificaCondominio(id) {
  const p = stato.posizioni.find((x) => x.id === id);
  if (!p) return;
  const dentro = stato.contatti.filter((c) => c.condominioId === id);
  const d = document.createElement('dialog');
  d.className = 'dialog-condo';
  d.innerHTML = `
    <form method="dialog">
      <p class="via-nome" style="margin:0 4px 8px">Condominio civico ${esc(p.civico ?? '?')}</p>
      <p class="nota">${esc([p.via, p.comune].filter(Boolean).join(', ') || 'Via non detta')} · ${testoRiepilogoCondominio(riepilogoCondominio(p, stato.contatti))}</p>
      <div class="nome-civico">
        <label class="campo"><span>Campanelli suonati davvero</span><input name="campanelli" inputmode="numeric" autofocus value="${esc(p.campanelli ?? '')}"></label>
        <label class="campo"><span>Civico</span><input name="civico" autocomplete="off" value="${esc(p.civico ?? '')}"></label>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button value="salva" class="conferma" style="flex:2">Salva</button>
        <button value="annulla" class="secondario" style="flex:1">Chiudi</button>
      </div>
      <button type="button" class="elimina" id="c-elimina" style="width:100%;margin-top:12px">Elimina condominio</button>
      <p class="nota">Eliminandolo, i campanelli non contano più. ${dentro.length ? 'I cognomi dettati lì restano, come case singole.' : ''}</p>
    </form>`;
  document.body.appendChild(d);
  let armato = false;
  d.querySelector('#c-elimina').addEventListener('click', async (e) => {
    if (!armato) { armato = true; e.target.textContent = 'Sicuro? Tocca di nuovo'; return; }
    await eliminaCondominio(id);
    d.close('eliminato');
  });
  d.addEventListener('close', async () => {
    if (d.returnValue === 'salva') {
      const f = new FormData(d.querySelector('form'));
      const n = parseInt(f.get('campanelli'), 10);
      if (Number.isFinite(n) && n >= 0) p.campanelli = n;
      const vecchio = p.civico ?? null;
      // vuoto = nessun cambiamento (un condominio senza civico non si ritrova più)
      const civico = String(f.get('civico') ?? '').replace(/\s+/g, '').toUpperCase() || vecchio;
      p.civico = civico;
      await db.metti('posizioni', p);
      if (civico !== vecchio) {
        // i cognomi dettati lì restano nel condominio e prendono il civico giusto (Dani 22/12)
        for (const c of stato.contatti.filter((x) => x.condominioId === id && (x.civico ?? null) === vecchio)) {
          Object.assign(c, correggiCivico(c, civico, civico));
          await db.metti('contatti', c);
        }
      }
      if (stato.ctx.condominio?.id === id) {
        stato.ctx = { ...stato.ctx, civico, condominio: { ...stato.ctx.condominio, civico, campanelli: p.campanelli } };
        await db.scriviMeta('ctx', stato.ctx);
      }
    }
    d.remove();
    render();
  });
  d.showModal();
}

async function eliminaCondominio(id) {
  await db.togli('posizioni', id);
  stato.posizioni = stato.posizioni.filter((p) => p.id !== id);
  for (const c of stato.contatti.filter((x) => x.condominioId === id)) {
    c.condominioId = null;
    await db.metti('contatti', c);
  }
  if (stato.ctx.condominio?.id === id) {
    stato.ctx = { ...stato.ctx, condominio: null };
    await db.scriviMeta('ctx', stato.ctx);
  }
  toast('Condominio eliminato.');
}

// ---------------------------------------------------------------- toast
let timerToast = null;
function toast(msg, annulla, etichetta = 'Annulla') {
  const t = $('#toast');
  t.classList.remove('errore');
  t.innerHTML = `<span>${esc(msg)}</span>${annulla ? `<button type="button">${esc(etichetta)}</button>` : ''}`;
  t.hidden = false;
  clearTimeout(timerToast);
  t.dataset.annulla = annulla ? '1' : '';
  if (annulla) t.querySelector('button').addEventListener('click', async () => { t.hidden = true; await annulla(); });
  timerToast = setTimeout(() => { t.hidden = true; }, annulla ? 12000 : 3500);
  posizionaToast();
}

// Con la tastiera aperta il fondo dello schermo è coperto: l'avviso va subito sopra la tastiera,
// altrimenti Dani non lo vede e non fa in tempo ad annullare (segnalazione di Dani 12/12).
// visualViewport = la parte di schermo che si vede davvero, senza la tastiera.
const SOGLIA_TASTIERA = 100; // px coperti oltre i quali consideriamo la tastiera aperta
function altezzaTastiera() {
  const vv = window.visualViewport;
  if (!vv) return 0;
  const coperto = window.innerHeight - (vv.offsetTop + vv.height);
  return coperto > SOGLIA_TASTIERA ? coperto : 0;
}
function posizionaToast() {
  const t = $('#toast');
  if (!t) return;
  const kb = altezzaTastiera();
  t.style.bottom = kb ? `${Math.round(kb) + 8}px` : '';
}
let tastieraAperta = false;
function cambioSchermo() {
  posizionaToast();
  const aperta = altezzaTastiera() > 0;
  // tastiera appena chiusa con un Annulla ancora sullo schermo: resta altri 10 secondi
  const t = $('#toast');
  if (tastieraAperta && !aperta && t && !t.hidden && t.dataset.annulla) {
    clearTimeout(timerToast);
    timerToast = setTimeout(() => { t.hidden = true; }, 10000);
  }
  tastieraAperta = aperta;
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', cambioSchermo);
  window.visualViewport.addEventListener('scroll', cambioSchermo);
}

// ---------------------------------------------------------------- errori dell'app
// Avviso rosso che resta finché Dani non tocca OK (un toast normale sparisce da solo).
function avvisoErrore(msg) {
  const t = $('#toast');
  if (!t) return;
  clearTimeout(timerToast);
  t.classList.add('errore');
  t.innerHTML = `<span>${esc(msg)}</span><button type="button">OK</button>`;
  t.hidden = false;
  t.querySelector('button').addEventListener('click', () => { t.hidden = true; t.classList.remove('errore'); $('#testo')?.focus(); });
  t.dataset.annulla = '';
  posizionaToast();
}

let ultimoAvviso = 0;
async function registraErrore(dove, err, frase = '', { avviso = AVVISO_GENERICO } = {}) {
  try { console.error('[Folletto]', dove, err); } catch { /* niente */ }
  const e = nuovoErrore({ dove, errore: err, frase, versione: NUMERO_VERSIONE });
  stato.errori = aggiungi(stato.errori, e);
  // l'avviso non si ripete a raffica se gli errori arrivano uno dietro l'altro
  if (avviso !== AVVISO_GENERICO) avvisoErrore(avviso);
  else if (Date.now() - ultimoAvviso > 10000) { avvisoErrore(avviso); ultimoAvviso = Date.now(); }
  try { await db.scriviMeta('errori', stato.errori); } catch { /* il database stesso può essere il problema: resta in memoria */ }
}

async function inviaErrori() {
  const lista = daMandare(stato.errori);
  if (!lista.length) return;
  const { testo, inclusi } = messaggioErrori(lista);
  if (navigator.share) {
    try { await navigator.share({ text: testo }); } catch (e) { if (e?.name === 'AbortError') return; window.open(`https://wa.me/?text=${encodeURIComponent(testo)}`, '_blank'); }
  } else {
    window.open(`https://wa.me/?text=${encodeURIComponent(testo)}`, '_blank');
  }
  const ids = new Set(inclusi.map((e) => e.id));
  stato.errori = stato.errori.map((e) => (ids.has(e.id) ? { ...e, inviato: true } : e));
  try { await db.scriviMeta('errori', stato.errori); } catch { /* niente */ }
  const restano = daMandare(stato.errori).length;
  toast(restano ? `Mandati ${inclusi.length}. Ne restano ${restano}: tocca di nuovo.` : 'Errori mandati. Grazie!');
  render();
}

// errori imprevisti in qualsiasi punto dell'app
// ("ResizeObserver loop" è un avviso innocuo del browser: non è un errore dell'app)
window.addEventListener('error', (ev) => { if (/ResizeObserver/.test(ev.message ?? '')) return; registraErrore('App', ev.error ?? ev.message); });
window.addEventListener('unhandledrejection', (ev) => { registraErrore('App', ev.reason); });

avvio();
