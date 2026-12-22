// Tema dell'app: automatico (segue il telefono) / chiaro / scuro (22/12/2026).
// Script normale caricato nella testata, prima di tutto il resto: così di sera non c'è il lampo bianco all'apertura.
// La scelta sta in localStorage (si legge subito, il database no) e vale solo per questo telefono.
(() => {
  // la cartella nel nome tiene separate l'app vera e la copia di prova, che hanno lo stesso indirizzo di base
  const CHIAVE = `tema:${location.pathname.replace(/[^/]*$/, '')}`;
  const telefono = matchMedia('(prefers-color-scheme: dark)');
  let scelta = 'auto';
  try { scelta = localStorage.getItem(CHIAVE) ?? 'auto'; } catch { /* resta automatico */ }

  function applica() {
    const scuro = scelta === 'scuro' || (scelta === 'auto' && telefono.matches);
    document.documentElement.dataset.tema = scuro ? 'scuro' : 'chiaro';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', scuro ? '#0b2f2d' : '#0f5f5c');
  }
  applica();
  telefono.addEventListener('change', applica);

  window.temaApp = {
    get scelta() { return scelta; },
    scegli(t) {
      scelta = ['auto', 'chiaro', 'scuro'].includes(t) ? t : 'auto';
      try { localStorage.setItem(CHIAVE, scelta); } catch { /* vale fino alla chiusura */ }
      applica();
    },
  };
})();
