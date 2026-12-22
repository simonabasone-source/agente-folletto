// Test del parser sulle 20 frasi reali dettate da Dani (26/11/2026, ore 10:09, giovedì).
// Esegui con: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { analizza } from '../js/parser/index.js';

const now = new Date(2026, 10, 26, 10, 9); // giovedì 26 novembre 2026, 10:09
const uno = (testo, ctx = {}, correzioni = []) => analizza(testo, { now, ctx, correzioni }).items[0];

test('assente e non interessato: salvati senza conferma', () => {
  const a = uno('Nicolini assente');
  assert.equal(a.identificativo, 'Nicolini');
  assert.equal(a.esito, 'assente');
  assert.equal(a.daConfermare, false);
  const b = uno('Colombi non interessato');
  assert.equal(b.esito, 'non_interessato');
  assert.equal(b.daConfermare, false);
});

test('Contardi: cognome spezzato, giovedì = settimana prossima, Dyson, note', () => {
  const c = uno('Con tardi appuntamento giovedì alle 17 moglie fissata con pulizie cliente Dyson hanno cane e figlio');
  assert.equal(c.esito, 'appuntamento');
  assert.equal(c.data, '2026-12-03');
  assert.equal(c.ora, '17:00');
  assert.equal(c.concorrente, 'Dyson');
  assert.equal(c.pretesto, null); // "fissata con pulizie" è una nota, non il pretesto
  assert.match(c.note, /moglie fissata con pulizie/);
  // dal 27/11 nessun avviso "spezzato": Dani non vuole la conferma per i cognomi in più parti
  assert.ok(!c.avvisi.some((a) => a.includes('spezzato')));
});

test('cognomi in più parti salvati senza conferma (Dani 27/11): «Boselli terret assente», «Cicerchia baccianella assente»', () => {
  for (const [t, nome] of [['Boselli terret assente', 'Boselli Terret'], ['Cicerchia baccianella assente', 'Cicerchia Baccianella'], ['Giangi chiodo zucchini assente', 'Giangi Chiodo Zucchini']]) {
    const c = uno(t, { via: 'Via Roma' });
    assert.equal(c.identificativo, nome);
    assert.equal(c.esito, 'assente');
    assert.deepEqual(c.avvisi, []);
    assert.equal(c.daConfermare, false, t);
  }
});

test('correzione imparata: "Con tardi" diventa "Contardi"', () => {
  const c = uno('Con tardi appuntamento giovedì alle 17', {}, [{ da: 'con tardi', a: 'Contardi' }]);
  assert.equal(c.identificativo, 'Contardi');
  assert.ok(!c.avvisi.some((a) => a.includes('spezzato')));
});

test('Galli: lunedì alle 11, sanificazione, VK220', () => {
  const c = uno('Galli appuntamento lunedì alle 11 per sanificazione vk220');
  assert.equal(c.data, '2026-11-30');
  assert.equal(c.ora, '11:00');
  assert.equal(c.pretesto, 'sanificazione');
  assert.equal(c.modello, 'VK220');
});

test('Follieri: oggi pomeriggio alle 14, "virgola" diventa punteggiatura', () => {
  const c = uno('Follieri appuntamento oggi pomeriggio alle 14 sanificazione VK 135 virgola voleva comunque sapere dei prezzi');
  assert.equal(c.data, '2026-11-26');
  assert.equal(c.ora, '14:00');
  assert.equal(c.modello, 'VK135');
  assert.doesNotMatch(c.note, /virgola/);
  assert.match(c.note, /sapere dei prezzi/);
});

test('Giovanardi: 23 dicembre, richiamo 7 giorni prima, telefono', () => {
  const c = uno('Giovanardi appuntamento dicembre 23 richiamare una settimana prima al numero 333 333 333 3');
  assert.equal(c.data, '2026-12-23');
  assert.equal(c.ora, null);
  assert.equal(c.telefono, '3333333333');
  assert.deepEqual(c.richiamo, { giorniPrima: 7, data: '2026-12-16' });
  assert.ok(c.avvisi.some((a) => a.includes("Manca l'ora")));
});

test('Fuochi: ripassare alle 18, giorno non detto = oggi con avviso', () => {
  const c = uno("Fuochi c'era solo il figlio ripassare alle 18");
  assert.equal(c.identificativo, 'Fuochi');
  assert.equal(c.esito, 'ripassare');
  assert.equal(c.data, '2026-11-26');
  assert.equal(c.ora, '18:00');
  assert.equal(c.note, "c'era solo il figlio");
  assert.ok(c.avvisi.some((a) => a.includes('Giorno non detto')));
});

