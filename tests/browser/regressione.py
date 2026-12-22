"""Prove di regressione nel browser, su un telefono simulato (393x850, touch).

Usa l'app come farebbe Dani: detta, conferma, corregge, apre le tendine, va in agenda,
manda le frasi, riapre senza internet. Ogni prova controlla un risultato preciso.

Uso:    python3 tests/browser/regressione.py
Serve:  pip install playwright  (e un Chrome/Chromium; prova prima Chrome di sistema)
Esce con codice 1 se una prova fallisce.
"""
import asyncio
import functools
import http.server
import socket
import sys
import threading
from pathlib import Path

from playwright.async_api import async_playwright

RADICE = Path(__file__).resolve().parents[2]
RISULTATI = []


def avvia_server():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        porta = s.getsockname()[1]
    class Silenzioso(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Silenzioso, directory=str(RADICE))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', porta), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{porta}/'


def verifica(nome, condizione, dettaglio=''):
    RISULTATI.append((nome, bool(condizione), dettaglio))
    print(('  ok   ' if condizione else '  NO   ') + nome + ('' if condizione else f'  → {dettaglio}'))


async def detta(pg, frase, conferma=True):
    await pg.fill('#testo', frase)
    await pg.click('#invia')
    await pg.wait_for_timeout(250)
    aperta = await pg.is_visible('#s-conferma')
    if aperta and conferma:
        await pg.click('#s-conferma')
        await pg.wait_for_timeout(150)
    await pg.evaluate("document.querySelector('#toast').hidden = true")
    return aperta


async def riga(pg, testo):
    """Tocca la riga di un contatto nella lista di oggi (apre la sua tendina se serve)."""
    btn = pg.locator(f'#lista-oggi button[data-id]:has-text("{testo}")').first
    if not await btn.is_visible():
        dettagli = pg.locator('#lista-oggi details.via', has=pg.locator(f'button[data-id]:has-text("{testo}")'))
        await dettagli.locator('summary').click()
        await pg.wait_for_timeout(150)
    await btn.click()
    await pg.wait_for_timeout(200)


async def riga_id(pg, filtro_js):
    """Tocca la riga del contatto trovato con un filtro JS (serve per i contatti segnati solo col civico,
    che in lista non hanno testo nel nome)."""
    cid = await pg.evaluate(f"window.__folletto.stato.contatti.find({filtro_js}).id")
    btn = pg.locator(f'#lista-oggi button[data-id="{cid}"]')
    if not await btn.is_visible():
        await pg.locator('#lista-oggi details.via', has=btn).locator('summary').click()
        await pg.wait_for_timeout(150)
    await btn.click()
    await pg.wait_for_timeout(200)


async def lancia_browser(p):
    try:
        return await p.chromium.launch(channel='chrome')
    except Exception:
        return await p.chromium.launch()


