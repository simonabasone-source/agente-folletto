"""Crea la COPIA DI PROVA dell'app nella cartella prova/ (pubblicata su .../agente-folletto/prova/).

Serve a provare le novità (es. le notifiche) sul telefono di Simona senza toccare l'app di Dani:
- database separato ('agente-folletto-prova'): i dati della prova non si mescolano con quelli veri;
- copie dei file in memoria separate ('folletto-prova-v…');
- nome "PROVA Folletto", colore arancione e una striscia "COPIA DI PROVA" in alto.

Uso:  python3 strumenti/crea_prova.py CARTELLA_SORGENTE CARTELLA_PROVA
      (CARTELLA_SORGENTE = una copia del ramo da provare, es. il ramo "notifiche")
"""
import re
import shutil
import sys
from pathlib import Path

FILE = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons']


def sostituisci(p, coppie):
    s = p.read_text(encoding='utf-8')
    for a, b in coppie:
        if a not in s:
            raise SystemExit(f'{p}: non trovo «{a}»: il file è cambiato, aggiornare crea_prova.py')
        s = s.replace(a, b)
    p.write_text(s, encoding='utf-8')


def crea(sorgente, dest):
    sorgente, dest = Path(sorgente), Path(dest)
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    for f in FILE:
        (shutil.copytree if (sorgente / f).is_dir() else shutil.copy2)(sorgente / f, dest / f)
    sostituisci(dest / 'js/db.js', [("const NOME = 'agente-folletto';", "const NOME = 'agente-folletto-prova';")])
    sostituisci(dest / 'sw.js', [
        ("const VERSIONE = 'folletto-v", "const VERSIONE = 'folletto-prova-v"),
        ("k.startsWith('folletto-v')", "k.startsWith('folletto-prova-v')"),
        ("indexedDB.open('agente-folletto')", "indexedDB.open('agente-folletto-prova')"),
    ])
    sostituisci(dest / 'manifest.webmanifest', [
        ('"name": "Agente Folletto"', '"name": "Agente Folletto - PROVA"'),
        ('"short_name": "Folletto"', '"short_name": "PROVA Folletto"'),
        ('"theme_color": "#0f5f5c"', '"theme_color": "#c2410c"'),
    ])
    sostituisci(dest / 'index.html', [
        ('<title>Agente Folletto</title>', '<title>PROVA Folletto</title>'),
        ('<body>', '<body>\n  <div style="background:#c2410c;color:#fff;text-align:center;font-weight:700;padding:4px">COPIA DI PROVA (non è l\'app di Dani)</div>'),
    ])
    app = dest / 'js/app.js'
    testo = app.read_text(encoding='utf-8')
    nuovo, n = re.subn(r"(const VERSIONE_APP = '[^']*)';", r"\1 - COPIA DI PROVA';", testo, count=1)
    if n != 1:
        raise SystemExit(f'{app}: non trovo VERSIONE_APP: aggiornare crea_prova.py')
    app.write_text(nuovo, encoding='utf-8')


if __name__ == '__main__':
    crea(sys.argv[1], sys.argv[2])
    print('Copia di prova creata in', sys.argv[2])