test('Ricciardi: settimana prossima = da fissare, mai una data inventata', () => {
  const c = uno('Ricciardi ripassare settimana prossima non aveva tempo meglio verso sera ore 18');
  assert.equal(c.data, null);
  assert.equal(c.daFissare, true);
  assert.equal(c.ora, '18:00');
  assert.equal(c.oraTipo, 'verso');
});

test('Mitev: "passare" = ripassare, cognome si ferma a "marito"', () => {
  const c = uno("Mitev marito ha detto di passare domani alle 14 quello c'è anche la moglie");
  assert.equal(c.identificativo, 'Mitev');
  assert.equal(c.esito, 'ripassare');
  assert.equal(c.data, '2026-11-27');
  assert.equal(c.ora, '14:00');
});

test('posizioni: via, paese + via, civico con lettera', () => {
  assert.equal(uno('Adesso via Alfieri').via, 'Via Alfieri');
  const p = uno('Adesso Santo Stefano Lodigiano via Roma');
  assert.equal(p.tipo, 'posizione');
  assert.equal(p.comune, 'Santo Stefano Lodigiano');
  assert.equal(p.via, 'Via Roma');
  const q = uno("Adesso Castelnuovo Bocca d'Adda via Rocca Stanga 12 a");
  assert.equal(q.comune, "Castelnuovo Bocca d'Adda");
  assert.equal(q.via, 'Via Rocca Stanga');
  assert.equal(q.civico, '12A');
});

test('cambio via mantiene il paese; cambio paese azzera civico e condominio', () => {
  let r = analizza('Adesso Santo Stefano Lodigiano via Roma', { now });
  r = analizza('Civico 30 condominio 12 campanelli', { now, ctx: r.ctx });
  assert.deepEqual(r.ctx.condominio, { civico: '30', campanelli: 12 });
  r = analizza('Adesso via Alfieri', { now, ctx: r.ctx });
  assert.equal(r.ctx.comune, 'Santo Stefano Lodigiano');
  assert.equal(r.ctx.condominio, null);
});

test('condominio: posizione con numero di campanelli; i contatti successivi ci appartengono', () => {
  let r = analizza('Civico 30 condominio 12 campanelli', { now, ctx: { via: 'Via Roma' } });
  const p = r.items[0];
  assert.equal(p.sottotipo, 'condominio');
  assert.equal(p.campanelli, 12);
  r = analizza('Rossi non interessato', { now, ctx: r.ctx });
  assert.deepEqual(r.items[0].condominio, { civico: '30', campanelli: 12 });
  r = analizza('Civico 12 non interessato', { now, ctx: r.ctx });
  assert.equal(r.items[0].condominio, null, 'un altro civico chiude il condominio');
});

test('Giorgiani: "non interessato" vince su "passare"; la nota chiede conferma', () => {
  const c = uno('Giorgiani non interessato dice di passare però dai vicini');
  assert.equal(c.esito, 'non_interessato');
  assert.equal(c.note, 'dice di passare però dai vicini');
  assert.equal(c.daConfermare, true);
});

test('civico come identificativo', () => {
  const a = uno('Civico 12 non interessato');
  assert.equal(a.identificativo, 'Civico 12');
  assert.equal(a.daConfermare, false);
  const b = uno("Civico 8 ripassare quando c'è anche la moglie ovvero dopo le 19");
  assert.equal(b.esito, 'ripassare');
  assert.equal(b.ora, '19:00');
  assert.equal(b.oraTipo, 'dopo');
});

test('Civico 15: "martedì 4 dicembre" ma il 4 è venerdì → avviso', () => {
  const c = uno('Civico 15 appuntamento martedì 4 dicembre ore 15:30 per igiene VK 121');
  assert.equal(c.data, '2026-12-04');
  assert.equal(c.ora, '15:30');
  assert.equal(c.pretesto, 'igiene');
  assert.equal(c.modello, 'VK121');
  assert.ok(c.avvisi.some((a) => a.includes('venerdì')));
});

test('ore del pomeriggio dette come 1–7', () => {
  const c = uno('Bianchi appuntamento domani alle 3');
  assert.equal(c.ora, '15:00');
  const d = uno('Bianchi appuntamento domani mattina alle 7');
  assert.equal(d.ora, '07:00');
  const e = uno('Bianchi appuntamento domani alle 15 e 30');
  assert.equal(e.ora, '15:30');
});

test('orario già passato oggi → avviso', () => {
  const c = uno('Verdi appuntamento oggi alle 9');
  assert.ok(c.avvisi.some((a) => a.includes('già passato')));
});

test('esito non capito → da confermare', () => {
  const c = uno('Ferrari ha un cane');
  assert.equal(c.esito, null);
  assert.equal(c.daConfermare, true);
});