async def main():
    srv, url = avvia_server()
    errori = []
    async with async_playwright() as p:
        b = await lancia_browser(p)
        ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
        await ctx.add_init_script("window.__condiviso = null; navigator.share = async (d) => { window.__condiviso = d.text; };")
        # le prove non contattano mai il servizio vero: qui le notifiche risultano spente
        await ctx.route('**/js/push-config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body="export const INDIRIZZO_SERVIZIO = '';"))
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errori.append(str(e)))
        pg.on('console', lambda m: errori.append(m.text) if m.type == 'error' else None)
        await pg.goto(url)
        await pg.wait_for_selector('#testo')

        print('Giro e posizione')
        await detta(pg, 'Adesso Carpaneto via Alfieri')
        verifica('la barra mostra paese e via', 'Via Alfieri · Carpaneto' in await pg.inner_text('#pos'))

        print('Civico + cognome, salvataggio automatico')
        aperta = await detta(pg, 'Civico 3 Verdi assente')
        verifica('assente salvato senza scheda', not aperta)
        verifica('il cognome è il nome, il civico è a sinistra', 'Verdi' in await pg.inner_text('#lista-oggi'))

        print('Scheda di conferma, sovrapposizione')
        await detta(pg, 'Civico 7 Neri appuntamento domani alle 17')
        await pg.fill('#testo', 'Civico 9 Gialli appuntamento domani alle 17 e 30')
        await pg.click('#invia'); await pg.wait_for_timeout(250)
        avvisi = await pg.inner_text('#s-avvisi')
        verifica('avviso di sovrapposizione', 'Hai già Neri alle 17:00' in avvisi, avvisi)
        verifica('giorno e ora per esteso', '17:30' in await pg.inner_text('#s-quando'))
        await pg.click('#s-conferma'); await pg.wait_for_timeout(150)

        print('Giorno della settimana incoerente')
        await pg.fill('#testo', 'Civico 15 Blu appuntamento martedì 4 dicembre ore 15:30')
        await pg.click('#invia'); await pg.wait_for_timeout(250)
        avvisi = await pg.inner_text('#s-avvisi')
        verifica('avviso "martedì ma è …"', 'Hai detto martedì' in avvisi, avvisi)
        await pg.click('#s-conferma'); await pg.wait_for_timeout(150)

        print('Cognome spezzato imparato')
        await pg.fill('#testo', 'Civico 20 Con tardi appuntamento lunedì alle 10')
        await pg.click('#invia'); await pg.wait_for_timeout(250)
        await pg.fill('#s-nome', 'Contardi'); await pg.click('#s-conferma'); await pg.wait_for_timeout(150)
        await pg.fill('#testo', 'Con tardi ripassare domani alle 19')
        await pg.click('#invia'); await pg.wait_for_timeout(250)
        verifica('la seconda volta scrive Contardi', await pg.input_value('#s-nome') == 'Contardi')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(150)

        print('Condominio e numeri')
        await detta(pg, 'Adesso via Roma')
        await detta(pg, 'Civico 30 condominio 10 campanelli')
        await detta(pg, 'Rossi non interessato')
        await pg.click('#contatori'); await pg.wait_for_timeout(100)
        num = await pg.inner_text('#contatori')
        verifica('campanelli contati (6 case + 10 condominio)', num.split('\n')[0].strip() == '16', num)
        await pg.evaluate("document.querySelector('#toast').hidden = true")

        riepilogo = await pg.locator('#lista-oggi button[data-condo] .sotto').first.text_content()
        verifica('riga del condominio: 9 assenti · 1 non interessato (Dani 03/12)', riepilogo.startswith('9 assenti · 1 non interessato'), riepilogo)

        print('Riepilogo della via per esito (Dani 04/12)')
        roma = pg.locator('#lista-oggi details.via', has_text='Via Roma').first
        sotto_roma = (await roma.locator('.via-sotto').text_content()).strip()
        esiti_roma = (await roma.locator('.via-esiti').text_content()).strip()
        verifica('Via Roma: 10 citofoni (anche i campanelli del condominio senza esito) · 1 condominio', sotto_roma.endswith('10 citofoni · 1 condominio'), sotto_roma)
        verifica('Via Roma: 9 assenti · 1 non interessato, come la riga del condominio', esiti_roma == '9 assenti · 1 non interessato', esiti_roma)
        altra = pg.locator('#lista-oggi details.via').nth(1)
        esiti_altra = (await altra.locator('.via-esiti').text_content()).strip()
        verifica('via delle case singole: assenti e appuntamenti contati', esiti_altra.startswith('1 assente · ') and 'appuntament' in esiti_altra, esiti_altra)

        print('Tendine per via')
        tendine = await pg.locator('#lista-oggi details.via').count()
        verifica('una tendina per via (2)', tendine == 2, tendine)
        aperte = await pg.evaluate("[...document.querySelectorAll('#lista-oggi details.via')].map(d => d.querySelector('.via-nome').textContent.trim() + ':' + d.open)")
        verifica('la via corrente è aperta, le altre chiuse', aperte[0].startswith('Via Roma:true') and aperte[1].endswith(':false'), aperte)

        print('Colori delle righe per esito')
        colori = await pg.evaluate("""Object.fromEntries([...document.querySelectorAll('#lista-oggi li[class*="e-"]')]
            .map(li => [li.className.match(/e-(\\w+)/)[1], getComputedStyle(li).backgroundColor]))""")
        verifica('assente bianco', colori.get('assente') == 'rgb(255, 255, 255)', colori)
        verifica('ripassare azzurro chiaro', colori.get('ripassare') == 'rgb(219, 238, 252)', colori)
        verifica('non interessato grigio', colori.get('non_interessato') == 'rgb(227, 230, 229)', colori)

        print('Correggere una riga salvata da sola')
        await riga(pg, 'Verdi')
        verifica('la riga si apre al tocco', await pg.is_visible('#s-conferma'))
        await pg.click('#scheda .esiti button[data-esito=non_interessato]')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        verifica('esito cambiato in lista', 'Non interessato' in await pg.inner_text('#lista-oggi'))

        print('Condominio dettato per sbaglio (caso di Dani 27/11)')
        await pg.click('#contatori'); await pg.wait_for_timeout(100)  # chiude il dettaglio numeri
        prima = int((await pg.inner_text('#contatori')).split('\n')[0])
        await detta(pg, 'Civico 40 condominio 12 campanelli')
        dopo = int((await pg.inner_text('#contatori')).split('\n')[0])
        verifica('il condominio aggiunge 12 campanelli', dopo == prima + 12, (prima, dopo))
        riga_condo = pg.locator('#lista-oggi button[data-condo]:has-text("12 campanelli")')
        verifica('il condominio compare nella tendina', await riga_condo.count() == 1)
        await riga_condo.click(); await pg.wait_for_timeout(150)
        await pg.fill('dialog.dialog-condo input[name=campanelli]', '6')
        await pg.click('dialog.dialog-condo button[value=salva]'); await pg.wait_for_timeout(250)
        verifica('campanelli corretti a 6', int((await pg.inner_text('#contatori')).split('\n')[0]) == prima + 6)
        await pg.locator('#lista-oggi button[data-condo]:has-text("6 campanelli")').click(); await pg.wait_for_timeout(150)
        await pg.click('#c-elimina'); await pg.click('#c-elimina'); await pg.wait_for_timeout(300)
        verifica('condominio eliminato, campanelli tornano come prima', int((await pg.inner_text('#contatori')).split('\n')[0]) == prima)
        verifica('la riga del condominio sparisce', await pg.locator('#lista-oggi button[data-condo]:has-text("Civico 40"), #lista-oggi button[data-condo]:has-text("6 campanelli")').count() == 0)
        await pg.evaluate("document.querySelector('#toast').hidden = true")

        print('Condomini in ordine (richiesta di Dani 27/11)')
        await detta(pg, 'Adesso via Verdi')
        for f in ['Civico 6A condominio 3 campanelli', 'Ugolini assente', 'Dossena non interessato',
                  'Civico 6B condominio 3 campanelli', 'Tedeschi assente', 'Quaglia assente']:
            await detta(pg, f)
        ordine = await pg.evaluate("""[...[...document.querySelectorAll('#lista-oggi details.via')].find(d => d.querySelector('.via-nome').textContent.trim().startsWith('Via Verdi')).querySelectorAll('li')]
            .map(li => li.classList.contains('condominio') ? '[' + li.querySelector('.ora').textContent.trim() + ']' : li.querySelector('.nome').textContent.trim())""")
        verifica('ultimo in alto: 6B con i suoi (ultimo prima), poi 6A con i suoi', ordine == ['[6B]', 'Quaglia', 'Tedeschi', '[6A]', 'Dossena', 'Ugolini'], ordine)
        await detta(pg, 'Adesso via Gialla')
        for f in ['Civico 9 Primo assente', 'Civico 2 Secondo assente', 'Civico 5 Terzo non interessato']:
            await detta(pg, f)
        case = await pg.evaluate("""[...[...document.querySelectorAll('#lista-oggi details.via')].find(d => d.querySelector('.via-nome').textContent.trim().startsWith('Via Gialla')).querySelectorAll('li .nome')].map(n => n.textContent.trim())""")
        verifica('case singole: l\'ultimo suonato in alto, il primo in fondo', case == ['Terzo', 'Secondo', 'Primo'], case)
        await pg.click('#lista-oggi details.via:has(.via-nome:text-is("Via Verdi")) summary'); await pg.wait_for_timeout(100)
        rientro = await pg.locator('#lista-oggi details.via:has(.via-nome:text-is("Via Verdi")) li.in-condominio').count()
        verifica('i cognomi del condominio sono rientrati sotto di esso', rientro == 4, rientro)

        print('Numeri in lettere (caso di Dani 27/11)')
        prima = int((await pg.inner_text('#contatori')).split('\n')[0])
        aperta = await detta(pg, 'Civico tre condominio 12 Campanelli', conferma=False)
        verifica('"Civico tre condominio 12 Campanelli" crea il condominio, senza scheda', not aperta)
        verifica('i campanelli salgono di 12', int((await pg.inner_text('#contatori')).split('\n')[0]) == prima + 12)
        verifica('la barra mostra il condominio civico 3', 'condominio civico 3 (12 campanelli)' in await pg.inner_text('#pos'))

        print('Condominio detto senza civico (caso di Dani 27/11)')
        await detta(pg, 'Civico 7')
        prima = int((await pg.inner_text('#contatori')).split('\n')[0])
        aperta = await detta(pg, 'Condominio 10 campanelli', conferma=False)
        verifica('"Condominio 10 campanelli" dopo "Civico 7": condominio, senza scheda', not aperta)
        verifica('i campanelli salgono di 10', int((await pg.inner_text('#contatori')).split('\n')[0]) == prima + 10)
        verifica('la barra mostra il condominio civico 7', 'condominio civico 7 (10 campanelli)' in await pg.inner_text('#pos'))

        print('Agenda')
        await pg.click('#nav button[data-vista=agenda]'); await pg.wait_for_timeout(200)
        ag = await pg.inner_text('#app')
        verifica('agenda con Neri, Gialli, Contardi', all(n in ag for n in ['Neri', 'Gialli', 'Contardi']), ag[:300])

        print('Frasi da mandare a Simona')
        await pg.click('#nav button[data-vista=menu]'); await pg.wait_for_timeout(200)
        etichetta = await pg.inner_text('#m-segnala')
        verifica('contata solo Contardi: Verdi da assente a non interessato è un aggiornamento di Dani, non un errore', '(1)' in etichetta, etichetta)
        await pg.click('#m-segnala'); await pg.wait_for_timeout(300)
        testo = await pg.evaluate('window.__condiviso') or ''
        verifica('messaggio con frase originale e correzione', 'Dani: Contardi' in testo and '«' in testo, testo)
        verifica('Verdi (assente → non interessato) non è nel messaggio', 'Verdi' not in testo, testo)
        verifica('elenco svuotato dopo l\'invio', '(0)' in await pg.inner_text('#m-segnala'))
        verifica('compare il tasto per rimettere in elenco le frasi già mandate', '(1)' in await pg.inner_text('#m-rimetti'))
        await pg.click('#m-rimetti'); await pg.wait_for_timeout(300)
        verifica('le frasi già mandate tornano in elenco (caso 27/11: perse 49 frasi)', '(1)' in await pg.inner_text('#m-segnala'))
        await pg.click('#m-segnala'); await pg.wait_for_timeout(300)
        verifica('rimandate: elenco di nuovo vuoto', '(0)' in await pg.inner_text('#m-segnala'))

        print('Correggere una riga in fondo alla lista: si resta lì (caso di Dani 27/11)')
        await pg.click('#nav button[data-vista=giro]'); await pg.wait_for_timeout(150)
        await detta(pg, 'Adesso via Lunga')
        for i in range(1, 16):
            await detta(pg, f'Civico {i} Cognome{i} assente')
        await pg.evaluate("document.querySelector('#testo').blur()")
        # scorre in basso nella lista e tocca la riga che si trova in mezzo allo schermo
        await pg.evaluate('window.scrollTo(0, 1400)'); await pg.wait_for_timeout(200)
        prima_scroll = await pg.evaluate('window.scrollY')
        info = await pg.evaluate('[document.scrollingElement.scrollHeight, innerHeight]')
        # tocca (come un dito) la prima riga ben visibile a metà schermo
        punto = await pg.evaluate("""(() => { const b = [...document.querySelectorAll('#lista-oggi button[data-id]')]
            .find(b => { const r = b.getBoundingClientRect(); return r.height > 0 && r.top > 250 && r.bottom < innerHeight - 150
              && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === b; });
            const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()""")
        await pg.mouse.click(punto[0], punto[1]); await pg.wait_for_timeout(250)
        verifica('toccando la riga si apre la scheda', await pg.is_visible('#s-conferma'), (punto, info))
        await pg.click('#scheda .esiti button[data-esito=non_interessato]', timeout=3000)
        await pg.click('#s-conferma'); await pg.wait_for_timeout(300)
        dopo_scroll = await pg.evaluate('window.scrollY')
        verifica('dopo Conferma resta nello stesso punto della lista', prima_scroll > 300 and abs(dopo_scroll - prima_scroll) < 40, (prima_scroll, dopo_scroll, info))
        verifica('dopo Conferma la tastiera non si apre', await pg.evaluate("document.activeElement?.id") != 'testo')
        aperta = await detta(pg, 'Civico 16 Ultimo appuntamento domani alle 9', conferma=False)
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        verifica('dopo una dettatura invece si torna pronti a dettare', aperta and await pg.evaluate("document.activeElement?.id") == 'testo')

        print('Cognomi in più parti: niente conferma (Dani 27/11)')
        await pg.click('#nav button[data-vista=giro]'); await pg.wait_for_timeout(150)
        await detta(pg, 'Adesso via Mazzini')
        aperta = await detta(pg, 'Civico 4 Boselli terret assente', conferma=False)
        verifica('«Civico 4 Boselli terret assente» salvato senza scheda', not aperta)

        print('Aggiornare a voce: cognome + civico (Dani 27/11)')
        conta = lambda nome: pg.evaluate(f"window.__folletto.stato.contatti.filter(c => c.identificativo === '{nome}').length")
        esito = lambda nome, civ: pg.evaluate(f"window.__folletto.stato.contatti.find(c => c.identificativo === '{nome}' && c.civico === '{civ}')?.esito")
        await detta(pg, 'Civico 31 Bisotti assente')
        aperta = await detta(pg, 'Civico 31 Bisotti non interessato', conferma=False)
        verifica('assente → non interessato a voce: senza scheda', not aperta)
        verifica('nessun doppione: un solo Bisotti', await conta('Bisotti') == 1, await conta('Bisotti'))
        verifica('Bisotti ora è non interessato', await esito('Bisotti', '31') == 'non_interessato')
        aperta = await detta(pg, 'Civico 31 Bisotti appuntamento domani alle 10', conferma=False)
        verifica('appuntamento a voce: scheda di conferma come sempre', aperta)
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        verifica('ancora un solo Bisotti, ora appuntamento', await conta('Bisotti') == 1 and await esito('Bisotti', '31') == 'appuntamento')
        await pg.click('#nav button[data-vista=agenda]'); await pg.wait_for_timeout(200)
        verifica('Bisotti compare in agenda', 'Bisotti' in await pg.inner_text('#app'))
        await pg.click('#nav button[data-vista=giro]'); await pg.wait_for_timeout(150)
        await detta(pg, 'Civico 33 Bisotti assente')
        verifica('stesso cognome a un altro civico: contatto nuovo', await conta('Bisotti') == 2 and await esito('Bisotti', '31') == 'appuntamento')
        # Dani 30/11: cognome prima del civico → "civico" non entra nel cognome, il numero va nel civico
        await detta(pg, 'Fornari civico 35 assente')
        verifica('"Fornari civico 35 assente": cognome Fornari, civico 35', await conta('Fornari') == 1 and await esito('Fornari', '35') == 'assente')
        riga_f = await pg.locator('#lista-oggi button[data-id]:has-text("Fornari")').first.text_content()
        verifica('in lista: nome "Fornari", il 35 nell\'indirizzo, mai "Civico" nel nome', 'Fornari Civico' not in riga_f and ' 35' in riga_f, riga_f)
        await detta(pg, 'Civico 35 Fornari non interessato')
        verifica('ridetto nell\'altro ordine: aggiorna lo stesso Fornari', await conta('Fornari') == 1 and await esito('Fornari', '35') == 'non_interessato')
        # Dani 01/12: "Civico 3 assente" in Via Sicilia aggiornava il Civico 3 di Via Po (stesso giorno)
        await detta(pg, 'Adesso Stradella via Po')
        await detta(pg, 'Civico 3 non interessato')
        await detta(pg, 'Adesso Stradella via Sicilia')
        await detta(pg, 'Civico 3 assente')
        civ3 = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.identificativo === 'Civico 3' && c.comune === 'Stradella').map(c => c.via + ':' + c.esito).sort()")
        verifica('"Civico 3 assente" in Via Sicilia: contatto nuovo, il Civico 3 di Via Po resta non interessato',
                 civ3 == ['Via Po:non_interessato', 'Via Sicilia:assente'], civ3)
        # Dani 01/12: solo civico e cognome → assente (segno di default), senza scheda
        aperta = await detta(pg, 'Civico 14 lettieri libri', conferma=False)
        verifica('"Civico 14 lettieri libri": salvato assente senza scheda', not aperta and await esito('Lettieri Libri', '14') == 'assente')
        aperta = await detta(pg, 'Richardi asiente', conferma=False)
        verifica('"Richardi asiente": cognome Richardi, assente, senza scheda', not aperta and await conta('Richardi') == 1 and await pg.evaluate("window.__folletto.stato.contatti.find(c => c.identificativo === 'Richardi')?.esito") == 'assente')
        await detta(pg, 'Civico 14 lettieri libri appuntamento domani alle 11')
        await detta(pg, 'Civico 14 lettieri libri', conferma=False)
        verifica('ridetto solo il cognome: l\'appuntamento di Lettieri Libri resta', await conta('Lettieri Libri') == 1 and await esito('Lettieri Libri', '14') == 'appuntamento')
        aperta = await detta(pg, 'Civico 10 appuntamento lunedì da fissare chiamare Sofia scriverle', conferma=False)
        quando = await pg.inner_text('#s-quando') if aperta else ''
        verifica('"lunedì da fissare": scheda aperta, nessun lunedì inventato', aperta and 'unedì' not in quando, quando)
        await pg.click('#s-conferma'); await pg.wait_for_timeout(150)
        c10 = await pg.evaluate("window.__folletto.stato.contatti.find(c => c.identificativo === 'Civico 10' && c.via === 'Via Sicilia')")
        verifica('Civico 10: appuntamento da fissare, senza data', c10 and c10['esito'] == 'appuntamento' and c10['daFissare'] and not c10['data'], c10)
        # Dani 02/12: civico sbagliato → si corregge dalla scheda
        await detta(pg, 'Civico 21 Moretti assente')
        await riga(pg, 'Moretti')
        verifica('nella scheda c\'è il campo Civico con il civico dettato', await pg.input_value('#s-civico') == '21', await pg.input_value('#s-civico') if await pg.is_visible('#s-civico') else 'manca')
        await pg.fill('#s-civico', '23')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        mor = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.identificativo === 'Moretti').map(c => c.civico)")
        verifica('Moretti ora è al civico 23, nessun doppione', mor == ['23'], mor)
        riga_m = await pg.locator('#lista-oggi button[data-id]:has-text("Moretti")').first.text_content()
        verifica('in lista Moretti mostra il 23', '23' in riga_m and '21' not in riga_m, riga_m)
        await detta(pg, 'Civico 23 Moretti non interessato')
        verifica('ridettato col civico giusto: aggiorna lo stesso Moretti', await conta('Moretti') == 1 and await esito('Moretti', '23') == 'non_interessato')
        await detta(pg, 'Civico 25 assente')
        await riga_id(pg, "c => c.identificativo === 'Civico 25' && c.via === 'Via Sicilia'")
        await pg.fill('#s-civico', '27')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        c27 = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.via === 'Via Sicilia' && (c.civico === '25' || c.civico === '27')).map(c => c.identificativo + ':' + c.civico)")
        verifica('solo civico: "Civico 25" diventa "Civico 27"', c27 == ['Civico 27:27'], c27)
        await detta(pg, 'Civico 29 assente')
        await riga_id(pg, "c => c.identificativo === 'Civico 29' && c.via === 'Via Sicilia'")
        await pg.fill('#s-nome', 'Civico 31')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        c31 = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.via === 'Via Sicilia' && (c.civico === '29' || c.civico === '31')).map(c => c.identificativo + ':' + c.civico)")
        verifica('"Civico 31" scritto nel nome: cambia anche il civico', c31 == ['Civico 31:31'], c31)
        print('Solo civico: cognome vuoto (Dani 03/12)')
        await detta(pg, 'Civico 6 assente')
        c6 = "c => c.identificativo === 'Civico 6' && c.via === 'Via Sicilia'"
        id6 = await pg.evaluate(f"window.__folletto.stato.contatti.find({c6}).id")
        nome6 = await pg.locator(f'#lista-oggi button[data-id="{id6}"] .nome').text_content()
        sin6 = await pg.locator(f'#lista-oggi button[data-id="{id6}"] .ora').text_content()
        verifica('«Civico 6 assente»: in lista il cognome è vuoto, il 6 resta a sinistra', nome6.strip() == '' and sin6.strip() == '6', (nome6, sin6))
        await riga_id(pg, c6)
        verifica('nella scheda il campo Cognome è vuoto e il Civico è 6', await pg.input_value('#s-nome') == '' and await pg.input_value('#s-civico') == '6',
                 (await pg.input_value('#s-nome'), await pg.input_value('#s-civico')))
        await pg.click('#scheda .esiti button[data-esito=non_interessato]')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        r6 = await pg.evaluate(f"(() => {{ const c = window.__folletto.stato.contatti.find(c => c.id === '{id6}'); return [c.identificativo, c.civico, c.esito, !!c.segnalazione]; }})()")
        verifica('confermato col cognome vuoto: resta il contatto del civico 6, niente frase da mandare', r6 == ['Civico 6', '6', 'non_interessato', False], r6)
        await detta(pg, 'Civico 6 assente')
        n6 = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.civico === '6' && c.via === 'Via Sicilia').length")
        verifica('ridettato «Civico 6 assente»: aggiorna lo stesso, nessun doppione', n6 == 1, n6)
        await riga_id(pg, c6)
        await pg.fill('#s-nome', 'Ferrari')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        f6 = await pg.evaluate(f"(() => {{ const c = window.__folletto.stato.contatti.find(c => c.id === '{id6}'); return [c.identificativo, c.civico]; }})()")
        verifica('scritto un cognome nel campo vuoto: diventa Ferrari al civico 6', f6 == ['Ferrari', '6'], f6)

        print('Correzione verso un civico non imparata (Dani 04/12)')
        await detta(pg, 'Civico 87 Zanardi assente')
        await riga_id(pg, "c => c.identificativo === 'Zanardi' && c.civico === '87'")
        await pg.fill('#s-nome', 'Civico 87')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        imparate = await pg.evaluate("window.__folletto.stato.correzioni.filter(c => c.da === 'zanardi').length")
        verifica('«Zanardi» corretto in «Civico 87»: nessuna correzione ricordata', imparate == 0, imparate)
        await detta(pg, 'Civico 89 Zanardi assente')
        g89 = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.civico === '89').map(c => c.identificativo)")
        verifica('la volta dopo «Zanardi» resta Zanardi', g89 == ['Zanardi'], g89)
        segn = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.identificativo === 'Moretti' && c.segnalazione).length")
        verifica('correggere solo il civico non finisce tra le frasi da mandare', segn == 0, segn)
        await detta(pg, 'Adesso Carpaneto via Mazzini')
        # Annulla dopo un aggiornamento: si torna a com'era
        await pg.fill('#testo', 'Civico 33 Bisotti non interessato'); await pg.click('#invia'); await pg.wait_for_timeout(250)
        verifica('di nuovo in Via Mazzini: Bisotti 33 viene aggiornato, non duplicato', 'Aggiornato: Bisotti' in await pg.inner_text('#toast'), await pg.inner_text('#toast'))
        await pg.click('#toast button'); await pg.wait_for_timeout(250)
        verifica('Annulla dopo un aggiornamento: Bisotti 33 torna assente, nessuno sparisce', await esito('Bisotti', '33') == 'assente' and await conta('Bisotti') == 2)
        # due contatti uguali (stesso cognome e civico): l'app chiede quale
        await detta(pg, 'Civico 40 Gallo assente')
        await pg.evaluate("(() => { const st = window.__folletto.stato; const g = st.contatti.find(c => c.identificativo === 'Gallo'); st.contatti.push({ ...structuredClone(g), id: 'gallo-2', creato: new Date(Date.now() + 1000).toISOString() }); })()")
        await pg.fill('#testo', 'Civico 40 Gallo non interessato'); await pg.click('#invia'); await pg.wait_for_timeout(250)
        verifica('due Gallo al civico 40: l\'app chiede quale', await pg.is_visible('#scegli-contatto'))
        await pg.click('#scegli-contatto button[value="1"]'); await pg.wait_for_timeout(250)
        gallo = await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.identificativo === 'Gallo').map(c => c.id + ':' + c.esito).sort()")
        verifica('aggiornato solo quello scelto', len(gallo) == 2 and 'gallo-2:non_interessato' in gallo and sum(':assente' in g for g in gallo) == 1, gallo)
        await pg.fill('#testo', 'Civico 40 Gallo ripassare domani'); await pg.click('#invia'); await pg.wait_for_timeout(250)
        await pg.click('#scegli-contatto button[value="nuovo"]'); await pg.wait_for_timeout(250)
        if await pg.is_visible('#s-conferma'):
            await pg.click('#s-conferma'); await pg.wait_for_timeout(150)
        verifica('"È un altro": contatto nuovo', await conta('Gallo') == 3, await conta('Gallo'))
        await pg.evaluate("document.querySelector('#toast').hidden = true")

        print('Tante frasi: si mandano in più parti (caso di Dani 27/11: 79 frasi, arrivate 30)')
        await pg.evaluate("""(() => { const st = window.__folletto.stato; st.contatti.forEach((c) => {
            c.testoOriginale = (c.testoOriginale || 'frase') + ' ' + 'x'.repeat(60);
            c.letto = { identificativo: c.identificativo + ' x', esito: c.esito }; c.segnalazione = { campi: ['cognome'], inviata: false }; }); })()""")
        await pg.click('#nav button[data-vista=menu]'); await pg.wait_for_timeout(200)
        n_frasi = int((await pg.inner_text('#m-segnala')).split('(')[1].split(')')[0])
        await pg.click('#m-segnala'); await pg.wait_for_timeout(300)
        tasti = pg.locator('#m-segnala-dopo button[data-parte]')
        n_parti = await tasti.count()
        verifica(f'{n_frasi} frasi lunghe → più parti', n_frasi >= 20 and n_parti >= 2, (n_frasi, n_parti))
        lunghezze, numeri = [], []
        for k in range(n_parti):
            await tasti.nth(k).click(); await pg.wait_for_timeout(250)
            t = await pg.evaluate('window.__condiviso') or ''
            lunghezze.append(len(t))
            numeri += [int(r.split(')')[0]) for r in t.split('\n') if r[:1].isdigit() and ') «' in r]
        verifica('ogni parte sotto i 3000 caratteri', all(l <= 3000 for l in lunghezze), lunghezze)
        verifica('nessuna frase persa né doppia, numerazione continua', numeri == list(range(1, n_frasi + 1)), numeri)
        verifica('titolo con "parte 1 di N"', f'parte {n_parti} di {n_parti}' in t, t[:80])
        verifica('dopo l\'ultima parte l\'elenco è vuoto', '(0)' in await pg.inner_text('#m-segnala'))
        await pg.wait_for_timeout(1700)

        print('Giorni precedenti (Dani 28/11: rivedere gli assenti di ieri)')
        await pg.click('#nav button[data-vista=giro]'); await pg.wait_for_timeout(200)
        verifica('solo dati di oggi: nessun tasto dei giorni', (await pg.inner_text('#giorni')).strip() == '')
        await pg.evaluate("""(() => { const st = window.__folletto.stato;
            const d = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return x.toISOString().slice(0, 10); };
            const giorno = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
            const base = { comune: 'Carpaneto', via: 'Via Ieri', esito: 'assente', confermato: true, note: '', avvisi: [] };
            st.contatti.push({ ...base, id: 'ieri-1', giorno: giorno(1), creato: d(1) + 'T09:00:00.000Z', civico: '5', identificativo: 'Ieriassente', testoOriginale: 'Civico 5 Ieriassente assente' });
            st.contatti.push({ ...base, id: 'ieri-2', giorno: giorno(1), creato: d(1) + 'T09:05:00.000Z', civico: '7', identificativo: 'Ieriappunt', esito: 'non_interessato', testoOriginale: 'x' });
            st.contatti.push({ ...base, id: 'vecchio', giorno: giorno(3), creato: d(3) + 'T09:00:00.000Z', civico: '9', identificativo: 'Treggiorni', testoOriginale: 'x' });
            // Dani 04/12: appuntamento preso 3 giorni fa per ieri, poi saltato
            st.contatti.push({ ...base, id: 'saltato', giorno: giorno(3), creato: d(3) + 'T09:10:00.000Z', civico: '11', identificativo: 'Saltato', esito: 'appuntamento', data: giorno(1), ora: '17:00', testoOriginale: 'x' });
        })()""")
        await pg.click('#nav button[data-vista=agenda]'); await pg.wait_for_timeout(100)
        await pg.click('#nav button[data-vista=giro]'); await pg.wait_for_timeout(200)
        tasti = await pg.inner_text('#giorni')
        verifica('tasti Oggi, Ieri e un giorno di 3 giorni fa', tasti.startswith('Oggi') and 'Ieri' in tasti and len(await pg.locator('#giorni button').all()) == 3, tasti)
        verifica('oggi non mostra i contatti di ieri', 'Ieriassente' not in await pg.text_content('#lista-oggi'))
        await pg.click('#giorni button:has-text("Ieri")'); await pg.wait_for_timeout(200)
        lista = await pg.text_content('#lista-oggi')
        verifica('tocco su Ieri: la lista mostra i citofoni di ieri', 'Ieriassente' in lista and 'Ieriappunt' in lista and 'Treggiorni' not in lista, lista[:200])
        verifica('il titolo dice Ieri', (await pg.text_content('#titolo-lista')).startswith('Ieri'))
        sez = await pg.text_content('#app-del-giorno') if await pg.locator('#app-del-giorno').count() else ''
        verifica('Ieri: in cima l\'appuntamento fissato per ieri, preso 3 giorni fa (Dani 04/12)', '(1)' in sez and await pg.is_visible('#lista-oggi button[data-id="saltato"]'), sez)
        await pg.click('#lista-oggi button[data-id="saltato"]'); await pg.wait_for_timeout(200)
        verifica('l\'appuntamento saltato si apre e si può aggiornare', await pg.is_visible('#s-conferma'))
        await pg.click('#s-dopo') if await pg.locator('#s-dopo').count() else await pg.keyboard.press('Escape')
        await pg.wait_for_timeout(200)
        verifica('i numeri sono quelli di ieri (1 non interessato)', (await pg.inner_text('#contatori')).split('\n')[6] == '1', await pg.inner_text('#contatori'))
        await pg.click('#lista-oggi details.via:has(.via-nome:text-is("Via Ieri")) summary') if not await pg.is_visible('#lista-oggi button[data-id="ieri-1"]') else None
        await pg.click('#lista-oggi button[data-id="ieri-1"]'); await pg.wait_for_timeout(200)
        verifica('una riga di ieri si apre e si può correggere', await pg.is_visible('#s-conferma'))
        await pg.click('#scheda .esiti button[data-esito=non_interessato]'); await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        verifica('dopo la correzione si resta su ieri', (await pg.text_content('#titolo-lista')).startswith('Ieri'))
        await pg.click('#giorni button:nth-child(3)'); await pg.wait_for_timeout(200)
        verifica('tre giorni fa: Treggiorni', 'Treggiorni' in await pg.text_content('#lista-oggi'))
        verifica('tre giorni fa: nessuna sezione appuntamenti (l\'appuntamento era per ieri)', await pg.locator('#app-del-giorno').count() == 0)
        await detta(pg, 'Civico 50 Nuovodioggi assente')
        verifica('dettando si torna a oggi e il contatto è di oggi', (await pg.text_content('#titolo-lista')) == 'Oggi' and 'Nuovodioggi' in await pg.text_content('#lista-oggi'))

        print('Campanella delle notifiche')
        await pg.click('#nav button[data-vista=giro]'); await pg.wait_for_timeout(150)
        pallino = await pg.locator('#campanella .pallino').count()
        verifica('al primo avvio la campanella ha le novità', pallino == 1)
        await pg.click('#campanella'); await pg.wait_for_timeout(150)
        pannello = await pg.inner_text('#pannello-notifiche')
        verifica('il pannello mostra le novità', 'Novità della versione' in pannello, pannello[:200])
        await pg.click('#n-chiudi'); await pg.wait_for_timeout(150)
        verifica('dopo la lettura il pallino sparisce', await pg.locator('#campanella .pallino').count() == 0)
        await pg.evaluate('window.__folletto.segnalaAggiornamento()'); await pg.wait_for_timeout(200)
        verifica('nuova versione: pallino e campanella gialla', await pg.locator('#campanella.pronta .pallino').count() == 1)
        await pg.fill('#testo', 'Civico 99 Prova appuntamento')
        await pg.click('#campanella'); await pg.wait_for_timeout(150)
        await pg.click('#n-aggiorna'); await pg.wait_for_selector('#testo'); await pg.wait_for_timeout(400)
        verifica('Aggiorna conserva il testo dettato', await pg.input_value('#testo') == 'Civico 99 Prova appuntamento')
        verifica('dopo l\'aggiornamento la notifica sparisce', await pg.locator('#campanella.pronta').count() == 0)
        await pg.fill('#testo', '')

        print('Senza internet')
        await pg.wait_for_function('navigator.serviceWorker.controller !== null', timeout=10000)
        await ctx.set_offline(True)
        await pg.reload(); await pg.wait_for_selector('#testo', timeout=8000)
        # textContent: legge anche le tendine chiuse (la via aperta ora è Via Verdi)
        verifica('si riapre offline con i dati', 'Rossi' in await pg.evaluate("document.querySelector('#lista-oggi').textContent"))
        await ctx.set_offline(False)

        verifica('nessun errore JavaScript', not errori, errori)

        # Dopo il controllo "nessun errore": qui gli errori li provochiamo apposta.
        print('Avviso quando l\'app ha un problema (Simona 01/12)')
        await pg.click('#nav button[data-vista=giro]'); await pg.wait_for_timeout(150)
        await pg.evaluate("""(() => {
            window.__rotto = true;
            const orig = IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put = function (...a) {
                if (window.__rotto && this.name === 'contatti') throw new Error('prova guasto salvataggio');
                return orig.apply(this, a);
            };
        })()""")
        prima = await pg.evaluate("window.__folletto.stato.errori.length")
        await pg.fill('#testo', 'Civico 50 Ferri assente'); await pg.click('#invia'); await pg.wait_for_timeout(300)
        avviso = await pg.inner_text('#toast') if await pg.is_visible('#toast') else ''
        verifica('salvataggio rotto: compare l\'avviso rosso "Non sono riuscito a salvare"',
                 'Non sono riuscito a salvare' in avviso and await pg.locator('#toast.errore').count() == 1, avviso)
        verifica('la frase resta nel campo, non si perde', await pg.input_value('#testo') == 'Civico 50 Ferri assente')
        verifica('Ferri non risulta salvato', await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.identificativo === 'Ferri').length") == 0)
        err = await pg.evaluate("window.__folletto.stato.errori.at(-1)")
        verifica('errore annotato con frase e messaggio',
                 await pg.evaluate("window.__folletto.stato.errori.length") == prima + 1 and err['frase'] == 'Civico 50 Ferri assente' and 'prova guasto' in err['messaggio'], err)
        await pg.wait_for_timeout(4000)
        verifica('l\'avviso rosso resta finché Dani non tocca OK', await pg.is_visible('#toast.errore'))
        await pg.click('#toast button'); await pg.wait_for_timeout(150)
        verifica('toccato OK l\'avviso sparisce', not await pg.is_visible('#toast'))
        await pg.evaluate("window.__rotto = false")
        await pg.click('#invia'); await pg.wait_for_timeout(300)
        verifica('riprovando con Invia si salva, una volta sola',
                 await pg.evaluate("window.__folletto.stato.contatti.filter(c => c.identificativo === 'Ferri').length") == 1 and await pg.input_value('#testo') == '')
        verifica('dopo un salvataggio riuscito il messaggio normale non è rosso', await pg.locator('#toast.errore').count() == 0)

        print('Errore imprevisto in un altro punto dell\'app')
        await pg.evaluate("setTimeout(() => { throw new Error('prova errore imprevisto'); }, 0)"); await pg.wait_for_timeout(300)
        verifica('errore imprevisto: avviso rosso generico', 'annotato' in (await pg.inner_text('#toast')) and await pg.locator('#toast.errore').count() == 1)
        verifica('errore imprevisto annotato', 'prova errore imprevisto' in await pg.evaluate("window.__folletto.stato.errori.at(-1).messaggio"))
        await pg.click('#toast button'); await pg.wait_for_timeout(100)
        await pg.reload(); await pg.wait_for_selector('#testo'); await pg.wait_for_timeout(300)
        verifica('gli errori annotati restano dopo aver chiuso e riaperto l\'app',
                 await pg.evaluate("window.__folletto.stato.errori.filter(e => !e.inviato).length") == 2)

        print('Mandare gli errori a Simona')
        await pg.click('#nav button[data-vista=menu]'); await pg.wait_for_timeout(200)
        tasto = pg.locator('#m-errori')
        verifica('nel Menu c\'è "Errori dell\'app da mandare a Simona (2)"', await tasto.count() == 1 and '(2)' in await tasto.inner_text())
        await tasto.click(); await pg.wait_for_timeout(300)
        testo = await pg.evaluate('window.__condiviso') or ''
        verifica('il messaggio contiene la frase, l\'errore e la versione',
                 'Civico 50 Ferri assente' in testo and 'prova guasto salvataggio' in testo and 'prova errore imprevisto' in testo and 'versione' in testo, testo[:300])
        verifica('mandati: il tasto sparisce dal Menu', await pg.locator('#m-errori').count() == 0)

        print('Controllo aggiornamenti senza rete (segnalazione di Dani 10/12)')
        # sul giro il telefono perde la rete: il controllo della nuova versione fallisce.
        # Non è un guasto dell'app: niente avviso rosso, niente errore da mandare a Simona.
        await ctx.add_init_script("""
          if (window.ServiceWorkerRegistration) ServiceWorkerRegistration.prototype.update = function () {
            return Promise.reject(new TypeError("Failed to update a ServiceWorker: An unknown error occurred when fetching the script."));
          };""")
        prima = await pg.evaluate("window.__folletto.stato.errori.length")
        await pg.reload(); await pg.wait_for_selector('#testo'); await pg.wait_for_timeout(800)
        await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_timeout(300)
        verifica('senza rete: il controllo aggiornamenti fallito non viene annotato come errore',
                 await pg.evaluate("window.__folletto.stato.errori.length") == prima)
        verifica('senza rete: nessun avviso rosso', await pg.locator('#toast.errore').count() == 0)

        print('Avviso sopra la tastiera (segnalazione di Dani 12/12)')
        # nel browser di prova la tastiera non c'è: si simula riducendo la parte visibile dello schermo
        ctx2 = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
        await ctx2.add_init_script("""(() => {
          const vv = new EventTarget(); let kb = 0;
          Object.defineProperties(vv, {
            height: { get: () => window.innerHeight - kb }, width: { get: () => window.innerWidth },
            offsetTop: { value: 0 }, offsetLeft: { value: 0 }, pageTop: { value: 0 }, pageLeft: { value: 0 }, scale: { value: 1 } });
          Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
          window.__tastiera = (px) => { kb = px; vv.dispatchEvent(new Event('resize')); };
        })();""")
        pg2 = await ctx2.new_page()
        pg2.on('pageerror', lambda e: errori.append(str(e)))
        await pg2.goto(url); await pg2.wait_for_selector('#testo')
        await detta(pg2, 'Adesso Stradella via Sicilia')
        await pg2.fill('#testo', 'Civico 3 assente'); await pg2.click('#invia'); await pg2.wait_for_timeout(250)
        senza = await pg2.evaluate("document.querySelector('#toast').style.bottom")
        verifica('senza tastiera l\'avviso resta al solito posto, sopra i tasti in basso', senza == '', senza)
        await pg2.evaluate("document.querySelector('#toast').hidden = true")
        await pg2.evaluate('window.__tastiera(400)'); await pg2.wait_for_timeout(100)
        await pg2.fill('#testo', 'Civico 3 non interessato'); await pg2.click('#invia'); await pg2.wait_for_timeout(250)
        box = await pg2.locator('#toast').bounding_box()
        testo_t = await pg2.inner_text('#toast') if await pg2.is_visible('#toast') else ''
        verifica('con la tastiera aperta "Aggiornato" si vede sopra la tastiera', 'Aggiornato' in testo_t and box and box['y'] + box['height'] <= 850 - 400, f'{testo_t} {box}')
        await pg2.wait_for_timeout(5000)
        await pg2.evaluate('window.__tastiera(0)'); await pg2.wait_for_timeout(100)
        box = await pg2.locator('#toast').bounding_box()
        verifica('chiusa la tastiera l\'avviso torna in basso', box and box['y'] + box['height'] > 850 - 400, box)
        await pg2.wait_for_timeout(4000)
        verifica('chiusa la tastiera Annulla c\'è ancora (9 secondi dopo la dettatura)', await pg2.is_visible('#toast button'))
        await pg2.click('#toast button'); await pg2.wait_for_timeout(250)
        esito = await pg2.evaluate("window.__folletto.stato.contatti.find((c) => c.identificativo === 'Civico 3').esito")
        verifica('Annulla dopo la tastiera chiusa: Civico 3 torna assente', esito == 'assente', esito)
        await ctx2.close()

        await prove_filtri(b, url, errori)
        await prove_esito(b, url, errori)
        await prove_calendario(b, url, errori)
        await prove_notifiche(b, url, pg, errori)
        await prove_backup(b, url, errori)
        await prove_esito_subito(b, url, errori)
        await prove_civico_condominio(b, url, errori)
        await prove_tema(b, url, errori)
        await b.close()
    srv.shutdown()

    falliti = [r for r in RISULTATI if not r[1]]
    print(f'\n{len(RISULTATI) - len(falliti)}/{len(RISULTATI)} prove superate')
    sys.exit(1 if falliti else 0)


