// Notifiche dentro l'app (la campanella). Funzioni pure + elenco delle novità per Dani.
//
// A ogni nuova versione: aggiungere in cima a NOVITA una voce con la versione e
// 1–3 righe semplici su cosa cambia per Dani (non dettagli tecnici).

export const NOVITA = [
  {
    versione: '1.17.0',
    righe: [
      'I filtri si sommano: tocca "Assenti" e poi "Ripassi" per vederli insieme. Ritocca un tasto per toglierlo, "Tutti" per rivedere tutto.',
      'Con un filtro acceso, dopo una modifica resti dov\'eri: le vie che hai chiuso non si riaprono più.',
      'Se le notifiche non si attivano, ora l\'app dice perché e annota l\'errore per Simona.',
    ],
  },
  {
    versione: '1.16.0',
    righe: [
      'L\'esito lo segni quando vuoi: tocca un appuntamento e poi "Com\'è andata?". Dall\'ora dell\'appuntamento lo trovi già anche nella striscia in alto.',
      'Ti fanno entrare subito? Detta "Civico 12 Rossi dimostrazione al volo": si apre la scheda dell\'esito. Puoi dire tutto insieme: "…al volo, venduto".',
    ],
  },
  {
    versione: '1.15.1',
    righe: ['Se sbagli il civico di un condominio, tocca la sua riga e correggilo: i cognomi dettati lì lo seguono da soli.'],
  },
  {
    versione: '1.15.0',
    righe: ['Tema scuro per la sera: Menu → Tema. Su "Automatico" segue il telefono; al sole prova "Chiaro".'],
  },
  {
    versione: '1.14.0',
    righe: [
      'Backup automatico: se perdi o rompi il telefono, ritrovi clienti e appuntamenti su quello nuovo. Fallo con calma a fine giro: Menu → "Attiva il backup automatico".',
      'L\'app ti propone una password: 5 parole e un numero. Scrivila tutta su un foglio, metti la spunta e tocca Continua.',
      'Il foglio tienilo a casa, non insieme al telefono: senza quella password i dati non li recupera nessuno, nemmeno Simona.',
    ],
  },
  {
    versione: '1.13.3',
    righe: [
      'Anche con "Altro" e "Dimostrativo / offerta" puoi scegliere quando richiamare: tra 1, 3, 6 mesi o un giorno preciso.',
      'Se nei dettagli dici "richiamare tra 2 mesi", la data si mette da sola.',
    ],
  },
  {
    versione: '1.13.2',
    righe: [
      'In Agenda c\'è il calendario: ogni giorno mostra appuntamenti, ripassi, richiami (☎) e vendite (€).',
      'Tocca un giorno per vedere cosa è successo o cosa c\'è in programma, con gli esiti. Con le frecce cambi mese.',
    ],
  },
  {
    versione: '1.12.1',
    righe: [
      '"Com\'è andata?": prima tocca il tasto (c\'è anche "Altro"), poi detta i dettagli sotto.',
      'Le note dell\'appuntamento si vedono anche nella lista e nella scheda del cliente.',
    ],
  },
  {
    versione: '1.12.0',
    righe: [
      'Novità: 2 ore dopo ogni appuntamento l\'app ti chiede "Com\'è andata?". Detta l\'esito o tocca un tasto.',
      'Gli appuntamenti passati senza esito restano in cima all\'Agenda, in "Da aggiornare".',
      '"Non era il momento, richiamare tra 3 mesi": quel giorno alle 9 ti arriva il promemoria per richiamare.',
    ],
  },
  {
    versione: '1.11.0',
    righe: [
      'Sopra la lista ci sono i filtri: tocca "Appuntamenti" (o Assenti, Ripassi, Non interessati) per vedere solo quelli.',
      'Tocca di nuovo lo stesso filtro, o "Tutti", per tornare a vedere tutto. Quando detti, la lista torna da sola su "Tutti".',
    ],
  },
  {
    versione: '1.10.0',
    righe: [
      'Notifiche vere anche a telefono bloccato: Menu → Attiva le notifiche.',
      'Ti avvisa 1 ora prima di ogni appuntamento o ripasso con l\'ora, e alle 19:30 se hai frasi da mandare a Simona.',
    ],
  },
  {
    versione: '1.9.14',
    righe: [
      'Anche il numero detto subito dopo il cognome va nel civico: "Lettieri 14 assente".',
      'Capisce "assente" anche quando la tastiera scrive "ascenter"; un "ciao" detto al cliente non finisce più nel cognome.',
      'Le frasi già mandate a Simona non ricompaiono più se riapri e salvi un contatto.',
    ],
  },
  {
    versione: '1.9.13',
    righe: [
      'Il numero detto per primo va nel civico anche quando la tastiera lo scrive in lettere: "Undici Rossi assente", "Sei assente".',
      'Capisce anche "non interessa", "mai interessato" e "Il numero 7…".',
      'Un\'ora detta senza "alle" ("appuntamento 17:30") viene salvata: se non dici il giorno, è oggi.',
    ],
  },
  {
    versione: '1.9.12',
    righe: [
      'Non serve più dire "civico": basta dire il numero per primo. Esempio: "14 Lettieri assente".',
      'Se la tastiera scrive "vico", "tipico" o "civile" seguito da un numero, l\'app capisce che è il civico.',
      'Funziona anche "Lettieri numero 14 assente".',
    ],
  },
  {
    versione: '1.9.11',
    righe: [
      'Il messaggio "Salvato" / "Aggiornato" con il tasto Annulla ora compare sopra la tastiera, non più nascosto sotto.',
      'Il tasto Annulla resta più a lungo: anche dopo aver chiuso la tastiera hai ancora 10 secondi.',
    ],
  },
  {
    versione: '1.9.10',
    righe: [
      'Quando il telefono è senza rete, l\'app non segnala più un errore mentre cerca gli aggiornamenti: riprova da sola quando torna la rete.',
    ],
  },
  {
    versione: '1.9.9',
    righe: [
      'Ora capisco "assenza", "non interessante" e "Tipico 1" (= Civico 1); la "e" prima di assente non finisce nel cognome.',
      'Se correggi un cognome in "Civico 3", l\'app non lo ricorda più come correzione: il cognome non sparisce la volta dopo.',
      'Sopra la lista ora vedi Oggi + gli ultimi 7 giorni. Toccando un giorno, in cima trovi gli appuntamenti e i ripassi fissati per quel giorno.',
    ],
  },
  {
    versione: '1.9.8',
    righe: [
      'Sotto ogni via vedi quanti assenti, non interessati, appuntamenti e ripassi, come nei condomini.',
      'Nei citofoni della via ora contano anche i campanelli dei condomini.',
    ],
  },
  {
    versione: '1.9.7',
    righe: [
      'Ora capisco "domattina" (domani) e "più tardi" (oggi) per i ripassi.',
      '"Asse" tagliato vale assente; "Allora" all\'inizio della frase non diventa più un cognome.',
    ],
  },
  {
    versione: '1.9.6',
    righe: [
      'La riga del condominio ora conta giusto: assenti, non interessati, appuntamenti e ripassi.',
      'Se detti solo il civico ("Civico 6 assente") il cognome resta vuoto: il 6 lo vedi a sinistra.',
    ],
  },
  {
    versione: '1.9.5',
    righe: [
      'Se hai sbagliato il civico, tocca la riga: accanto al cognome c\'è il campo Civico, scrivi quello giusto e tocca Conferma.',
    ],
  },
  {
    versione: '1.9.4',
    righe: [
      'Se detti solo civico e cognome ("Civico 14 Lettieri") l\'app segna assente da sola. Se il cliente aveva già un appuntamento, l\'appuntamento resta.',
      'Se dici "da fissare" (es. "appuntamento lunedì da fissare") l\'app non mette nessun giorno: resta da fissare, e quello che hai detto resta nelle note.',
    ],
  },
  {
    versione: '1.9.3',
    righe: [
      'Se l\'app ha un problema te lo dice con un avviso rosso: la frase resta nel campo, tocca Invia per riprovare.',
      'L\'errore viene annotato da solo: in Menu trovi "Errori dell\'app da mandare a Simona". Mandalo la sera insieme alle frasi.',
    ],
  },
  {
    versione: '1.9.2',
    righe: [
      'Corretto: «Civico 3 assente» in una via nuova non modifica più il Civico 3 di un\'altra via. L\'app aggiorna un contatto solo se è nella stessa via.',
    ],
  },
  {
    versione: '1.9.1',
    righe: [
      'Puoi dire il civico anche dopo il cognome: «Rossi civico 12 assente». Il cognome resta Rossi e il 12 va nel civico.',
    ],
  },
  {
    versione: '1.9.0',
    righe: [
      'Sopra la lista ci sono i tasti dei giorni: Oggi, Ieri e gli ultimi giorni di lavoro. Tocca un giorno per rivedere i suoi citofoni, via per via.',
      'Quando detti, l\'app torna da sola a Oggi. I dati dei giorni passati restano tutti salvati.',
    ],
  },
  {
    versione: '1.8.0',
    righe: [
      'Puoi aggiornare un cliente a voce: ridetta civico e cognome con il nuovo esito (es. "Civico 12 Bisotti appuntamento sabato alle 10"). L\'app aggiorna quello già in lista, senza doppioni.',
      'Se oggi ci sono due clienti con lo stesso cognome e civico, l\'app ti chiede quale.',
      'I cognomi in più parti (es. "Boselli Terret") si salvano senza chiederti conferma.',
    ],
  },
  {
    versione: '1.7.4',
    righe: [
      'Frasi da mandare a Simona: se sono tante, l\'app le divide in più messaggi. Tocca le parti una alla volta.',
      'Nel Menu c\'è "Rimetti in elenco le frasi già mandate": toccalo una volta e rimanda a Simona quelle di oggi.',
      'Quando cambi "assente" in non interessato, appuntamento o ripassare dopo aver parlato col cliente, non finisce più tra le frasi da mandare a Simona.',
    ],
  },
  {
    versione: '1.7.3',
    righe: ['Quando correggi una riga della lista e confermi, resti nello stesso punto: niente più ritorno in cima e niente tastiera.'],
  },
  {
    versione: '1.7.2',
    righe: ['Il condominio si può dire in più modi: "Condominio 12 campanelli", "12 campanelli", "Condominio civico 3 da 12 campanelli". Se non dici il civico, usa quello in cui sei.'],
  },
  {
    versione: '1.7.1',
    righe: ['Se la tastiera scrive i numeri in lettere ("civico tre", "dodici campanelli", "alle sei") l\'app ora li capisce.'],
  },
  {
    versione: '1.7.0',
    righe: ['L\'ultimo campanello suonato ora è in alto, il primo in fondo. Anche dentro i condomini.'],
  },
  {
    versione: '1.6.1',
    righe: ['Nei condomini, sotto ogni condominio trovi i suoi cognomi nell\'ordine in cui li hai dettati. Poi il condominio successivo.'],
  },
  {
    versione: '1.6.0',
    righe: [
      'Arriva la campanella: qui trovi gli aggiornamenti e cosa è cambiato.',
      'Quando c\'è una versione nuova, tocca Aggiorna dalla campanella. Quello che stavi dettando non si perde.',
    ],
  },
  {
    versione: '1.5.0',
    righe: ['I condomini compaiono nella tendina della via: toccali per correggere i campanelli o eliminarli.'],
  },
];

// "1.10.0" > "1.9.2"
export function confrontaVersioni(a, b) {
  const pa = String(a ?? '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b ?? '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/**
 * Novità da mostrare dopo un aggiornamento: le versioni più nuove dell'ultima vista,
 * fino a quella installata. Alla prima installazione (ultimaVista nulla) solo quella installata.
 */
export function novitaDaMostrare(ultimaVista, installata, novita = NOVITA) {
  if (!ultimaVista) return novita.filter((n) => confrontaVersioni(n.versione, installata) === 0);
  return novita.filter((n) => confrontaVersioni(n.versione, ultimaVista) > 0 && confrontaVersioni(n.versione, installata) <= 0);
}

export function nonLette(notifiche) {
  return notifiche.filter((n) => !n.letta).length;
}