test('più frasi in una sola dettatura', () => {
  const r = analizza('Adesso via Roma Nicolini assente', { now });
  assert.equal(r.items.length, 1, 'senza separatore resta una posizione');
  const r2 = analizza('Nicolini assente. Adesso via Roma', { now });
  assert.equal(r2.items.length, 2);
  assert.equal(r2.items[0].esito, 'assente');
  assert.equal(r2.items[1].via, 'Via Roma');
});

test('pretesto e modello non si ripetono nelle note', () => {
  const c = uno('Follieri appuntamento oggi pomeriggio alle 14 sanificazione VK 135 virgola voleva comunque sapere dei prezzi');
  assert.equal(c.note, 'voleva comunque sapere dei prezzi');
  assert.equal(uno('Galli appuntamento lunedì alle 11 per sanificazione vk220').note, '');
});

test('il civico di un contatto non passa al contatto successivo', () => {
  let r = analizza('Civico 15 non interessato', { now, ctx: { via: 'Via Roma' } });
  r = analizza('Rossi assente', { now, ctx: r.ctx });
  assert.equal(r.items[0].civico, null);
});

test('civico seguito dal cognome (come detta Dani)', () => {
  const ctx = { comune: 'Carpaneto', via: 'Via Roma' };
  const a = uno('Civico 12 Rossi assente', ctx);
  assert.equal(a.identificativo, 'Rossi');
  assert.equal(a.civico, '12');
  assert.equal(a.esito, 'assente');
  assert.equal(a.note, '');
  assert.equal(a.daConfermare, false);
  const b = uno('civico 8 bianchi appuntamento domani alle 17', ctx);
  assert.equal(b.identificativo, 'Bianchi');
  assert.equal(b.civico, '8');
  assert.equal(b.ora, '17:00');
  const c = uno('Civico 15 Con tardi appuntamento lunedì alle 11', ctx);
  assert.equal(c.identificativo, 'Con Tardi');
  assert.equal(c.civico, '15');
  const d = uno("Civico 4 Mitev marito ha detto di passare domani alle 14", ctx);
  assert.equal(d.identificativo, 'Mitev');
  assert.match(d.note, /marito/);
});

test('numero senza la parola civico', () => {
  const a = uno('12 Rossi non interessato', { via: 'Via Roma' });
  assert.equal(a.identificativo, 'Rossi');
  assert.equal(a.civico, '12');
  assert.equal(uno('30 condominio 8 campanelli').campanelli, 8);
});

test('civico senza cognome resta "Civico N"', () => {
  assert.equal(uno('Civico 12 non interessato').identificativo, 'Civico 12');
  assert.equal(uno("Civico 8 ripassare dopo le 19").identificativo, 'Civico 8');
});

test('numeri scritti in lettere dalla tastiera (caso di Dani 27/11: "Civico tre condominio 12 Campanelli")', () => {
  const p = uno('Civico tre condominio 12 Campanelli');
  assert.equal(p.tipo, 'posizione');
  assert.equal(p.sottotipo, 'condominio');
  assert.equal(p.civico, '3');
  assert.equal(p.campanelli, 12);
  const q = uno('Civico ventotto condominio dodici campanelli');
  assert.equal(q.civico, '28');
  assert.equal(q.campanelli, 12);
  const r = uno('civico tre Rossi assente');
  assert.equal(r.identificativo, 'Rossi');
  assert.equal(r.civico, '3');
  const s = uno('Bianchi appuntamento domani alle sei e mezza');
  assert.equal(s.ora, '18:30');
  const d = uno('Verdi appuntamento il tre dicembre alle dieci');
  assert.equal(d.data, '2026-12-03');
  assert.equal(d.ora, '10:00');
});

test('le parole-numero fuori contesto non vengono toccate', () => {
  const c = uno('Giovanardi appuntamento dicembre 23 richiamare una settimana prima');
  assert.deepEqual(c.richiamo, { giorniPrima: 7, data: '2026-12-16' });
  const n = uno('Rossi non interessato sei già cliente');
  assert.match(n.note, /sei già cliente/);
});

test('"le due" in una nota resta in lettere', () => {
  const c = uno('Rossi non interessato hanno le due figlie');
  assert.match(c.note, /le due figlie/);
});

