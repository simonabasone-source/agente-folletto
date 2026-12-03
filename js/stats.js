// Numeri della giornata. Funzione pura, testata in tests/stats.test.mjs.
//
// Regole (da Dani, 26/11/2026):
// - condominio "N campanelli": li suona tutti → N campanelli suonati; quelli senza esito dettato = assenti
// - casa singola: ogni contatto dettato = 1 campanello

export function statistiche(posizioni, contatti, giorno) {
  const condomini = posizioni.filter((p) => p.giorno === giorno && p.sottotipo === 'condominio');
  const oggi = contatti.filter((c) => c.giorno === giorno);
  const idCondomini = new Set(condomini.map((p) => p.id));
  // un contatto conta nel condominio solo se quel condominio esiste ancora (Dani può eliminarlo)
  const nelCondominio = (c) => c.condominioId && idCondomini.has(c.condominioId);

  const s = { campanelli: 0, parlati: 0, assenti: 0, nonInteressati: 0, appuntamenti: 0, ripassi: 0, daConfermare: 0 };

  for (const c of oggi) {
    if (c.esito === 'assente') s.assenti++;
    else if (c.esito) s.parlati++;
    if (c.esito === 'non_interessato') s.nonInteressati++;
    if (c.esito === 'appuntamento') s.appuntamenti++;
    if (c.esito === 'ripassare') s.ripassi++;
    if (!c.confermato) s.daConfermare++;
    if (!nelCondominio(c)) s.campanelli++;
  }

  for (const cond of condomini) {
    const dentro = oggi.filter((c) => c.condominioId === cond.id).length;
    const tot = Math.max(cond.campanelli ?? 0, dentro);
    s.campanelli += tot;
    s.assenti += tot - dentro;
  }

  return s;
}

// Riepilogo di un condominio per esito (Dani 03/12): i campanelli senza esito dettato
// e quelli segnati "assente" sono tutti assenti; gli altri esiti si contano a parte.
export function riepilogoCondominio(cond, contatti) {
  const dentro = contatti.filter((c) => c.condominioId === cond.id);
  const tot = Math.max(cond.campanelli ?? 0, dentro.length);
  const conta = (e) => dentro.filter((c) => c.esito === e).length;
  const r = { tot, nonInteressati: conta('non_interessato'), appuntamenti: conta('appuntamento'), ripassi: conta('ripassare') };
  r.assenti = tot - r.nonInteressati - r.appuntamenti - r.ripassi;
  return r;
}

export function testoRiepilogoCondominio(r) {
  const parti = [];
  if (r.assenti) parti.push(`${r.assenti} ${r.assenti === 1 ? 'assente' : 'assenti'}`);
  if (r.nonInteressati) parti.push(`${r.nonInteressati} non ${r.nonInteressati === 1 ? 'interessato' : 'interessati'}`);
  if (r.appuntamenti) parti.push(`${r.appuntamenti} ${r.appuntamenti === 1 ? 'appuntamento' : 'appuntamenti'}`);
  if (r.ripassi) parti.push(`${r.ripassi} da ripassare`);
  return parti.join(' · ') || 'nessun campanello';
}