async def prove_filtri(b, url, errori):
    print('Filtri per tipo sopra la lista (richiesta di Dani 04/12, v1.11.0)')
    ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
    await ctx.route('**/js/push-config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body="export const INDIRIZZO_SERVIZIO = '';"))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errori.append(str(e)))
    await pg.goto(url); await pg.wait_for_selector('#testo')
    for frase in ['Adesso Stradella via Po', 'Civico 1 Rossi assente', 'Civico 2 Bianchi non interessato',
                  'Civico 3 Verdi appuntamento domani alle 15', 'Adesso Stradella via Roma', 'Civico 5 Neri assente',
                  'Civico 6 Gialli ripassare domani alle 18']:
        await detta(pg, frase)

    async def visibili():
        return await pg.evaluate("""[...document.querySelectorAll('#lista-oggi button[data-id] .nome')]
          .filter((n) => n.offsetParent !== null).map((n) => n.textContent.trim())""")

    testi = await pg.evaluate("[...document.querySelectorAll('#filtri button')].map((b) => b.textContent.trim())")
    verifica('filtri con i numeri del giorno: Tutti 5 · Assenti 2 · Non int. 1 · Appuntam. 1 · Ripassi 1',
             testi == ['Tutti 5', 'Assenti 2', 'Non int. 1', 'Appuntam. 1', 'Ripassi 1'], testi)
    fuori = await pg.evaluate("""[...document.querySelectorAll('#filtri button')].filter((b) => {
      const r = b.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth; }).length""")
    verifica('i 5 tasti dei filtri stanno tutti sullo schermo, senza scorrere di lato (guanti)', fuori == 0, fuori)
    await pg.click('#filtri button[data-filtro="appuntamento"]'); await pg.wait_for_timeout(150)
    verifica('"Appuntamenti": solo Verdi', await visibili() == ['Verdi'], await visibili())
    titolo = await pg.text_content('#titolo-lista')
    verifica('il titolo dice "solo appuntamenti"', 'solo appuntamenti' in titolo, titolo)
    verifica('"Appuntamenti": la via senza appuntamenti sparisce', await pg.locator('#lista-oggi details.via').count() == 1)
    await pg.click('#filtri button[data-filtro="tutti"]')
    await pg.click('#filtri button[data-filtro="assente"]'); await pg.wait_for_timeout(150)
    verifica('"Assenti": Rossi e Neri, anche se la via Po era chiusa', sorted(await visibili()) == ['Neri', 'Rossi'], await visibili())
    await pg.click('#filtri button[data-filtro="assente"]'); await pg.wait_for_timeout(150)
    verifica('toccare di nuovo "Assenti" torna a Tutti', await pg.evaluate("document.querySelector('#filtri button.scelto').dataset.filtro") == 'tutti')
    await pg.click('#filtri button[data-filtro="ripassare"]'); await pg.wait_for_timeout(150)
    await detta(pg, 'Civico 7 Viola assente')
    verifica('dettando si torna a Tutti e la riga nuova si vede', 'Viola' in await visibili()
             and await pg.evaluate("document.querySelector('#filtri button.scelto').dataset.filtro") == 'tutti', await visibili())
    await detta(pg, 'Civico 30 condominio 4 campanelli')
    await detta(pg, 'Russo non interessato')
    await pg.click('#filtri button[data-filtro="assente"]'); await pg.wait_for_timeout(150)
    verifica('"Assenti": compare il condominio con i campanelli senza esito', await pg.locator('#lista-oggi button[data-condo]').count() == 1)
    verifica('"Assenti": nel condominio non compare Russo (non interessato)', 'Russo' not in await visibili(), await visibili())
    await pg.click('#filtri button[data-filtro="tutti"]')
    await pg.click('#filtri button[data-filtro="non_interessato"]'); await pg.wait_for_timeout(150)
    verifica('"Non interessati": Bianchi e Russo', sorted(await visibili()) == ['Bianchi', 'Russo'], await visibili())

    print('Filtri insieme e posizione nella lista col filtro acceso (Dani 22/12, v1.17.0)')
    await pg.click('#filtri button[data-filtro="tutti"]')
    await pg.click('#filtri button[data-filtro="assente"]')
    await pg.click('#filtri button[data-filtro="ripassare"]'); await pg.wait_for_timeout(150)
    verifica('Assenti + Ripassi insieme: Rossi, Neri, Viola e Gialli', sorted(await visibili()) == ['Gialli', 'Neri', 'Rossi', 'Viola'], await visibili())
    titolo = await pg.text_content('#titolo-lista')
    verifica('il titolo dice "solo assenti + ripassi"', 'solo assenti + ripassi' in titolo, titolo)
    accesi = "[...document.querySelectorAll('#filtri button.scelto')].map((b) => b.dataset.filtro)"
    verifica('i due tasti restano accesi', await pg.evaluate(accesi) == ['assente', 'ripassare'], await pg.evaluate(accesi))
    await detta(pg, 'Civico 5 Neri non interessato')
    verifica('aggiornando a voce un contatto di oggi i filtri restano accesi', await pg.evaluate(accesi) == ['assente', 'ripassare'], await pg.evaluate(accesi))
    verifica('Neri, ora non interessato, esce dalla lista filtrata', sorted(await visibili()) == ['Gialli', 'Rossi', 'Viola'], await visibili())

    await pg.click('#filtri button[data-filtro="tutti"]')
    for via in ('Lunga', 'Corta'):
        await detta(pg, f'Adesso Stradella via {via}')
        for i in range(1, 15):
            await detta(pg, f'Civico {i} {via}{chr(64 + i)}sta assente')
    await pg.click('#filtri button[data-filtro="assente"]'); await pg.wait_for_timeout(150)
    # chiude la prima via (già fatta) e corregge un civico nella seconda
    await pg.locator('#lista-oggi details.via > summary').first.click(); await pg.wait_for_timeout(150)
    r = pg.locator('#lista-oggi details.via').nth(1).locator('button[data-id]').nth(7)
    await pg.evaluate("(el) => el.scrollIntoView({ block: 'center' })", await r.element_handle()); await pg.wait_for_timeout(150)
    cid = await r.get_attribute('data-id')
    async def alto():
        return await pg.evaluate("(id) => document.querySelector(`#lista-oggi button[data-id=\"${id}\"]`)?.getBoundingClientRect().top", cid)
    prima = await alto()
    await r.click(); await pg.fill('#s-civico', '99'); await pg.click('#s-conferma'); await pg.wait_for_timeout(300)
    dopo = await alto()
    verifica('col filtro: corretto il civico, la riga resta nello stesso punto dello schermo', dopo is not None and abs(dopo - prima) < 5, (prima, dopo))
    verifica('col filtro: la via chiusa da Dani resta chiusa', await pg.evaluate("document.querySelector('#lista-oggi details.via').open") is False)
    scroll = await pg.evaluate('scrollY')
    await pg.click(f'#lista-oggi button[data-id="{cid}"]'); await pg.click('#scheda .esiti button[data-esito=non_interessato]')
    await pg.click('#s-conferma'); await pg.wait_for_timeout(300)
    verifica('col filtro: cambiato l\'esito la riga esce, ma la lista non si sposta', await alto() is None and abs(await pg.evaluate('scrollY') - scroll) < 5, (scroll, await pg.evaluate('scrollY')))
    await pg.click('#filtri button[data-filtro="ripassare"]'); await pg.wait_for_timeout(150)
    verifica('cambiando filtro le vie si riaprono tutte', await pg.locator('#lista-oggi details.via:not([open])').count() == 0)
    await ctx.close()


async def prove_esito(b, url, errori):
    print("Step 2: com'è andata (v1.12.0)")
    ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
    await ctx.route('**/js/push-config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body="export const INDIRIZZO_SERVIZIO = '';"))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errori.append(str(e)))
    await pg.goto(url); await pg.wait_for_selector('#testo')
    ieri = await pg.evaluate("(() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10).replace(/T.*/, ''); })()")
    ieri = await pg.evaluate("(() => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()")
    await detta(pg, 'Adesso Stradella via Po')
    for frase, nome in [('Civico 9 Rossi appuntamento domani alle 10', 'Rossi'), ('Civico 11 Bianchi appuntamento domani alle 11', 'Bianchi'),
                        ('Civico 13 Verdi appuntamento domani alle 12', 'Verdi')]:
        await detta(pg, frase)
        await riga(pg, nome)
        await pg.fill('#s-data', ieri); await pg.dispatch_event('#s-data', 'change')
        await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
        await pg.evaluate("document.querySelector('#toast').hidden = true")
    await detta(pg, 'Civico 15 Neri appuntamento domani alle 18')
    t = await pg.inner_text('#da-aggiornare')
    verifica('Giro: striscia "3 appuntamenti da aggiornare" (quello di domani no)', '3 appuntamenti da aggiornare' in t, t)
    verifica('la striscia non apre nessuna finestra da sola', await pg.is_hidden('#scheda'))

    await pg.click('#nav button[data-vista="agenda"]'); await pg.wait_for_timeout(200)
    titolo = await pg.text_content('#titolo-da-aggiornare') if await pg.locator('#titolo-da-aggiornare').count() else ''
    verifica('Agenda: in cima "Da aggiornare (3)"', titolo == 'Da aggiornare (3)', titolo)
    await pg.click('button[data-aggiorna]:has-text("Rossi")'); await pg.wait_for_timeout(200)
    verifica('tocco → scheda "Com\'è andata con Rossi?"', "Com'è andata con Rossi?" in await pg.text_content('#scheda'))
    verifica('Salva disattivato finché non c\'è un esito', await pg.is_disabled('#e-salva'))
    await pg.fill('#e-testo', 'non era il momento, richiamare tra 3 mesi, ci vuole pensare col marito')
    await pg.dispatch_event('#e-testo', 'input'); await pg.wait_for_timeout(150)
    scelto = await pg.evaluate("document.querySelector('#scheda .esiti-app button.scelto')?.dataset.risultato")
    verifica('dettato "non era il momento…" → tasto "Non era il momento" scelto da solo', scelto == 'non_momento', scelto)
    atteso = await pg.evaluate("""(() => { const a = new Date(); const d = new Date(a.getFullYear(), a.getMonth() + 3, 1);
      d.setDate(Math.min(a.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()""")
    verifica('"tra 3 mesi" → giorno del richiamo tra 3 mesi', await pg.input_value('#e-richiamo') == atteso, await pg.input_value('#e-richiamo'))
    await pg.click('#e-salva'); await pg.wait_for_timeout(250)
    toast = await pg.inner_text('#toast')
    verifica('salvato con Annulla: "Rossi — non era il momento, richiamare …"', 'Rossi' in toast and 'non era il momento' in toast and 'Annulla' in toast, toast)
    verifica('Rossi non è più in "Da aggiornare (2)"', await pg.text_content('#titolo-da-aggiornare') == 'Da aggiornare (2)')
    agenda = await pg.inner_text('#app')
    verifica('Agenda: il richiamo di Rossi c\'è, con il motivo', 'Richiamare' in agenda and 'ci vuole pensare col marito' in agenda)
    await pg.click('#toast button'); await pg.wait_for_timeout(250)
    verifica('Annulla → Rossi torna in "Da aggiornare (3)"', await pg.text_content('#titolo-da-aggiornare') == 'Da aggiornare (3)')

    # tasto grande, senza dettare (guanti)
    await pg.click('button[data-aggiorna]:has-text("Bianchi")'); await pg.wait_for_timeout(200)
    await pg.click('#scheda .esiti-app button[data-risultato="venduto"]'); await pg.click('#e-salva'); await pg.wait_for_timeout(250)
    await pg.evaluate("document.querySelector('#toast').hidden = true")
    await pg.click('#nav button[data-vista="giro"]'); await pg.wait_for_timeout(200)
    await pg.click('#filtri button[data-filtro="appuntamento"]'); await pg.wait_for_timeout(150)
    righe = await pg.inner_text('#lista-oggi')
    verifica('lista del giro: sotto Bianchi c\'è "Venduto"', 'Venduto' in righe, righe)
    verifica('dopo Bianchi la striscia dice "2 appuntamenti da aggiornare"', '2 appuntamenti da aggiornare' in await pg.inner_text('#da-aggiornare'))

    # 1.12.1: prima il tasto, poi i dettagli. Dettare dopo il tasto non cambia l'esito (Simona 21/12)
    await pg.click('#nav button[data-vista="agenda"]'); await pg.wait_for_timeout(200)
    await pg.click('button[data-aggiorna]:has-text("Rossi")'); await pg.wait_for_timeout(200)
    ordine = await pg.evaluate("(() => { const b = document.querySelector('#scheda .esiti-app'); const t = document.querySelector('#e-testo'); return !!(b.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); })()")
    verifica('scheda: prima i tasti, sotto il campo dei dettagli', ordine)
    verifica('c\'è il tasto grande "Altro"', await pg.locator('#scheda .esiti-app button[data-risultato="altro"]').count() == 1)
    await pg.click('#scheda .esiti-app button[data-risultato="venduto"]')
    await pg.fill('#e-testo', 'non interessata al lavapavimenti, solo il Folletto'); await pg.wait_for_timeout(150)
    scelto = await pg.evaluate("document.querySelector('#scheda .esiti-app button.scelto')?.dataset.risultato")
    verifica('tocca "Venduto" e poi detta "non interessata al lavapavimenti" → resta Venduto', scelto == 'venduto', scelto)
    await pg.click('#e-salva'); await pg.wait_for_timeout(250)
    await pg.evaluate("document.querySelector('#toast').hidden = true")
    await pg.click('#nav button[data-vista="giro"]'); await pg.wait_for_timeout(200)
    await pg.click('#filtri button[data-filtro="appuntamento"]'); await pg.wait_for_timeout(150)
    righe = await pg.inner_text('#lista-oggi')
    verifica('nella lista, sotto Rossi: "Venduto · non interessata al lavapavimenti…"', 'non interessata al lavapavimenti' in righe, righe)
    await pg.click('#lista-oggi button[data-id]:has-text("Rossi")'); await pg.wait_for_timeout(200)
    verifica('e anche nella scheda del cliente', 'non interessata al lavapavimenti' in await pg.text_content('#scheda'))
    await pg.click('#s-dopo'); await pg.wait_for_timeout(200)

    # Dani 22/12: "quando richiamare" anche per Altro e Dimostrativo/offerta (non automatico: lo sceglie lui)
    await pg.click('#nav button[data-vista="agenda"]'); await pg.wait_for_timeout(200)
    await pg.click('button[data-aggiorna]:has-text("Verdi")'); await pg.wait_for_timeout(200)
    await pg.click('#scheda .esiti-app button[data-risultato="altro"]'); await pg.wait_for_timeout(100)
    verifica('"Altro": compare "Quando richiamare", con "Nessun richiamo" già scelto', await pg.locator('#e-mesi button.scelto:has-text("Nessun richiamo")').count() == 1)
    await pg.fill('#e-testo', 'prezzo troppo alto per adesso, richiamare tra 2 mesi'); await pg.wait_for_timeout(150)
    atteso2 = await pg.evaluate("""(() => { const a = new Date(); const d = new Date(a.getFullYear(), a.getMonth() + 2, 1);
      d.setDate(Math.min(a.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()""")
    verifica('"Altro" + "richiamare tra 2 mesi" → giorno del richiamo tra 2 mesi, tasto Altro resta', await pg.input_value('#e-richiamo') == atteso2
             and await pg.evaluate("document.querySelector('#scheda .esiti-app button.scelto')?.dataset.risultato") == 'altro', await pg.input_value('#e-richiamo'))
    await pg.click('#scheda .esiti-app button[data-risultato="dimostrativo"]'); await pg.wait_for_timeout(100)
    await pg.click('#e-mesi button[data-mesi="0"]'); await pg.wait_for_timeout(100)
    verifica('"Nessun richiamo" toglie la data', await pg.input_value('#e-richiamo') == '')
    await pg.click('#e-mesi button[data-mesi="3"]'); await pg.wait_for_timeout(100)
    await pg.click('#e-salva'); await pg.wait_for_timeout(250)
    toast = await pg.inner_text('#toast')
    verifica('Dimostrativo/offerta + "Tra 3 mesi" → salvato con il richiamo', 'Verdi' in toast and 'richiamare' in toast, toast)
    await pg.evaluate("document.querySelector('#toast').hidden = true")
    rv = await pg.evaluate("window.__folletto.stato.contatti.find((c) => c.identificativo === 'Verdi').richiamo")
    verifica('il richiamo di Verdi è nei dati (Agenda e notifica delle 9)', rv and rv.get('dopoDimostrazione') is True, rv)
    await pg.evaluate("""(() => { const c = window.__folletto.stato.contatti.find((x) => x.identificativo === 'Verdi'); delete c.esitoApp; c.richiamo = null; })()""")
    await pg.click('#nav button[data-vista="giro"]'); await pg.wait_for_timeout(150)

    # dalla notifica: l'app si apre direttamente sulla scheda dell'esito (indirizzo ?esito=<id>)
    id_verdi = await pg.evaluate("window.__folletto.stato.contatti.find((c) => c.identificativo === 'Verdi').id")
    await pg.goto(url + '?esito=' + id_verdi); await pg.wait_for_selector('#testo')
    await pg.wait_for_timeout(300)
    verifica('tocco sulla notifica → scheda "Com\'è andata con Verdi?" già aperta', "Com'è andata con Verdi?" in await pg.text_content('#scheda'))
    verifica('l\'indirizzo torna pulito (ricaricando non si riapre)', '?esito' not in pg.url, pg.url)
    await pg.fill('#e-testo', 'spostato a giovedì alle 18'); await pg.wait_for_timeout(250)  # la scheda dell'esito si chiude subito
    verifica('"spostato…" → si apre la scheda per cambiare giorno e ora', await pg.is_visible('#s-data') and await pg.is_visible('#s-conferma'))
    await ctx.close()


async def prove_calendario(b, url, errori):
    print('Calendario in Agenda (v1.13.0)')
    ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
    await ctx.route('**/js/push-config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body="export const INDIRIZZO_SERVIZIO = '';"))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errori.append(str(e)))
    await pg.goto(url); await pg.wait_for_selector('#testo')
    g = await pg.evaluate("""(() => { const f = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const o = new Date(); const ieri = new Date(o); ieri.setDate(o.getDate() - 1); const vecchio = new Date(o); vecchio.setDate(o.getDate() - 20);
      const dom = new Date(o); dom.setDate(o.getDate() + 1);
      return { oggi: f(o), ieri: f(ieri), vecchio: f(vecchio), domani: f(dom), mese: f(o).slice(0, 7), meseVecchio: f(vecchio).slice(0, 7) }; })()""")
    await detta(pg, 'Adesso Stradella via Po')
    await detta(pg, 'Civico 9 Rossi appuntamento domani alle 10')
    await detta(pg, 'Civico 11 Bianchi assente')
    # un appuntamento di 20 giorni fa, già venduto (oltre gli ultimi 7 giorni lavorati)
    await pg.evaluate("""(g) => { const S = window.__folletto.stato;
      S.contatti.push({ id: 'vecchio1', esito: 'appuntamento', data: g.vecchio, ora: '15:00', confermato: true, identificativo: 'Galli',
        via: 'Via Roma', comune: 'Stradella', civico: '4', creato: new Date().toISOString(), giorno: g.vecchio,
        esitoApp: { risultato: 'venduto', motivo: '48 rate da 55' } });
      // 8 giorni di lavoro in mezzo: così quel giorno è più vecchio degli ultimi 7 lavorati (i tasti dei giorni non lo mostrano)
      for (let i = 2; i <= 9; i++) { const d = new Date(); d.setDate(d.getDate() - i);
        const gg = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        S.contatti.push({ id: 'lav' + i, esito: 'assente', confermato: true, identificativo: 'L' + i, creato: new Date().toISOString(), giorno: gg }); } }""", g)
    await pg.click('#nav button[data-vista="giro"]'); await pg.wait_for_timeout(150)
    verifica('premessa: il giorno di 20 giorni fa non è tra i tasti dei giorni', await pg.locator(f'#giorni button[data-giorno="{g["vecchio"]}"]').count() == 0)
    await pg.click('#nav button[data-vista="agenda"]'); await pg.wait_for_timeout(200)
    verifica('Agenda: c\'è il calendario del mese', await pg.locator('#calendario').count() == 1)
    verifica('oggi è evidenziato e scelto', await pg.locator(f'button[data-cal-giorno="{g["oggi"]}"].oggi.scelto').count() == 1)
    # Simona 21/12: oggi è già sotto il calendario, "Prossimi giorni" parte da domani
    await pg.evaluate("""(g) => { window.__folletto.stato.contatti.push({ id: 'oggi1', esito: 'appuntamento', data: g.oggi, ora: '23:59', confermato: true,
      identificativo: 'Morandi', via: 'Via Po', comune: 'Stradella', civico: '1', creato: new Date().toISOString(), giorno: g.oggi }); }""", g)
    await pg.click('#nav button[data-vista="giro"]'); await pg.click('#nav button[data-vista="agenda"]'); await pg.wait_for_timeout(150)
    dopo = await pg.evaluate("""(() => { const h = [...document.querySelectorAll('#app h2')].find((x) => x.textContent.trim().toLowerCase() === 'prossimi giorni');
      let t = ''; for (let n = h?.nextElementSibling; n && n.tagName !== 'H2'; n = n.nextElementSibling) t += n.textContent; return t; })()""")
    verifica('"Prossimi giorni" non ripete oggi (Morandi è solo sotto il calendario)', 'Morandi' not in dopo and 'Morandi' in await pg.inner_text('#app'), dopo[:200])
    if g['domani'][:7] == g['mese']:
        await pg.click(f'button[data-cal-giorno="{g["domani"]}"]'); await pg.wait_for_timeout(150)
        dopo = await pg.evaluate("""(() => { const h = [...document.querySelectorAll('#app h2')].find((x) => x.textContent.trim().toLowerCase() === 'prossimi giorni');
          let t = ''; for (let n = h?.nextElementSibling; n && n.tagName !== 'H2'; n = n.nextElementSibling) t += n.textContent; return t; })()""")
        verifica('scelto domani: Rossi sotto il calendario, non ripetuto in "Prossimi giorni"', 'Rossi' not in dopo and 'Nessun altro appuntamento' in dopo, dopo[:200])
        await pg.click(f'button[data-cal-giorno="{g["oggi"]}"]'); await pg.wait_for_timeout(150)
    if g['domani'][:7] == g['mese']:
        verifica('domani: segno di 1 appuntamento', await pg.inner_text(f'button[data-cal-giorno="{g["domani"]}"] .segni') == '1')
        await pg.click(f'button[data-cal-giorno="{g["domani"]}"]'); await pg.wait_for_timeout(150)
        verifica('tocco su domani → sotto c\'è Rossi', 'Rossi' in await pg.inner_text('#app'))
    # indietro fino al mese dell'appuntamento vecchio
    if g['meseVecchio'] != g['mese']:
        await pg.click('button[data-cal-mese="-1"]'); await pg.wait_for_timeout(150)
    verifica('il giorno di 20 giorni fa ha il segno € venduto', await pg.locator(f'button[data-cal-giorno="{g["vecchio"]}"] .s-ven').count() == 1)
    await pg.click(f'button[data-cal-giorno="{g["vecchio"]}"]'); await pg.wait_for_timeout(150)
    testo = await pg.inner_text('#app')
    verifica('tocco → "Galli · Venduto · 48 rate da 55" anche dopo 20 giorni', 'Galli' in testo and 'Venduto · 48 rate da 55' in testo, testo[-400:])
    verifica('e il tasto per vedere i citofoni di quel giorno', await pg.locator(f'button[data-cal-citofoni="{g["vecchio"]}"]').count() == 1)
    await pg.click(f'button[data-cal-citofoni="{g["vecchio"]}"]'); await pg.wait_for_timeout(250)
    titolo = await pg.text_content('#titolo-lista')
    verifica('→ il Giro di quel giorno, anche se più vecchio degli ultimi 7 lavorati', 'Galli' in await pg.inner_text('#lista-oggi') and titolo != 'Oggi', titolo)
    # avanti di 6 mesi: il richiamo di "non era il momento" si vede
    await pg.click('#nav button[data-vista="agenda"]'); await pg.wait_for_timeout(150)
    rich = await pg.evaluate("""(() => { const a = new Date(); const d = new Date(a.getFullYear(), a.getMonth() + 6, 1);
      d.setDate(Math.min(a.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()""")
    await pg.evaluate("""(r) => { const c = window.__folletto.stato.contatti.find((x) => x.identificativo === 'Rossi');
      c.esitoApp = { risultato: 'non_momento', motivo: 'ci vuole pensare col marito' }; c.richiamo = { data: r, dopoDimostrazione: true }; }""", rich)
    await pg.click('#nav button[data-vista="giro"]'); await pg.click('#nav button[data-vista="agenda"]'); await pg.wait_for_timeout(150)
    mese_ora = await pg.text_content('#cal-mese')
    for _ in range(6):
        await pg.click('button[data-cal-mese="1"]'); await pg.wait_for_timeout(80)
    verifica('6 mesi avanti: il mese cambia', await pg.text_content('#cal-mese') != mese_ora)
    verifica('6 mesi avanti: il richiamo di Rossi ha il ☎', await pg.locator(f'button[data-cal-giorno="{rich}"] .s-ric').count() == 1)
    await pg.click(f'button[data-cal-giorno="{rich}"]'); await pg.wait_for_timeout(150)
    verifica('tocco → "Richiamare · Rossi · ci vuole pensare col marito"', 'ci vuole pensare col marito' in await pg.inner_text('#app'))
    fuori = await pg.evaluate("""[...document.querySelectorAll('.cal-griglia button')].filter((b) => {
      const r = b.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth || r.height < 48; }).length""")
    verifica('le caselle stanno nello schermo e sono alte almeno 48 px (guanti)', fuori == 0, fuori)
    await ctx.close()


SERVIZIO_FINTO = 'https://notifiche.prova.invalid'

# Telefono finto per le notifiche: il servizio push di Google non c'è nel browser di prova,
# quindi l'iscrizione viene simulata (solo nella pagina; il service worker resta quello vero).
FINTO_PUSH = """(() => {
  const ab = { endpoint: 'https://fcm.googleapis.com/fcm/send/finto',
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BPfinto', auth: 'authfinto' } }; } };
  if (window.PushManager) {
    PushManager.prototype.subscribe = async function () { localStorage.setItem('__iscritto', '1'); return ab; };
    PushManager.prototype.getSubscription = async function () { return localStorage.getItem('__iscritto') ? ab : null; };
  }
})();"""


# scritte visibili con contrasto sotto 4,5 (soglia di leggibilità WCAG AA) rispetto al fondo che hanno davvero dietro
CONTRASTO = """() => {
  const num = (c) => (c.match(/[\\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const fondo = (e) => { for (; e; e = e.parentElement) { const c = num(getComputedStyle(e).backgroundColor); if (c.length === 3 || c[3] > 0) return c; } return [255, 255, 255]; };
  const male = [];
  const radice = document.querySelector('dialog[open]') || [...document.querySelectorAll('#scheda, #pannello-notifiche')].find((e) => !e.hidden) || document.body;
  for (const e of radice.querySelectorAll('*')) {
    const scritto = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || (['INPUT', 'TEXTAREA'].includes(e.tagName) && e.value);
    if (!scritto || !e.checkVisibility() || e.closest('[hidden]') || e.disabled) continue;
    const a = lum(num(getComputedStyle(e).color)), b = lum(fondo(e));
    const k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (k < 4.5) male.push(`${e.className || e.id || e.tagName} «${(e.textContent || e.value).trim().slice(0, 25)}» ${k.toFixed(1)}`);
  }
  return [...new Set(male)];
}"""


async def riempi_tema(pg):
    """Una giornata con tutti i tipi di riga, per guardare i colori."""
    for f in ['Adesso Codogno via Roma', 'Civico 2 Verdi assente', 'Civico 4 Neri non interessato', 'Civico 6 Rossi appuntamento domani alle 17',
              'Civico 8 Gialli ripassare domani alle 18', 'Civico 10 condominio 6 campanelli', 'Lettieri assente', 'Moretti non interessato']:
        await detta(pg, f)


async def prove_tema(b, url, errori, cartella=None):
    print('Tema chiaro / scuro (v1.15.0)')
    ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT', color_scheme='light')
    await ctx.route('**/js/push-config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body="export const INDIRIZZO_SERVIZIO = 'https://servizio.prova.invalid';"))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errori.append(str(e)))
    await pg.goto(url); await pg.wait_for_selector('#testo')
    tema = lambda: pg.evaluate('document.documentElement.dataset.tema')
    verifica('appena installata segue il telefono: chiaro', await tema() == 'chiaro')
    await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(200)
    verifica('il telefono passa allo scuro → anche l\'app, da sola', await tema() == 'scuro')
    await riempi_tema(pg)

    async def foto(nome):
        if cartella:
            await pg.screenshot(path=f'{cartella}/{nome}.png')

    async def leggibile(dove):
        male = await pg.evaluate(CONTRASTO)
        verifica(f'scuro, {dove}: tutte le scritte si leggono (contrasto almeno 4,5)', not male, male)

    colori = await pg.evaluate("""['e-assente', 'e-ripassare', 'e-non_interessato', 'e-appuntamento', 'condominio'].map((c) => getComputedStyle(document.querySelector('#lista-oggi li.' + c)).backgroundColor)""")
    verifica('scuro: i 5 tipi di riga hanno colori tutti diversi', len(set(colori)) == 5, colori)
    await leggibile('Giro'); await foto('scuro-giro')
    await pg.locator('#lista-oggi details.via').first.scroll_into_view_if_needed(); await foto('scuro-lista')
    await riga(pg, 'Rossi'); await leggibile('scheda del contatto'); await foto('scuro-scheda')
    await pg.click('#s-conferma'); await pg.wait_for_timeout(200)
    await pg.evaluate("document.querySelector('#toast').hidden = true")
    await pg.evaluate("window.__folletto.apriEsitoDaId(window.__folletto.stato.contatti.find((c) => c.identificativo === 'Rossi').id)"); await pg.wait_for_timeout(200)
    await leggibile('"Com\'è andata?"')
    await pg.reload(); await pg.wait_for_selector('#testo')
    await pg.click('#campanella'); await leggibile('notifiche'); await pg.click('#n-chiudi')
    await pg.click('#nav button[data-vista="agenda"]'); await leggibile('Agenda'); await foto('scuro-agenda')
    await pg.click('#nav button[data-vista="menu"]'); await pg.wait_for_selector('#m-backup-attiva'); await leggibile('Menu')
    await pg.click('#m-backup-attiva'); await leggibile('finestra del backup'); await foto('scuro-backup'); await pg.click('#b-annulla')

    await pg.click('#m-tema button[data-tema="chiaro"]')
    verifica('scelto "Chiaro": resta chiaro anche col telefono scuro', await tema() == 'chiaro' and await pg.locator('#m-tema .scelto').inner_text() == 'Chiaro')
    await pg.reload(); await pg.wait_for_selector('#testo')
    verifica('la scelta resta dopo aver riaperto l\'app', await tema() == 'chiaro')
    prima = await pg.evaluate("performance.getEntriesByType('resource').length > 0 && !!document.querySelector('head script[src=\"js/tema.js\"]:not([type]):not([defer]):not([async])')")
    verifica('il tema si applica prima di disegnare la pagina (niente lampo bianco)', prima)
    await pg.click('#nav button[data-vista="menu"]'); await pg.click('#m-tema button[data-tema="scuro"]')
    await pg.emulate_media(color_scheme='light'); await pg.wait_for_timeout(200)
    verifica('scelto "Scuro": resta scuro anche col telefono chiaro', await tema() == 'scuro')
    await pg.click('#m-tema button[data-tema="auto"]')
    verifica('"Automatico" torna a seguire il telefono', await tema() == 'chiaro')
    await pg.click('#nav button[data-vista="giro"]')
    chiari = await pg.evaluate("""['e-assente', 'e-ripassare', 'e-non_interessato', 'e-appuntamento'].map((c) => getComputedStyle(document.querySelector('#lista-oggi li.' + c)).backgroundColor)""")
    verifica('chiaro: i colori scelti da Dani non sono cambiati', chiari == ['rgb(255, 255, 255)', 'rgb(219, 238, 252)', 'rgb(227, 230, 229)', 'rgb(225, 243, 236)'], chiari)
    await foto('chiaro-giro')
    await pg.locator('#lista-oggi details.via').first.scroll_into_view_if_needed(); await foto('chiaro-lista')
    await ctx.close()


async def prove_civico_condominio(b, url, errori):
    print('Civico del condominio correggibile (Dani 22/12)')
    ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
    await ctx.route('**/js/push-config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body="export const INDIRIZZO_SERVIZIO = '';"))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errori.append(str(e)))
    await pg.goto(url); await pg.wait_for_selector('#testo')

    async def apri():
        riga = pg.locator('#lista-oggi button[data-condo]').first
        if not await riga.is_visible():
            await pg.locator('#lista-oggi details.via', has=riga).locator('summary').click()
        await riga.click(); await pg.wait_for_selector('.dialog-condo')

    async def salva(**campi):
        await apri()
        for k, v in campi.items():
            await pg.fill(f'.dialog-condo input[name="{k}"]', v)
        await pg.click('.dialog-condo button[value="salva"]'); await pg.wait_for_timeout(300)

    contatti = lambda: pg.evaluate("window.__folletto.stato.contatti.map((c) => [c.identificativo, c.civico, !!c.condominioId]).sort()")
    await detta(pg, 'Adesso Codogno viale San Biagio')
    await detta(pg, 'Civico 9 Fuori assente')
    await detta(pg, 'Civico 1 condominio')  # il caso di Dani: condominio senza campanelli, civico sbagliato
    await apri()
    verifica('la finestra mostra il civico del condominio', await pg.input_value('.dialog-condo input[name="civico"]') == '1')
    verifica('si parte dai campanelli, come prima', await pg.evaluate("document.activeElement.name") == 'campanelli')
    await pg.click('.dialog-condo button[value="annulla"]'); await pg.wait_for_timeout(200)
    await salva(civico='3 b')
    condo = lambda: pg.evaluate("window.__folletto.stato.posizioni.filter((p) => p.sottotipo === 'condominio').map((p) => [p.civico, p.campanelli])")
    verifica('solo il civico: 1 → 3B, i campanelli restano da dire', await condo() == [['3B', None]], await condo())
    verifica('la barra in alto segue il civico giusto', 'condominio civico 3B' in await pg.inner_text('#pos'), await pg.inner_text('#pos'))
    await salva(campanelli='6')
    await detta(pg, 'Lettieri assente')
    await salva(civico='5')
    verifica('i cognomi dettati lì restano nel condominio col civico nuovo; quelli fuori non cambiano',
             await contatti() == [['Fuori', '9', False], ['Lettieri', '5', True]], await contatti())
    verifica('campanelli non toccati', await condo() == [['5', 6]], await condo())
    await detta(pg, 'Moretti non interessato')
    verifica('il cognome dettato dopo entra nello stesso condominio', ['Moretti', '5', True] in await contatti(), await contatti())
    await detta(pg, 'Civico 5 Lettieri non interessato')
    verifica('l\'aggiornamento a voce lo ritrova: nessun doppione', len(await contatti()) == 3, await contatti())
    await salva(civico='')
    verifica('civico cancellato per sbaglio: resta quello di prima', (await condo())[0][0] == '5')
    await pg.reload(); await pg.wait_for_selector('#testo')
    verifica('la correzione resta dopo aver riaperto l\'app', await condo() == [['5', 6]] and ['Lettieri', '5', True] in await contatti())
    await ctx.close()


async def prove_esito_subito(b, url, errori):
    print('Esito quando vuole Dani + dimostrazione al volo (Dani 22/12)')
    ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
    await ctx.route('**/js/push-config.js', lambda r: r.fulfill(status=200, content_type='text/javascript', body="export const INDIRIZZO_SERVIZIO = '';"))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errori.append(str(e)))
    import datetime as _dt
    await pg.clock.set_fixed_time(_dt.datetime(2026, 12, 22, 15, 0))
    await pg.goto(url); await pg.wait_for_selector('#testo')
    dati = lambda nome: pg.evaluate("(n) => { const c = window.__folletto.stato.contatti.find((x) => x.identificativo === n); return c && { esito: c.esito, data: c.data, ora: c.ora, app: c.esitoApp?.risultato ?? null, testo: c.esitoApp?.testo ?? null, ric: c.richiamo?.data ?? null, conf: c.confermato, tel: c.telefono }; }", nome)
    scelto = lambda: pg.evaluate("document.querySelector('#scheda .esiti-app button.scelto')?.dataset.risultato ?? null")

    async def scrivi(frase):
        await pg.fill('#testo', frase); await pg.click('#invia'); await pg.wait_for_timeout(250)

    async def nascondi():
        await pg.evaluate("document.querySelector('#toast').hidden = true")

    await scrivi('Adesso Codogno via Roma'); await nascondi()
    await scrivi('Civico 6 Verdi appuntamento domani alle 17')
    verifica('appuntamento appena dettato: nella conferma nessuna domanda sull\'esito', await pg.locator('#s-esito').count() == 0)
    await pg.click('#s-conferma'); await pg.wait_for_timeout(200); await nascondi()
    await riga(pg, 'Verdi')
    verifica('tocco su un appuntamento, anche futuro: c\'è "Com\'è andata?"', "Com'è andata?" in await pg.inner_text('#s-esito'))
    await pg.fill('#s-tel', '3331234567')
    await pg.click('#s-esito'); await pg.wait_for_timeout(250)
    verifica('si apre la scheda dell\'esito', "Com'è andata con Verdi?" in await pg.text_content('#scheda'))
    await pg.click('#scheda [data-risultato="non_fatto"]'); await pg.click('#e-salva'); await pg.wait_for_timeout(250); await nascondi()
    v = await dati('Verdi')
    verifica('esito salvato senza aspettare, e il telefono scritto prima non si perde', v['app'] == 'non_fatto' and v['tel'] == '3331234567', v)
    verifica('si torna alla lista', await pg.is_hidden('#scheda') and await pg.is_visible('#lista-oggi'))
    await riga(pg, 'Verdi')
    verifica('riaperto: il tasto dice com\'è andata e si può cambiare', 'Non fatto' in await pg.inner_text('#s-esito'))
    await pg.fill('#s-data', '2026-12-24'); await pg.dispatch_event('#s-data', 'change')
    await pg.click('#s-conferma'); await pg.wait_for_timeout(200); await nascondi()
    v = await dati('Verdi')
    verifica('rifissato al 24: l\'app richiederà com\'è andata', v['app'] is None and v['data'] == '2026-12-24', v)

    # striscia dall'ora dell'appuntamento, appena riapre l'app
    await scrivi('Civico 8 Neri appuntamento oggi alle 16'); await pg.click('#s-conferma'); await pg.wait_for_timeout(200); await nascondi()
    verifica('prima dell\'ora: nessuna striscia', (await pg.inner_text('#da-aggiornare')).strip() == '')
    await pg.clock.set_fixed_time(_dt.datetime(2026, 12, 22, 16, 5))
    await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_timeout(150)
    verifica('alle 16:05, riaprendo l\'app: "1 appuntamento da aggiornare"', '1 appuntamento da aggiornare' in await pg.inner_text('#da-aggiornare'), await pg.inner_text('#da-aggiornare'))

    # al volo
    await scrivi('Civico 12 Rossi dimostrazione al volo, non era il momento, ci pensa col marito, richiamare tra 3 mesi')
    verifica('al volo: si apre subito l\'esito, già scelto dalle parole', "Com'è andata con Rossi?" in await pg.text_content('#scheda') and await scelto() == 'non_momento', await scelto())
    verifica('la scheda dice "Dimostrazione al volo"', 'Dimostrazione al volo' in await pg.inner_text('#scheda'))
    await pg.click('#e-salva'); await pg.wait_for_timeout(250); await nascondi()
    r = await dati('Rossi')
    verifica('salvata come appuntamento di adesso, con esito, dettagli e richiamo tra 3 mesi',
             [r['esito'], r['data'], r['ora'], r['app'], r['ric']] == ['appuntamento', '2026-12-22', '16:05', 'non_momento', '2027-03-22'] and 'marito' in r['testo'], r)
    await scrivi('Civico 14 Bianchi dimostrazione al volo')
    verifica('al volo senza altro: chiede com\'è andata, niente scelto da solo', "Com'è andata con Bianchi?" in await pg.text_content('#scheda') and await scelto() is None)
    await pg.click('#e-dopo'); await pg.wait_for_timeout(200); await nascondi()
    verifica('"Dopo": resta nella striscia, non si perde', '2 appuntamenti da aggiornare' in await pg.inner_text('#da-aggiornare'), await pg.inner_text('#da-aggiornare'))
    # aveva segnato assente, poi lo fanno entrare
    await scrivi('Civico 16 Gialli assente'); await nascondi()
    await scrivi('Civico 16 Gialli dimostrazione al volo venduto')
    await pg.click('#e-salva'); await pg.wait_for_timeout(250); await nascondi()
    n = await pg.evaluate("window.__folletto.stato.contatti.filter((c) => c.identificativo === 'Gialli').length")
    g = await dati('Gialli')
    verifica('da assente a dimostrazione al volo venduta: nessun doppione', n == 1 and g['esito'] == 'appuntamento' and g['app'] == 'venduto', (n, g))
    # a tocchi, senza dettare
    await scrivi('Civico 18 Moretti assente'); await nascondi()
    await riga(pg, 'Moretti'); await pg.click('#scheda [data-esito="appuntamento"]'); await pg.click('#s-esito'); await pg.wait_for_timeout(200)
    await pg.click('#scheda [data-risultato="nessun_interesse"]'); await pg.click('#e-salva'); await pg.wait_for_timeout(250); await nascondi()
    m = await dati('Moretti')
    verifica('anche a tocchi: Appuntamento → Com\'è andata? vale adesso', [m['data'], m['ora'], m['app']] == ['2026-12-22', '16:05', 'nessun_interesse'], m)
    await ctx.close()


async def prove_backup(b, url, errori):
    """Backup cifrato: app vera + programma Cloudflare vero (in locale), su due telefoni diversi."""
    import json as _json
    import re as _re
    import subprocess
    import urllib.request
    print('Backup automatico cifrato (v1.14.0)')
    srv = subprocess.Popen(['node', str(RADICE / 'tests/aiuti/servizio-locale.mjs')], stdout=subprocess.PIPE, text=True)
    servizio = f'http://127.0.0.1:{srv.stdout.readline().strip()}'
    kv = lambda: [v for v in _json.loads(urllib.request.urlopen(servizio + '/_kv').read()) if v['k'].startswith('backup:')]

    async def telefono():
        ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
        await ctx.add_init_script('window.__attesaBackup = 100;')

        async def config(route):
            await route.fulfill(status=200, content_type='text/javascript', body=f"export const INDIRIZZO_SERVIZIO = '{servizio}';")
        await ctx.route('**/js/push-config.js', config)
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errori.append(str(e)))
        await pg.goto(url); await pg.wait_for_selector('#testo')
        return ctx, pg

    async def menu(pg):
        await pg.click('#nav button[data-vista="menu"]'); await pg.wait_for_selector('#m-backup-recupera')

    async def esito(pg):
        await pg.wait_for_function("(() => { const e = document.querySelector('#b-esito'); return !e || (e.textContent && e.textContent !== 'Un momento…'); })()")
        return await pg.inner_text('#b-esito') if await pg.locator('#b-esito').count() else None

    async def orologio(pg, ore):
        # sposta indietro l'ultimo backup riuscito, come se fossero passate N ore
        await pg.evaluate("""(ore) => new Promise((ok) => { const r = indexedDB.open('agente-folletto'); r.onsuccess = () => {
          const s = r.result.transaction('meta', 'readwrite').objectStore('meta'); const g = s.get('backupCloud');
          g.onsuccess = () => { const x = g.result; x.v.riuscito -= ore * 3600000; x.v.attivato -= ore * 3600000; s.put(x).onsuccess = () => { r.result.close(); ok(); }; }; }; })""", ore)

    try:
        ctx, pg = await telefono()
        await detta(pg, 'Adesso Codogno via Roma')
        await detta(pg, 'Civico 12 Lettieri assente')
        await pg.wait_for_timeout(500)
        verifica('backup non attivato: non parte niente', kv() == [])
        await menu(pg)
        await pg.click('#m-backup-attiva')
        password = await pg.input_value('.dialog-backup textarea')
        verifica('propone 5 parole e un numero', bool(_re.fullmatch(r'([a-z]+ ){5}\d\d', password)), password)
        await pg.click('#b-ok')
        verifica('senza la spunta "scritta su carta" non va avanti', 'carta' in (await esito(pg) or '') and kv() == [])
        await pg.check('.dialog-backup input[name="scritta"]')
        await pg.fill('.dialog-backup textarea', 'dani')
        await pg.click('#b-ok')
        verifica('password troppo corta rifiutata', 'Troppo corta' in (await esito(pg) or ''))
        await pg.fill('.dialog-backup textarea', password)
        await pg.click('#b-ok'); await pg.wait_for_selector('.dialog-backup', state='detached', timeout=15000)
        voci = kv()
        verifica('attivato: il primo backup è subito sul servizio', len(voci) == 1, len(voci))
        verifica('sul servizio non si leggono né cognomi né vie né password',
                 voci and not any(p in voci[0]['latin1'] + _json.dumps(voci[0]['metadata']) for p in ['Lettieri', 'Codogno', 'Roma', password.split()[0]]))
        await pg.wait_for_function("document.querySelector('#m-backup-stato')?.textContent.includes('Ultimo backup')")
        verifica('Menu: "Ultimo backup: …"', True)

        # automatico: non a ogni tocco, ma dopo 2 ore sì
        primo = kv()[0]['latin1']
        await pg.click('#nav button[data-vista="giro"]')
        await detta(pg, 'Civico 14 Rossi non interessato'); await pg.wait_for_timeout(600)
        verifica('entro 2 ore non rimanda', kv()[0]['latin1'] == primo)
        await orologio(pg, 3)
        await pg.reload(); await pg.wait_for_selector('#testo'); await pg.wait_for_timeout(900)
        secondo = kv()[0]['latin1']
        verifica('dopo 2 ore riparte da solo, senza toccare niente', secondo != primo)

        # senza servizio: nessun avviso rosso sul giro; dopo 3 giorni una riga nella campanella
        await ctx.route(servizio + '/**', lambda r: r.abort())
        await orologio(pg, 80)
        await detta(pg, 'Civico 16 Bianchi assente')
        await pg.reload(); await pg.wait_for_selector('#testo'); await pg.wait_for_timeout(900)
        n = await pg.evaluate("window.__folletto.stato.notifiche.filter((n) => n.tipo === 'backup').length")
        verifica('fermo da più di 3 giorni: una sola riga nella campanella', n == 1, n)
        verifica('nessun avviso rosso e nessun errore annotato', await pg.locator('#toast.errore').count() == 0 and await pg.evaluate("window.__folletto.stato.errori.length") == 0)
        await ctx.unroute(servizio + '/**')
        await menu(pg); await pg.click('#m-backup-ora'); await pg.wait_for_timeout(700)
        n = await pg.evaluate("window.__folletto.stato.notifiche.filter((n) => n.tipo === 'backup').length")
        verifica('"Fai il backup adesso" riesce e la riga sparisce', n == 0 and kv()[0]['latin1'] != secondo, n)
        id_push = "new Promise((ok) => { const r = indexedDB.open('agente-folletto'); r.onsuccess = () => { const g = r.result.transaction('meta').objectStore('meta').get('pushDispositivo'); g.onsuccess = () => { r.result.close(); ok(g.result?.v ?? null); }; }; })"
        await pg.evaluate("import('./js/db.js').then((d) => d.scriviMeta('pushDispositivo', 'telefono-vecchio'))")
        await pg.click('#m-backup-ora'); await pg.wait_for_timeout(700)
        await ctx.close()

        # telefono perso: su quello nuovo c'è solo la password sul foglio
        ctx, pg = await telefono()
        await menu(pg)
        await pg.click('#m-backup-attiva')
        await pg.fill('.dialog-backup textarea', password); await pg.check('.dialog-backup input[name="scritta"]')
        prima = kv()[0]['latin1']
        await pg.click('#b-ok')
        verifica('telefono nuovo: attivare con la password vecchia non copre il backup, manda a "Recupera"', 'Recupera' in (await esito(pg) or '') and kv()[0]['latin1'] == prima)
        await pg.click('#b-annulla')
        await pg.click('#m-backup-recupera')
        await pg.fill('.dialog-backup textarea', 'parole completamente sbagliate'); await pg.click('#b-ok')
        verifica('password sbagliata: lo dice', 'Nessun backup' in (await esito(pg) or ''))
        await pg.fill('.dialog-backup textarea', password.upper().replace(' ', '  ')); await pg.click('#b-ok')
        await pg.wait_for_selector('.dialog-backup input[name="slot"]', timeout=15000)
        await pg.click('#b-ok'); await pg.wait_for_function("document.querySelector('#b-ok')?.textContent === 'Recupera'")
        verifica('prima di recuperare dice quanti contatti ci sono', '3 contatti' in await pg.inner_text('#b-passo'))
        await pg.click('#b-ok'); await pg.wait_for_selector('.dialog-backup', state='detached')
        await pg.click('#nav button[data-vista="giro"]')
        nomi = await pg.evaluate("window.__folletto.stato.contatti.map((c) => c.identificativo).sort()")
        verifica('recuperati tutti i contatti', nomi == ['Bianchi', 'Lettieri', 'Rossi'], nomi)
        verifica('torna anche la via in cui si trovava', 'Via Roma · Codogno' in await pg.inner_text('#pos'))
        verifica('il codice delle notifiche del telefono vecchio non passa al nuovo', await pg.evaluate(id_push) != 'telefono-vecchio')
        await pg.reload(); await pg.wait_for_selector('#testo'); await pg.wait_for_timeout(700)
        verifica('i dati recuperati restano dopo aver riaperto l\'app', await pg.evaluate("window.__folletto.stato.contatti.length") == 3)
        await menu(pg)
        verifica('dopo il recupero il backup automatico è attivo anche qui', await pg.locator('#m-backup-ora').count() == 1)

        # cambio password: quella vecchia non apre più niente
        vecchio = kv()[0]['k']
        await pg.click('#m-backup-attiva'); await pg.check('.dialog-backup input[name="scritta"]')
        await pg.click('#b-ok'); await pg.wait_for_selector('.dialog-backup', state='detached', timeout=15000)
        chiavi = [v['k'] for v in kv()]
        verifica('password cambiata: resta solo il backup nuovo', len(chiavi) == 1 and chiavi[0] != vecchio, chiavi)
        await ctx.close()
    finally:
        srv.terminate()


async def prove_notifiche(b, url, pg_senza, errori):
    print('Notifiche vere (v1.10.0)')
    # senza indirizzo del servizio (come oggi nell'app di Dani) nel Menu non compare niente
    await pg_senza.click('#nav button[data-vista="menu"]'); await pg_senza.wait_for_timeout(200)
    verifica('servizio non configurato: nel Menu nessuna voce Notifiche', await pg_senza.locator('#m-notifiche').count() == 0)
    await pg_senza.click('#nav button[data-vista="giro"]')

    ctx = await b.new_context(viewport={'width': 393, 'height': 850}, is_mobile=True, has_touch=True, locale='it-IT')
    await ctx.grant_permissions(['notifications'], origin=url.rstrip('/'))
    await ctx.add_init_script(FINTO_PUSH)
    await ctx.add_init_script("window.__ritardoRiprova = 600;")  # nelle prove i nuovi tentativi partono dopo 0,6 s
    chiamate = []
    rete = {'ok': True, 'rifiuta': 0}

    async def config(route):
        await route.fulfill(status=200, content_type='text/javascript',
                            body=f"export const INDIRIZZO_SERVIZIO = '{SERVIZIO_FINTO}';")

    async def servizio(route):
        req = route.request
        if not rete['ok']:
            await route.abort(); return
        percorso = req.url.replace(SERVIZIO_FINTO, '')
        corpo = req.post_data or ''
        chiamate.append((percorso, corpo))
        cors = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type'}
        if req.method == 'OPTIONS':
            await route.fulfill(status=204, headers=cors); return
        if percorso == '/promemoria' and rete['rifiuta'] > 0:
            rete['rifiuta'] -= 1
            await route.fulfill(status=404, headers=cors, content_type='application/json', body='{"errore":"telefono non iscritto"}'); return
        risposte = {'/chiave': '{"chiave":"BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U"}',
                    '/iscrivi': '{"ok":true}', '/promemoria': '{"ok":true}', '/prova': '{"ok":true,"stato":201}'}
        await route.fulfill(status=200, headers=cors, content_type='application/json', body=risposte.get(percorso, '{}'))

    await ctx.route('**/js/push-config.js', config)
    await ctx.route(SERVIZIO_FINTO + '/**', servizio)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errori.append(str(e)))
    await pg.goto(url); await pg.wait_for_selector('#testo')
    await pg.evaluate("navigator.serviceWorker.ready"); await pg.wait_for_timeout(300)

    await detta(pg, 'Adesso Stradella via Po')
    await detta(pg, 'Civico 12 Rossi appuntamento domani alle 15')
    await pg.wait_for_timeout(1800)
    verifica('notifiche non ancora attivate: l\'app non manda niente al servizio', not chiamate, chiamate)

    await pg.click('#nav button[data-vista="menu"]'); await pg.wait_for_timeout(400)
    verifica('Menu: tasto "Attiva le notifiche"', await pg.is_visible('#m-notifiche-attiva'))
    # Dani 22/12: "non è vero, internet va". Il messaggio dice cosa si è fermato e l'errore resta annotato
    await pg.evaluate("""() => { window.__subscribe = PushManager.prototype.subscribe;
      PushManager.prototype.subscribe = async () => { throw new DOMException('Registration failed - push service error', 'AbortError'); }; }""")
    await pg.click('#m-notifiche-attiva'); await pg.wait_for_timeout(500)
    avviso = await pg.inner_text('#toast')
    verifica('iscrizione rifiutata dal telefono: non dà la colpa alla rete e dice cosa fare', 'La rete c' in avviso and 'riaccendi' in avviso, avviso)
    nota = await pg.evaluate("window.__folletto.stato.errori.at(-1)?.messaggio")
    verifica('l\'errore vero è annotato per Simona', nota and 'telefono' in nota and 'AbortError' in nota and 'push service error' in nota, nota)
    verifica('nel Menu compare subito "Errori dell\'app da mandare a Simona"', await pg.is_visible('#m-errori'))
    await pg.evaluate("PushManager.prototype.subscribe = window.__subscribe; document.querySelector('#toast').hidden = true")
    rete['ok'] = False
    await pg.click('#m-notifiche-attiva'); await pg.wait_for_timeout(500)
    avviso = await pg.inner_text('#toast')
    verifica('servizio irraggiungibile: lo dice, diverso dal problema del telefono', 'servizio delle notifiche non risponde' in avviso, avviso)
    rete['ok'] = True
    chiamate.clear()
    await pg.evaluate("document.querySelector('#toast').hidden = true")
    await pg.click('#m-notifiche-attiva'); await pg.wait_for_timeout(800)
    percorsi = [c[0] for c in chiamate if c[0] != '']
    verifica('attivazione: chiede la chiave e iscrive il telefono', percorsi[:2] == ['/chiave', '/iscrivi'], percorsi)
    verifica('dopo l\'attivazione il Menu dice "Notifiche attive"', 'Notifiche attive' in await pg.inner_text('#m-notifiche'))
    await pg.wait_for_timeout(500)
    inviati = [c[1] for c in chiamate if c[0] == '/promemoria']
    verifica('attivazione: l\'elenco dei promemoria parte subito', len(inviati) >= 1, chiamate)
    corpo = inviati[-1] if inviati else '{}'
    atteso = await pg.evaluate("(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 14, 0).getTime(); })()")
    import json as _json
    tutta = _json.loads(corpo).get('promemoria', [])
    lista = [x for x in tutta if x['tipo'] == 'appuntamento']  # dal 1.12.0 c'è anche "Com'è andata?" (tipo esito)
    verifica('appuntamento domani alle 15 → promemoria domani alle 14 (1 ora prima)', len(lista) == 1 and lista[0]['quando'] == atteso, lista)
    verifica('1.12.0: e "Com\'è andata?" domani alle 17 (2 ore dopo)', [x['quando'] for x in tutta if x['tipo'] == 'esito'] == [atteso + 3 * 3600000], tutta)
    verifica('al servizio non arriva il cognome né la via', 'Rossi' not in corpo and 'Po' not in corpo and 'Stradella' not in corpo, corpo)
    id_rossi = await pg.evaluate("window.__folletto.stato.contatti.find((c) => c.identificativo === 'Rossi').id")
    verifica('il codice del promemoria è l\'id casuale del contatto', lista and lista[0]['codice'] == id_rossi)
    verifica('21/12: l\'elenco viaggia insieme all\'iscrizione del telefono', _json.loads(corpo).get('abbonamento', {}).get('endpoint', '').startswith('https://fcm.googleapis.com/'), corpo)
    await pg.wait_for_timeout(300)
    stato_invio = await pg.inner_text('#m-notifiche-invio') if await pg.locator('#m-notifiche-invio').count() else ''
    # 1 appuntamento = 2 promemoria: l'avviso 1 ora prima + "Com'è andata?" 2 ore dopo (dal 1.12.0)
    verifica('Menu: "Ultimo invio al servizio: … · 2 promemoria" (avviso + com\'è andata)', 'Ultimo invio al servizio' in stato_invio and '2 promemoria' in stato_invio, stato_invio)

    n = len(chiamate)
    await pg.click('#m-notifiche-prova'); await pg.wait_for_timeout(500)
    verifica('tasto "Manda una notifica di prova" → richiesta al servizio', any(c[0] == '/prova' for c in chiamate[n:]))

    # nessuna modifica → nessun nuovo invio (non si chiama il servizio a ogni tocco)
    n = len([c for c in chiamate if c[0] == '/promemoria'])
    await pg.click('#nav button[data-vista="giro"]'); await pg.wait_for_timeout(1800)
    verifica('nessuna modifica: l\'elenco non viene rimandato', len([c for c in chiamate if c[0] == '/promemoria']) == n)

    # Dani sposta l'appuntamento alle 17 → l'elenco nuovo parte da solo
    await riga(pg, 'Rossi'); await pg.wait_for_timeout(200)
    await pg.fill('#s-ora', '17:00'); await pg.dispatch_event('#s-ora', 'change')
    await pg.click('#s-conferma'); await pg.wait_for_timeout(1800)
    ultimo = _json.loads([c[1] for c in chiamate if c[0] == '/promemoria'][-1])['promemoria']
    atteso17 = atteso + 120 * 60000  # 16:00 di domani
    app_rossi = [x for x in ultimo if x['codice'] == id_rossi]
    verifica('appuntamento spostato alle 17 → promemoria rimandato alle 16', app_rossi and app_rossi[0]['quando'] == atteso17, ultimo)
    # l'ora corretta a mano è una frase da mandare a Simona → promemoria delle 19:30
    verifica('ora corretta a mano = frase da mandare → promemoria delle 19:30', any(x['tipo'] == 'frasi' for x in ultimo), ultimo)

    # senza rete: niente avviso rosso, niente errore da mandare a Simona
    rete['ok'] = False
    prima = await pg.evaluate("window.__folletto.stato.errori.length")
    await detta(pg, 'Civico 16 Verdi appuntamento dopodomani alle 10'); await pg.wait_for_timeout(2000)
    verifica('servizio irraggiungibile: nessun errore annotato', await pg.evaluate("window.__folletto.stato.errori.length") == prima)
    verifica('servizio irraggiungibile: nessun avviso rosso', await pg.locator('#toast.errore').count() == 0)
    rete['ok'] = True
    await pg.evaluate("window.dispatchEvent(new Event('online'))"); await pg.wait_for_timeout(1800)
    ultimo = _json.loads([c[1] for c in chiamate if c[0] == '/promemoria'][-1])['promemoria']
    verifica('tornata la rete: l\'elenco (anche col nuovo appuntamento) parte da solo', len([x for x in ultimo if x['tipo'] == 'appuntamento']) == 2, ultimo)

    # 21/12: il servizio rifiuta il primo invio (KV non vede ancora il telefono) → l'app riprova da sola
    n = len([c for c in chiamate if c[0] == '/promemoria'])
    rete['rifiuta'] = 1
    await detta(pg, 'Civico 18 Neri appuntamento dopodomani alle 11')
    # nessun tocco: il nuovo tentativo deve partire da solo (aprire il Menu farebbe ripartire l'invio)
    await pg.wait_for_timeout(2200)
    tentativi = [c for c in chiamate if c[0] == '/promemoria'][n:]
    ultimo = _json.loads(tentativi[-1][1])['promemoria'] if tentativi else []
    verifica('invio rifiutato → l\'app riprova da sola, senza toccare niente', len(tentativi) >= 2 and len([x for x in ultimo if x['tipo'] == 'appuntamento']) == 3, len(tentativi))
    await pg.click('#nav button[data-vista="menu"]'); await pg.wait_for_timeout(400)
    t = await pg.inner_text('#m-notifiche-invio')
    # 3 appuntamenti × (avviso + com'è andata) + le frasi delle 19:30 = 7 promemoria (dal 1.12.0; prima 4)
    verifica('dopo il nuovo tentativo il Menu torna "Ultimo invio al servizio"', 'Ultimo invio al servizio' in t and '7 promemoria' in t, t)
    await pg.click('#nav button[data-vista="giro"]'); await pg.wait_for_timeout(200)

    # Dani conferma e chiude subito l'app: l'invio parte alla chiusura, senza aspettare
    n = len([c for c in chiamate if c[0] == '/promemoria'])
    await detta(pg, 'Civico 20 Gialli appuntamento dopodomani alle 12')
    await pg.evaluate("""Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));""")
    await pg.wait_for_timeout(250)
    verifica('app chiusa subito dopo la conferma: l\'elenco parte lo stesso', len([c for c in chiamate if c[0] == '/promemoria']) > n)
    await pg.evaluate("Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })")

    # il segnale push arriva al service worker vero: il testo lo scrive il telefono
    cdp = await ctx.new_cdp_session(pg)
    registrazioni = []
    cdp.on('ServiceWorker.workerRegistrationUpdated', lambda e: registrazioni.extend(e['registrations']))
    await cdp.send('ServiceWorker.enable'); await pg.wait_for_timeout(300)
    reg = next((r for r in registrazioni if not r.get('isDeleted')), None)

    async def push(dati):
        await pg.evaluate("navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.forEach((n) => n.close()))")
        await cdp.send('ServiceWorker.deliverPushMessage', {'origin': url.rstrip('/'), 'registrationId': reg['registrationId'], 'data': _json.dumps(dati)})
        for _ in range(20):
            await pg.wait_for_timeout(150)
            l = await pg.evaluate("navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.map((n) => [n.title, n.body]))")
            if l:
                return l
        return []

    if not reg:
        verifica('service worker trovato per la prova del segnale push', False, registrazioni)
    else:
        l = await push({'tipo': 'appuntamento', 'codice': id_rossi, 'quando': atteso17})
        verifica('segnale push → "Appuntamento alle 17:00 · Rossi · Via Po 12, Stradella" scritto dal telefono',
                 l == [['Appuntamento alle 17:00', 'Rossi · Via Po 12, Stradella']], l)
        l = await push({'tipo': 'appuntamento', 'codice': 'non-esiste', 'quando': atteso17})
        verifica('segnale per un appuntamento cancellato → "Promemoria cambiato"', l and l[0][0] == 'Promemoria cambiato', l)
        l = await push({'tipo': 'frasi', 'codice': 'frasi-x', 'quando': 0})
        verifica('segnale delle 19:30 → "1 frase da mandare a Simona" (contata sul telefono)', l and l[0][0] == '1 frase da mandare a Simona', l)
        l = await push({'tipo': 'prova'})
        verifica('notifica di prova → "Notifiche attive"', l and l[0][0] == 'Notifiche attive', l)
    await ctx.close()


if __name__ == '__main__':
    asyncio.run(main())