test('condominio detto in altri modi (caso di Dani 27/11: bloccato davanti al condominio)', () => {
  const ctx = { comune: 'Piacenza', via: 'Via Dino Laudi', civico: '3' };
  const casi = [
    ['Condominio 12 campanelli', '3', 12],
    ['condominio di 12 campanelli', '3', 12],
    ['12 campanelli', '3', 12],
    ['Condominio civico 3 da 12 campanelli', '3', 12],
    ['Civico 3 - condominio 12 campanelli', '3', 12],
    ['Civico 3, condominio 12 campanelli', '3', 12],
    ['Civico 3 è un condominio da 12 campanelli', '3', 12],
    ['condominio dodici campanelli', '3', 12],
    ['Civico 5 condominio con 8 appartamenti', '5', 8],
  ];
  for (const [frase, civico, campanelli] of casi) {
    const r = analizza(frase, { now, ctx });
    const p = r.items[r.items.length - 1];
    assert.equal(p.sottotipo, 'condominio', frase);
    assert.equal(p.civico, civico, frase);
    assert.equal(p.campanelli, campanelli, frase);
    assert.deepEqual(r.ctx.condominio, { civico, campanelli }, frase);
  }
});

test('"Civico 3. Condominio 12 campanelli" (punto messo dalla tastiera)', () => {
  const r = analizza('Civico 3. Condominio 12 campanelli', { now, ctx: { via: 'Via Roma' } });
  const ultimo = r.items[r.items.length - 1];
  assert.equal(ultimo.sottotipo, 'condominio');
  assert.equal(ultimo.civico, '3');
  assert.equal(ultimo.campanelli, 12);
});

test('condominio senza civico né civico corrente: avvisa', () => {
  const p = uno('Condominio 12 campanelli', { via: 'Via Roma' });
  assert.equal(p.sottotipo, 'condominio');
  assert.equal(p.campanelli, 12);
  assert.ok(p.avvisi.some((a) => a.includes('Manca il civico')));
});

test('con un esito resta un contatto, anche se si parla di condominio', () => {
  const c = uno('Rossi non interessato vive in un condominio da 12 campanelli', { via: 'Via Roma', civico: '3' });
  assert.equal(c.tipo, 'contatto');
  assert.equal(c.identificativo, 'Rossi');
  assert.equal(c.esito, 'non_interessato');
});

test('"Neri baccianella assent" (la tastiera ha tagliato la e — Dani 27/11)', () => {
  const c = uno('Neri baccianella assent', { via: 'Via Roma' });
  assert.equal(c.tipo, 'contatto');
  assert.equal(c.esito, 'assente');
  assert.equal(c.identificativo.toLowerCase(), 'neri baccianella');
});

test('"assent" non tocca parole più lunghe', () => {
  const c = uno('Rossi assentarsi non interessato', { via: 'Via Roma' });
  assert.equal(c.esito, 'non_interessato');
});

test('cognome seguito dal civico: "civico" non entra mai nel cognome (Dani 30/11)', () => {
  const ctx = { comune: 'Carpaneto', via: 'Via Roma' };
  for (const [testo, esito] of [
    ['Rossi civico 12 assente', 'assente'],
    ['Rossi civico dodici non interessato', 'non_interessato'],
    ['Rossi, civico 12, assente', 'assente'],
    ['Rossi al civico 12 assente', 'assente'],
    ['Rossi assente civico 12', 'assente'],
  ]) {
    const c = uno(testo, ctx);
    assert.equal(c.identificativo, 'Rossi', testo);
    assert.equal(c.civico, '12', testo);
    assert.equal(c.esito, esito, testo);
    assert.equal(c.note, '', testo);
    assert.ok(c.testoOriginale.startsWith('Rossi'), 'il testo dettato resta com era: ' + c.testoOriginale);
  }
  const d = uno('Boselli terret civico 4b appuntamento domani alle 17', ctx);
  assert.equal(d.identificativo, 'Boselli Terret');
  assert.equal(d.civico, '4B');
  assert.equal(d.ora, '17:00');
  // dentro un condominio: stesso civico → resta nel condominio
  let r = analizza('Civico 30 condominio 12 campanelli', { now, ctx });
  r = analizza('Rossi civico 30 assente', { now, ctx: r.ctx });
  assert.equal(r.items[0].identificativo, 'Rossi');
  assert.equal(r.items[0].condominio?.civico, '30');
  // un numero di telefono dopo "numero" non diventa un civico
  const t = uno('Verdi appuntamento domani alle 17 numero 333 123 4567', ctx);
  assert.equal(t.identificativo, 'Verdi');
});

// ---------- frasi di Dani del 27/11 e 01/12 (testo esatto) ----------
const ctxDani = { comune: 'Stradella', via: 'Via Po' };

test('«Richardi asiente»: "asiente" è assente e non entra nel cognome (Dani 01/12)', () => {
  const c = analizza('Richardi asiente', { now: new Date(2026, 11, 1, 14, 52), ctx: ctxDani }).items[0];
  assert.equal(c.identificativo, 'Richardi');
  assert.equal(c.esito, 'assente');
  assert.equal(c.daConfermare, false);
});

