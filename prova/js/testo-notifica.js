// Testo delle notifiche sulla schermata di blocco, scritto SUL TELEFONO quando arriva il segnale.
// File senza import/export: lo usa il service worker (importScripts) e lo leggono i test.
//
// msg      = quello che manda il servizio: { tipo, codice, quando }
// contatto = il contatto con quel codice letto dal database del telefono (o null)
// frasi    = quante frasi ci sono da mandare a Simona
// anticipo = minuti di anticipo usati per il promemoria (per capire se l'appuntamento è stato spostato)

(function () {
  const ETICHETTA = { appuntamento: 'Appuntamento', ripasso: 'Ripasso' };
  const ESITO = { appuntamento: 'appuntamento', ripasso: 'ripassare' };
  const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

  function dove(c) {
    const soloCivico = /^civico\s+\S+$/i.test((c.identificativo || '').trim());
    const civ = soloCivico ? '' : (c.civico ? ` ${c.civico}` : '');
    return [c.via ? c.via + civ : null, c.comune].filter(Boolean).join(', ');
  }

  function istante(data, ora) {
    const [y, m, g] = data.split('-').map(Number);
    const [h, mi] = ora.split(':').map(Number);
    return new Date(y, m - 1, g, h, mi).getTime();
  }

  function testoNotifica(msg, contatto, frasi, anticipo) {
    const tipo = msg && msg.tipo;
    const tag = (msg && msg.codice) || tipo || 'folletto';

    if (tipo === 'prova') {
      return { titolo: 'Notifiche attive', corpo: 'Prova riuscita: le notifiche di Agente Folletto arrivano su questo telefono.', tag: 'prova' };
    }

    if (tipo === 'frasi') {
      if (frasi > 0) {
        return { titolo: `${frasi === 1 ? '1 frase' : `${frasi} frasi`} da mandare a Simona`, corpo: 'Apri l\'app: Menu → Frasi da mandare a Simona.', tag };
      }
      return { titolo: 'Frasi già mandate', corpo: 'Oggi non ci sono frasi da mandare a Simona. Grazie!', tag };
    }

    if (tipo === 'esito') {
      const nome = contatto && !/^civico\s+\S+$/i.test((contatto.identificativo || '').trim()) ? contatto.identificativo : null;
      if (!contatto || contatto.esito !== 'appuntamento') {
        return { titolo: 'Promemoria cambiato', corpo: 'Un appuntamento è stato modificato: controlla l\'Agenda.', tag };
      }
      if (contatto.esitoApp) {
        return { titolo: `${nome || 'Appuntamento'}: esito già segnato`, corpo: 'Non devi fare niente.', tag };
      }
      const luogo = dove(contatto);
      return { titolo: `Com'è andata${nome ? ` con ${nome}` : ''}?`, corpo: `Appuntamento delle ${contatto.ora || '—'}${luogo ? ` · ${luogo}` : ''}. Tocca e detta l'esito.`, tag: `esito-${tag}` };
    }

    if (tipo === 'richiamo') {
      if (!contatto || !contatto.richiamo || !contatto.richiamo.data) {
        return { titolo: 'Promemoria cambiato', corpo: 'Un richiamo è stato modificato: controlla l\'Agenda.', tag };
      }
      const nome = /^civico\s+\S+$/i.test((contatto.identificativo || '').trim()) ? '' : contatto.identificativo;
      const corpo = [contatto.telefono, dove(contatto), contatto.esitoApp && contatto.esitoApp.motivo].filter(Boolean).join(' · ') || 'Apri l\'Agenda per i dettagli.';
      return { titolo: `Da richiamare oggi${nome ? `: ${nome}` : ''}`, corpo, tag: `richiamo-${tag}` };
    }

    if (ETICHETTA[tipo]) {
      // il contatto non c'è più o non è più un appuntamento/ripasso con ora
      if (!contatto || contatto.esito !== ESITO[tipo] || contatto.daFissare || !contatto.data || !contatto.ora) {
        return { titolo: 'Promemoria cambiato', corpo: 'Un appuntamento è stato modificato: controlla l\'Agenda.', tag };
      }
      const nome = /^civico\s+\S+$/i.test((contatto.identificativo || '').trim()) ? '' : contatto.identificativo;
      const luogo = dove(contatto);
      const corpo = [nome, luogo].filter(Boolean).join(' · ') || 'Apri l\'Agenda per i dettagli.';
      const previsto = istante(contatto.data, contatto.ora) - (anticipo || 0) * 60000;
      if (msg.quando && Math.abs(previsto - msg.quando) > 60000) {
        // spostato dopo l'ultima sincronizzazione (es. modificato senza rete): si dice il giorno e l'ora giusti
        const g = new Date(istante(contatto.data, contatto.ora));
        return { titolo: `${ETICHETTA[tipo]} spostato: ${GIORNI[g.getDay()]} ${g.getDate()} alle ${contatto.ora}`, corpo, tag };
      }
      return { titolo: `${ETICHETTA[tipo]} alle ${contatto.ora}`, corpo, tag };
    }

    return { titolo: 'Agente Folletto', corpo: 'Apri l\'app per vedere il promemoria.', tag };
  }

  globalThis.testoNotifica = testoNotifica;
})();