test('«Civico 14 lettieri libri»: solo civico e cognome → assente, il segno di default (Dani 01/12)', () => {
  const c = analizza('Civico 14 lettieri libri', { now: new Date(2026, 11, 1, 15, 27), ctx: ctxDani }).items[0];
  assert.equal(c.identificativo, 'Lettieri Libri');
  assert.equal(c.civico, '14');
  assert.equal(c.esito, 'assente');
  assert.equal(c.esitoSottinteso, true);
  assert.equal(c.daConfermare, false);
  // solo il cognome, senza civico: anche
  assert.equal(uno('Bianchi', ctxDani).esito, 'assente');
  // "Civico 14" da solo resta un cambio di posizione, non un contatto
  assert.equal(uno('Civico 14', ctxDani).tipo, 'posizione');
});

test('assente sottinteso solo se non c\'è altro: con note o parole da esito l\'app chiede', () => {
  for (const t of ['Ferrari ha un cane', 'Rossi interessato', 'Rossi passa domani', 'Rossi 333 123 4567', 'Rossi VK220']) {
    const c = uno(t, ctxDani);
    assert.equal(c.esito, null, t);
    assert.equal(c.daConfermare, true, t);
    assert.ok(!c.esitoSottinteso, t);
  }
});

test('«Civico 10 appuntamento lunedì da fissare chiamare Sofia scriverle»: da fissare, nessun lunedì inventato (Dani 01/12)', () => {
  const c = analizza('Civico 10 appuntamento lunedì da fissare chiamare Sofia scriverle',
    { now: new Date(2026, 11, 1, 19, 34), ctx: ctxDani }).items[0];
  assert.equal(c.identificativo, 'Civico 10');
  assert.equal(c.esito, 'appuntamento');
  assert.equal(c.data, null);
  assert.equal(c.ora, null);
  assert.equal(c.daFissare, true);
  assert.equal(c.daConfermare, true);
  assert.match(c.note, /lunedì/, 'il giorno detto resta nelle note');
  assert.match(c.note, /Sofia/);
  // senza "da fissare" il lunedì resta lunedì
  assert.equal(analizza('Civico 10 appuntamento lunedì alle 17', { now: new Date(2026, 11, 1, 19, 34), ctx: ctxDani }).items[0].data, '2026-12-07');
});

test('«Mitser miceva assente»: la correzione imparata diventa «Mitsev Miceva» (Dani 27/11)', () => {
  const c = analizza('Mitser miceva assente', { now: new Date(2026, 10, 27, 18, 37), ctx: ctxDani, correzioni: [{ da: 'Mitser miceva', a: 'Mitsev Miceva' }] }).items[0];
  assert.equal(c.identificativo, 'Mitsev Miceva');
  assert.equal(c.esito, 'assente');
});

// ---------- Frasi di Dani del 02/12 e 03/12 (parte 3 di 3) ----------

test('«Civico 2 asse»: "asse" è assente tagliato, non un cognome (Dani 02/12)', () => {
  const c = analizza('Civico 2 asse', { now: new Date(2026, 11, 2, 11, 50), ctx: ctxDani }).items[0];
  assert.equal(c.identificativo, 'Civico 2');
  assert.equal(c.civico, '2');
  assert.equal(c.esito, 'assente');
  assert.equal(c.daConfermare, false);
  // "assen" tagliato allo stesso modo; un cognome che comincia con "Asse" resta intero
  assert.deepEqual([uno('Rossi assen').identificativo, uno('Rossi assen').esito], ['Rossi', 'assente']);
  assert.equal(uno('Asserini assente').identificativo, 'Asserini');
});

test('«Civico 45 ripassare domattina…»: "domattina" = domani, senza ora (Dani 02/12)', () => {
  const c = analizza('Civico 45 ripassare domattina marito stra gentile diamogli da colpa al massimo che tanto lui ci sta non clienti',
    { now: new Date(2026, 11, 2, 16, 31), ctx: ctxDani }).items[0];
  assert.equal(c.esito, 'ripassare');
  assert.equal(c.data, '2026-12-03');
  assert.equal(c.ora, null);
  assert.equal(c.daFissare, false);
  assert.ok(!/domattina/i.test(c.note), c.note);
  assert.match(c.note, /marito stra gentile/);
});

test('«Barabaschi ripassare più tardi…»: "più tardi" = oggi, senza ora (Dani 03/12)', () => {
  const c = analizza("Barabaschi ripassare più tardi quando c'è anche la mamma", { now: new Date(2026, 11, 3, 10, 50), ctx: ctxDani }).items[0];
  assert.equal(c.identificativo, 'Barabaschi');
  assert.equal(c.esito, 'ripassare');
  assert.equal(c.data, '2026-12-03');
  assert.equal(c.ora, null);
  assert.equal(c.daFissare, false);
  assert.match(c.note, /quando c'è anche la mamma/);
});

test('«Allora civico 6A ripassare…»: "Allora" è un intercalare, non il cognome (Dani 03/12)', () => {
  const c = analizza('Allora civico 6A ripassare e parlato con la figlia', { now: new Date(2026, 11, 3, 11, 53), ctx: ctxDani }).items[0];
  assert.equal(c.identificativo, 'Civico 6A');
  assert.equal(c.civico, '6A');
  assert.equal(c.esito, 'ripassare');
  assert.match(c.note, /parlato con la figlia/);
  assert.equal(c.testoOriginale, 'Allora civico 6A ripassare e parlato con la figlia'); // il testo detto resta com'è
  assert.equal(uno('Allora Rossi assente').identificativo, 'Rossi');
  const r = analizza('Allora, adesso via Roma', { now, ctx: {} });
  assert.deepEqual(r.items.map((i) => i.tipo), ['posizione']);
  assert.equal(r.ctx.via, 'Via Roma');
});

// ---------- Frasi di Dani del 04/12 ----------

test('«Civico 4 assenza»: "assenza" è assente, non un cognome (Dani 04/12)', () => {
  const c = analizza('Civico 4 assenza', { now: new Date(2026, 11, 4, 10, 19), ctx: ctxDani }).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito, c.daConfermare], ['Civico 4', '4', 'assente', false]);
});

test('«Serroni Sartori e assente»: la "e" prima dell\'esito non fa parte del cognome (Dani 04/12)', () => {
  const c = analizza('Serroni Sartori e assente', { now: new Date(2026, 11, 4, 10, 31), ctx: ctxDani }).items[0];
  assert.deepEqual([c.identificativo, c.esito], ['Serroni Sartori', 'assente']);
  assert.equal(uno('Rossi e Bianchi assenti').identificativo, 'Rossi E Bianchi'); // due cognomi restano due cognomi
});

test('«Tipico 1 covini cappato»: "tipico" è "civico" sentito male, e senza esito vale assente (Dani 04/12)', () => {
  const c = analizza('Tipico 1 covini cappato', { now: new Date(2026, 11, 4, 12, 37), ctx: ctxDani }).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito, c.daConfermare], ['Covini Cappato', '1', 'assente', false]);
  assert.equal(c.testoOriginale, 'Tipico 1 covini cappato');
});

test('«Civico 16 sulla via principale non interessante»: "non interessante" = non interessato (Dani 04/12)', () => {
  const c = analizza('Civico 16 sulla via principale non interessante', { now: new Date(2026, 11, 4, 16, 54), ctx: ctxDani }).items[0];
  assert.deepEqual([c.civico, c.esito, c.daConfermare], ['16', 'non_interessato', false]);
  assert.ok(!/interessant/.test(c.note), c.note);
});

test('«Civico 3 barone de Bartolo Non interessato»: una correzione verso "Civico 3" non cancella il cognome (Dani 04/12)', () => {
  const correzioni = [{ da: 'barone de bartolo', a: 'Civico 3' }, { da: 'killie nessi', a: 'Achilli Nesci' }];
  const c = analizza('Civico 3 barone de Bartolo Non interessato', { now: new Date(2026, 11, 4, 10, 28), ctx: ctxDani, correzioni }).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Barone De Bartolo', '3', 'non_interessato']);
  // le correzioni da cognome a cognome continuano a funzionare
  assert.equal(analizza('Killie Nessi assente', { now, ctx: ctxDani, correzioni }).items[0].identificativo, 'Achilli Nesci');
});

test('Civico sentito male con internet e rumore: "vico", "civile"… + numero = civico, anche in mezzo (Dani 14/12)', () => {
  const o = { now: new Date(2026, 11, 14, 10, 0), ctx: ctxDani };
  for (const [frase, cognome] of [['Vico 14 Lettieri assente', 'Lettieri'], ['Civile 14 Lettieri assente', 'Lettieri'],
    ['Lettieri vico 14 assente', 'Lettieri'], ['Tipico 14 Lettieri', 'Lettieri']]) {
    const c = analizza(frase, o).items[0];
    assert.deepEqual([c.identificativo, c.civico, c.esito], [cognome, '14', 'assente'], frase);
  }
});

test('Solo il numero all\'inizio = civico, senza dire "civico" (Dani 14/12)', () => {
  const o = { now: new Date(2026, 11, 14, 10, 0), ctx: ctxDani };
  let c = analizza('14 Lettieri assente', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Lettieri', '14', 'assente']);
  c = analizza('14 assente', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Civico 14', '14', 'assente']);
  c = analizza('14 Lettieri appuntamento venerdì alle 15', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Lettieri', '14', 'appuntamento']);
});

test('«Lettieri numero 14 assente»: "numero N" dopo il cognome va nel civico, ma un telefono resta telefono (Dani 14/12)', () => {
  const o = { now: new Date(2026, 11, 14, 10, 0), ctx: ctxDani };
  const c = analizza('Lettieri numero 14 assente', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Lettieri', '14', 'assente']);
  const t = analizza('Rossi appuntamento domani alle 17 numero 333 1234567', o).items[0];
  assert.deepEqual([t.identificativo, t.civico, t.esito], ['Rossi', null, 'appuntamento']);
});

// ---------- Frasi di Dani 04–15/12 (mandate il 16/12) ----------

test('Numero in lettere all\'inizio = civico: «Undici fiordelisi…», «Quattro villani…», «Sei assente», «Cento vercesi…», «Trenta scabrosetti…» (Dani 05–15/12)', () => {
  const o = { now: new Date(2026, 11, 14, 12, 0), ctx: ctxDani };
  for (const [frase, cognome, civico, esito] of [
    ['Undici fiordelisi capriglione assente', 'Fiordelisi Capriglione', '11', 'assente'],
    ['Quattro villani Ginetta non interessati', 'Villani Ginetta', '4', 'non_interessato'],
    ['Sei assente', 'Civico 6', '6', 'assente'],
    ['Cento vercesi assenti buonasera', 'Vercesi', '100', 'assente'],
    ['Trenta scabrosetti cagliogna assente', 'Scabrosetti Cagliogna', '30', 'assente'],
    ['Ventitré Rossi assente', 'Rossi', '23', 'assente'],
  ]) {
    const c = analizza(frase, o).items[0];
    assert.deepEqual([c.identificativo, c.civico, c.esito], [cognome, civico, esito], frase);
  }
  // "Una", "Un", "Uno" all'inizio sono articoli, non il civico 1
  const a = analizza('Una signora anziana assente', o).items[0];
  assert.equal(a.civico, null);
});

test('«Il numero 7 non interessato»: "il" prima di numero/civico non è il cognome (Dani 15/12)', () => {
  const o = { now: new Date(2026, 11, 15, 12, 9), ctx: ctxDani };
  const c = analizza('Il numero 7 non interessato', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Civico 7', '7', 'non_interessato']);
  const d = analizza('Il civico 8 Rossi assente', o).items[0];
  assert.deepEqual([d.identificativo, d.civico, d.esito], ['Rossi', '8', 'assente']);
});

test('«Civico 6Malacridi assente»: numero attaccato al cognome (Dani 14/12)', () => {
  const o = { now: new Date(2026, 11, 14, 12, 7), ctx: ctxDani };
  const c = analizza('Civico 6Malacridi assente', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Malacridi', '6', 'assente']);
  // la lettera del civico resta attaccata: "26b" è il civico 26B, "3 bis" non si spezza
  const b = analizza('Civico 26b Rossi assente', o).items[0];
  assert.deepEqual([b.identificativo, b.civico], ['Rossi', '26B']);
});

test('«Civico 32 non interessa», «…mai interessato» = non interessato (Dani 09–10/12)', () => {
  const o = { now: new Date(2026, 11, 10, 11, 9), ctx: ctxDani };
  const c = analizza('Civico 32 non interessa', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Civico 32', '32', 'non_interessato']);
  const d = analizza('Civico 19 a dmitloop mai interessato', o).items[0];
  // "19 a" resta il civico 19A: è il modo in cui Dani dice i civici con la lettera
  assert.deepEqual([d.identificativo, d.civico, d.esito], ['Dmitloop', '19A', 'non_interessato']);
  assert.equal(analizza('Rossi non mi interessa', o).items[0].esito, 'non_interessato');
});

test('«…appuntamento 17:30 per servizio di cortesia»: ora detta senza "alle" = oggi a quell\'ora (Dani 14/12)', () => {
  const o = { now: new Date(2026, 11, 14, 11, 55), ctx: ctxDani };
  const c = analizza('Civico 102 ragazza gentile appuntamento 17:30 per servizio di cortesia', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito, c.data, c.ora], ['Ragazza Gentile', '102', 'appuntamento', '2026-12-14', '17:30']);
  const d = analizza('Rossi appuntamento venerdì 15:30', o).items[0];
  assert.deepEqual([d.data, d.ora], ['2026-12-18', '15:30']);
});

test('«Numero 64 mandato the haius accent»: "accent" = assente, fuori dal cognome (Dani 15/12)', () => {
  const o = { now: new Date(2026, 11, 15, 12, 14), ctx: ctxDani };
  const c = analizza('Numero 64 mandato the haius accent', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito], ['Mandato The Haius', '64', 'assente']);
});

test('«Bo ascenter»: "ascenter" = assente, fuori dal cognome (Dani 17/12)', () => {
  const o = { now: new Date(2026, 11, 17, 14, 54), ctx: ctxDani };
  const c = analizza('Bo ascenter', o).items[0];
  assert.deepEqual([c.identificativo, c.esito, c.esitoSottinteso ?? false], ['Bo', 'assente', false]);
  for (const t of ['Rossi ascente', 'Rossi assenter']) {
    const d = analizza(t, o).items[0];
    assert.deepEqual([d.identificativo, d.esito], ['Rossi', 'assente'], t);
  }
});

test('«Smeraldi Rovato 15 appuntamento venerdì ore 15:00»: numero subito dopo il cognome = civico (Dani 16/12)', () => {
  const o = { now: new Date(2026, 11, 16, 11, 0), ctx: ctxDani };
  const c = analizza('Smeraldi Rovato 15 appuntamento venerdì ore 15:00', o).items[0];
  assert.deepEqual([c.identificativo, c.civico, c.esito, c.data, c.ora], ['Smeraldi Rovato', '15', 'appuntamento', '2026-12-18', '15:00']);
  const d = analizza('Lettieri 14 assente', o).items[0];
  assert.deepEqual([d.identificativo, d.civico, d.esito], ['Lettieri', '14', 'assente']);
  const e = analizza('Lettieri 6 a non interessato', o).items[0];
  assert.deepEqual([e.identificativo, e.civico, e.esito], ['Lettieri', '6A', 'non_interessato']);
  // non è un civico: modello VK, telefono a gruppi, numero non subito prima dell'esito
  const f = analizza('Rossi VK 135 appuntamento venerdì alle 15', o).items[0];
  assert.equal(f.civico, null);
  const g = analizza('Rossi 333 1234567 appuntamento venerdì alle 15', o).items[0];
  assert.equal(g.civico, null);
  const h = analizza('Rossi 14 moglie assente', o).items[0];
  assert.equal(h.civico, null);
});

test('«Di Michele boffi ciao»: un saluto all\'inizio o in fondo non è parte del cognome (Dani 18/12)', () => {
  const o = { now: new Date(2026, 11, 18, 16, 58), ctx: ctxDani };
  const c = analizza('Di Michele boffi ciao', o).items[0];
  assert.deepEqual([c.identificativo, c.esito, c.daConfermare], ['Di Michele Boffi', 'assente', false]);
  assert.equal(c.testoOriginale, 'Di Michele boffi ciao'); // il testo detto resta salvato intero
  for (const [t, nome, esito] of [
    ['Ciao Rossi assente', 'Rossi', 'assente'],
    ['Rossi non interessato grazie arrivederci', 'Rossi', 'non_interessato'],
  ]) {
    const d = analizza(t, o).items[0];
    assert.deepEqual([d.identificativo, d.esito, d.note], [nome, esito, ''], t);
  }
  // un saluto da solo non crea nessun contatto
  assert.equal(analizza('Ciao', o).items.length, 0);
});

test('Dani 22/12: "dimostrazione al volo" = appuntamento di adesso; quello che dice dopo è com\'è andata', () => {
  const c = uno('Civico 12 Rossi dimostrazione al volo');
  assert.deepEqual([c.identificativo, c.civico, c.esito, c.data, c.ora, c.daFissare, c.alVolo, c.testoEsito, c.daConfermare],
    ['Rossi', '12', 'appuntamento', '2026-11-26', '10:09', false, true, '', false]);
  // "non interessato", "domani", "tra 3 mesi" dopo "al volo" non cambiano l'esito del citofono né il giorno
  const d = uno('Lettieri 14 dimostrazione al volo non interessato, ha un Dyson, ripassare domani alle 18');
  assert.deepEqual([d.identificativo, d.civico, d.esito, d.data, d.ora], ['Lettieri', '14', 'appuntamento', '2026-11-26', '10:09']);
  assert.match(d.testoEsito, /^non interessato.*Dyson.*domani alle 18$/);
  assert.equal(uno('Civico 3 dimostrazione al volo venduto').identificativo, 'Civico 3');
  // una dimostrazione fissata resta un appuntamento normale
  const f = uno('Rossi appuntamento domani alle 15 per dimostrazione');
  assert.deepEqual([f.data, f.ora, f.alVolo], ['2026-11-27', '15:00', undefined]);
});
