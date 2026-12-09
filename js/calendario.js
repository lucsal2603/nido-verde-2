/* Il Nido tra gli Ulivi: calendario della disponibilità e richiesta di prenotazione.
   I dati arrivano dal database del Nido (js/dati-nido.js); CONFIG.fonte è il file di riserva, con lo stesso formato.
   Quando ci sarà la prenotazione automatica basta cambiare CONFIG.modo e scrivere invia() per il pagamento. */
(() => {
  const radice = document.querySelector('[data-calendario]'); if (!radice) return;

  const CONFIG = {
    fonte: 'dati/disponibilita.json',
    modo: 'richiesta',                 /* 'richiesta' = WhatsApp/email a Federica; in futuro 'prenotazione' = conferma e pagamento online */
    whatsapp: '393515987323',
    email: 'federica@ilnidotragliulivi.com'
  };

  const q = (s, r = radice) => r.querySelector(s), qa = (s, r = radice) => [...r.querySelectorAll(s)];
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
  const GIORNI_LUNGHI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

  /* date "di calendario" senza fusi orari: tutto in UTC a mezzanotte */
  const D = (a, m, g) => new Date(Date.UTC(a, m, g));
  const iso = (d) => d.toISOString().slice(0, 10);
  const daIso = (s) => { const [a, m, g] = s.split('-').map(Number); return D(a, m - 1, g); };
  const piu = (d, n) => D(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n);
  /* oggi in Italia; dopo le 12:00 la notte di oggi non si prenota più online (regola di Federica) */
  const oraItalia = (() => { try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value])); return { d: D(+p.year, +p.month - 1, +p.day), h: +p.hour }; } catch (e) { const n = new Date(); return { d: D(n.getFullYear(), n.getMonth(), n.getDate()), h: n.getHours() }; } })();
  const oggi = oraItalia.h >= 12 ? D(oraItalia.d.getUTCFullYear(), oraItalia.d.getUTCMonth(), oraItalia.d.getUTCDate() + 1) : oraItalia.d;
  const breve = (d) => `${GIORNI_LUNGHI[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MESI[d.getUTCMonth()]}`;
  const lunga = (d) => `${GIORNI_LUNGHI[d.getUTCDay()]} ${d.getUTCDate()} ${MESI[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

  /* festivi italiani (con la Pasquetta): la notte di un festivo o di un prefestivo costa come il weekend */
  const pasqua = (a) => {
    const f = Math.floor, b = a % 19, c = f(a / 100), d = a % 100, e = f(c / 4), g = c % 4, h = f((c + 8) / 25), i = f((c - h + 1) / 3),
      k = (19 * b + c - e - i + 15) % 30, l = f(d / 4), m = d % 4, n = (32 + 2 * g + 2 * l - k - m) % 7, o = f((b + 11 * k + 22 * n) / 451),
      mese = f((k + n - 7 * o + 114) / 31), giorno = ((k + n - 7 * o + 114) % 31) + 1;
    return D(a, mese - 1, giorno);
  };
  const festivi = new Map();
  const festiviAnno = (a) => {
    if (festivi.has(a)) return festivi.get(a);
    const s = new Set(['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26'].map((x) => `${a}-${x}`));
    s.add(iso(piu(pasqua(a), 1)));
    festivi.set(a, s); return s;
  };
  const festivo = (d) => festiviAnno(d.getUTCFullYear()).has(iso(d));

  let ultimo = null;
  let DATI = null, nido = 'skyroom', inizio = null, fine = null, primoMese = null, extra = new Set();

  const inStagione = (d) => {
    const md = iso(d).slice(5);
    return md >= DATI.stagione.apertura && md <= DATI.stagione.chiusura;
  };
  const occupata = (d) => DATI.nidi[nido].occupate.includes(iso(d));
  /* una notte si può prenotare se è in stagione, non è passata e non è occupata */
  const notteLibera = (d) => d >= oggi && inStagione(d) && !occupata(d);
  const prezzoNotte = (d) => {
    const g = d.getUTCDay(), m = d.getUTCMonth();
    const alta = g === 5 || g === 6 || g === 0 || m === 6 || m === 7 || festivo(d) || festivo(piu(d, 1));
    return alta ? DATI.prezzi.weekend : DATI.prezzi.feriale;
  };
  const notti = () => { const n = []; if (!inizio || !fine) return n; for (let d = inizio; d < fine; d = piu(d, 1)) n.push(d); return n; };
  /* l'uscita è valida se tutte le notti fra entrata e uscita sono libere */
  const uscitaPossibile = (d) => { if (!inizio || d <= inizio) return false; for (let x = inizio; x < d; x = piu(x, 1)) if (!notteLibera(x)) return false; return true; };

  /* il primo mese da mostrare: oggi, oppure l'apertura della stagione se siamo a stagione chiusa */
  const meseIniziale = () => {
    let d = D(oggi.getUTCFullYear(), oggi.getUTCMonth(), 1);
    for (let i = 0; i < 24; i++) {
      const fineMese = D(d.getUTCFullYear(), d.getUTCMonth() + 1, 0);
      for (let x = d; x <= fineMese; x = piu(x, 1)) if (x >= oggi && inStagione(x)) return d;
      d = D(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    }
    return D(oggi.getUTCFullYear(), oggi.getUTCMonth(), 1);
  };

  const quantiMesi = () => (window.matchMedia('(max-width: 860px)').matches ? 1 : 2);

  function disegnaMesi() {
    const box = q('.calendario__mesi'); box.innerHTML = '';
    const n = quantiMesi();
    for (let k = 0; k < n; k++) {
      const m0 = D(primoMese.getUTCFullYear(), primoMese.getUTCMonth() + k, 1);
      const mese = document.createElement('div'); mese.className = 'calendario__mese';
      mese.innerHTML = `<p class="calendario__nome-mese">${MESI[m0.getUTCMonth()]} <span>${m0.getUTCFullYear()}</span></p>`;
      const griglia = document.createElement('div'); griglia.className = 'calendario__griglia'; griglia.setAttribute('role', 'grid');
      GIORNI.forEach((g) => { const e = document.createElement('span'); e.className = 'calendario__intestazione'; e.textContent = g; griglia.append(e); });
      const vuoti = (m0.getUTCDay() + 6) % 7;
      for (let i = 0; i < vuoti; i++) griglia.append(document.createElement('span'));
      const ultimo = D(m0.getUTCFullYear(), m0.getUTCMonth() + 1, 0).getUTCDate();
      for (let g = 1; g <= ultimo; g++) {
        const d = D(m0.getUTCFullYear(), m0.getUTCMonth(), g);
        const b = document.createElement('button'); b.type = 'button'; b.className = 'giorno'; b.dataset.data = iso(d);
        b.innerHTML = `<span>${g}</span>`;
        const libera = notteLibera(d);
        const passato = d < oggi, chiuso = !inStagione(d);
        let stato = 'libero';
        if (passato) stato = 'passato'; else if (chiuso) stato = 'chiuso'; else if (occupata(d)) stato = 'occupato';
        b.classList.add('giorno--' + stato);
        /* giorno cliccabile: come entrata se la notte è libera, come uscita se chiude un soggiorno valido */
        const comeUscita = !!(inizio && !fine && uscitaPossibile(d));
        if (!libera && !comeUscita) b.disabled = true;
        if (inizio && !fine && d > inizio && !comeUscita) b.classList.add('giorno--fuori');
        if (comeUscita && !libera) b.classList.add('giorno--solo-uscita');
        if (inizio && iso(d) === iso(inizio)) b.classList.add('giorno--entrata');
        if (fine && iso(d) === iso(fine)) b.classList.add('giorno--uscita');
        if (inizio && fine && d > inizio && d < fine) b.classList.add('giorno--dentro');
        if (!passato && !chiuso) {
          const p = prezzoNotte(d);
          if (libera) b.insertAdjacentHTML('beforeend', `<small>${p} €</small>`);
        }
        const etichetta = `${lunga(d)}, ${passato ? 'passato' : chiuso ? 'struttura chiusa' : occupata(d) ? 'occupato' : 'libero, ' + prezzoNotte(d) + ' euro a notte'}`;
        b.setAttribute('aria-label', etichetta);
        griglia.append(b);
      }
      for (let i = vuoti + ultimo; i < 42; i++) { const e = document.createElement('span'); e.className = 'calendario__vuoto'; griglia.append(e); }
      mese.append(griglia); box.append(mese);
    }
    const prima = D(oggi.getUTCFullYear(), oggi.getUTCMonth(), 1);
    q('[data-cal-prima]').disabled = primoMese <= prima;
  }

  function disegnaRiepilogo() {
    const n = notti(), nd = DATI.nidi[nido];
    q('[data-cal-nido]').textContent = `${nd.nome}`;
    q('[data-cal-entrata]').textContent = inizio ? breve(inizio) : 'arrivo';
    q('[data-cal-uscita]').textContent = fine ? breve(fine) : 'partenza';
    const soggiorno = n.reduce((t, d) => t + prezzoNotte(d), 0);
    const ex = DATI.extra.filter((e) => extra.has(e.id)).reduce((t, e) => t + e.prezzo, 0);
    q('[data-cal-notti]').textContent = n.length ? `${n.length} ${n.length === 1 ? 'notte' : 'notti'} · ${soggiorno} €` : '—';
    q('[data-cal-totale]').textContent = n.length ? `${soggiorno + ex} €` : '—';
    const pronto = n.length > 0;
    q('[data-cal-barra]').textContent = pronto ? `${breve(inizio)} → ${breve(fine)} · ${n.length} ${n.length === 1 ? 'notte' : 'notti'}` : (inizio ? 'Ora scegli la partenza' : 'Scegli arrivo e partenza');
    q('[data-cal-barra-totale]').textContent = pronto ? `${soggiorno + ex} €` : '';
    q('[data-cal-avanti]').setAttribute('aria-disabled', String(!pronto));
    if (!pronto) { radice.classList.remove('is-riepilogo'); esciDati(); }
    q('[data-cal-prenota]').setAttribute('aria-disabled', String(!pronto));
    ultimo = { n: n.length, totale: soggiorno + ex };
    q('.calendario__aiuto').textContent = !inizio ? 'Tocca il giorno di arrivo.' : !fine ? 'Ora tocca il giorno di partenza.' : 'Perfetto! Ora manda la richiesta.';
  }

  function link(canale, n, soggiorno, ex) {
    const nd = DATI.nidi[nido], scelti = DATI.extra.filter((e) => extra.has(e.id)).map((e) => e.nome.toLowerCase());
    const righe = [
      `Ciao Federica! Vorrei prenotare la ${nd.nome} (${nd.sottotitolo}).`,
      `Arrivo: ${lunga(inizio)}`,
      `Partenza: ${lunga(fine)}`,
      `${n.length} ${n.length === 1 ? 'notte' : 'notti'}, per 2 persone`,
      scelti.length ? `Extra: ${scelti.join(', ')}` : 'Extra: nessuno per ora',
      `Totale indicativo dal sito: ${soggiorno + ex} €`,
      'È ancora libero?'
    ];
    if (canale === 'email') return `mailto:${CONFIG.email}?subject=${encodeURIComponent(`Richiesta di prenotazione – ${nd.nome}, ${breve(inizio)}`)}&body=${encodeURIComponent(righe.join('\n'))}`;
    return `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(righe.join('\n'))}`;
  }

  function scegliGiorno(d) {
    if (!inizio || fine || d <= inizio) {
      if (!notteLibera(d)) return;
      inizio = d; fine = null;
    } else if (uscitaPossibile(d)) fine = d;
    else if (notteLibera(d)) { inizio = d; fine = null; }
    disegnaMesi(); disegnaRiepilogo();
    const sel = q(`[data-data="${iso(d)}"]`); sel?.focus({ preventScroll: true });
  }

  function scegliNido(id) {
    if (!DATI.nidi[id]) return;
    nido = id; inizio = fine = null;
    qa('[data-cal-scegli]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.calScegli === id)));
    disegnaMesi(); disegnaRiepilogo();
  }

  function costruisci() {
    /* ogni nido con la sua foto e il link a tutte le sue foto: Skyroom e Starsbox hanno nomi simili, così non ci si confonde */
    q('.calendario__nidi').innerHTML = Object.entries(DATI.nidi).map(([id, n]) => `<div class="calendario__scheda"><button type="button" class="calendario__nido" data-cal-scegli="${id}" aria-pressed="${id === nido}">${n.foto ? `<img src="${n.foto}" alt="" loading="lazy">` : ''}<span class="calendario__nido-testo"><span>${n.sottotitolo}</span>${n.nome}</span></button>${document.querySelector(`[data-cal-foto="${id}"]`) ? `<button type="button" class="calendario__foto-link" data-cal-galleria="${id}">Guarda le foto</button>` : ''}</div>`).join('');
    q('.calendario__extra').innerHTML = DATI.extra.map((e) => `<label class="spunta"><input type="checkbox" value="${e.id}"><span class="spunta__casella" aria-hidden="true"></span><span class="spunta__nome">${e.nome}</span><span class="spunta__prezzo">${e.prezzo} €</span></label>`).join('');
    if (DATI.esempio) q('.calendario__esempio').hidden = false;
    primoMese = meseIniziale();
    radice.addEventListener('click', (e) => {
      const g = e.target.closest('.giorno'); if (g && !g.disabled) { scegliGiorno(daIso(g.dataset.data)); return; }
      const gf = e.target.closest('[data-cal-galleria]'); if (gf) { document.querySelector(`[data-cal-foto="${gf.dataset.calGalleria}"]`)?.click(); return; }
      const n = e.target.closest('[data-cal-scegli]'); if (n) { scegliNido(n.dataset.calScegli); return; }
      const pr = e.target.closest('[data-cal-prenota]');
      if (pr) {
        if (pr.getAttribute('aria-disabled') === 'true') { q('.calendario__aiuto').classList.remove('is-avviso'); void q('.calendario__aiuto').offsetWidth; q('.calendario__aiuto').classList.add('is-avviso'); return; }
        if (!radice.classList.contains('is-dati')) { radice.classList.add('is-dati'); pr.textContent = testoConferma(); mostraBonifico(); { const ca = radice.closest('.cal-pop__carta'); if (ca && ca.scrollHeight > ca.clientHeight + 1) adatta(true); } setTimeout(() => q('[data-cal-dati] [name="nome"]').focus(), 50); return; }
        invia(pr); return;
      }
      if (e.target.closest('[data-cal-torna-coccole]')) { esciDati(); return; }
    });
    q('[data-cal-prima]').addEventListener('click', () => { primoMese = D(primoMese.getUTCFullYear(), primoMese.getUTCMonth() - 1, 1); disegnaMesi(); });
    q('[data-cal-dopo]').addEventListener('click', () => { primoMese = D(primoMese.getUTCFullYear(), primoMese.getUTCMonth() + 1, 1); disegnaMesi(); });
    q('[data-cal-azzera]').addEventListener('click', () => { inizio = fine = null; disegnaMesi(); disegnaRiepilogo(); });
    /* su telefono: prima le date, poi il riepilogo con le coccole (due schermate, niente scroll) */
    q('[data-cal-avanti]').addEventListener('click', () => { if (q('[data-cal-avanti]').getAttribute('aria-disabled') === 'true') return; radice.classList.add('is-riepilogo'); });
    q('[data-cal-indietro]').addEventListener('click', () => { radice.classList.remove('is-riepilogo'); });
    window.addEventListener('resize', () => adatta());
    q('[data-cal-dati]').addEventListener('input', () => { q('[data-cal-errore]').hidden = true; });
    q('[data-cal-dati]').estero?.addEventListener('change', estero);
    q('.calendario__extra').addEventListener('change', (e) => { const c = e.target; if (c.checked) extra.add(c.value); else extra.delete(c.value); disegnaRiepilogo(); });
    window.matchMedia('(max-width: 860px)').addEventListener('change', disegnaMesi);
    /* i bottoni "Prenota la Skyroom / la Starsbox" nelle schede portano qui con il nido già scelto */
    disegnaMesi(); disegnaRiepilogo();
    radice.classList.add('is-pronto'); adatta();
  }

  /* pagamento con carta (acceso da Federica nel database): si paga subito la prima notte su Stripe */
  const conCarta = () => !!(DATI && !DATI.esempio && DATI.regole?.pagamento_carta && window.NIDO_DB);
  const testoConferma = () => conCarta() && inizio ? `Paga la prima notte · ${prezzoNotte(inizio)} €` : 'Conferma la prenotazione';
  const RITORNO = 'nido:pagamento';
  const funzione = (azione, corpo) => fetch(`${window.NIDO_DB.url}/functions/v1/pagamenti/${azione}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: window.NIDO_DB.chiave }, body: JSON.stringify(corpo) }).then((r) => r.json());
  /* la riga del bonifico c'è sempre nel modulo quando si paga con carta (così la finestra la misura subito) */
  const mostraBonifico = () => { radice.classList.toggle('con-carta', conCarta()); };
  const esciDati = () => { radice.classList.remove('is-dati'); const b = q('[data-cal-prenota]'); if (b) b.textContent = 'Prenota'; const er = q('[data-cal-errore]'); if (er) er.hidden = true; };
  const MESSAGGI = {
    DATE_OCCUPATE: 'Una di queste notti non è più libera: scegli altre date.',
    TROPPE_RICHIESTE: 'Hai già alcune richieste in attesa: Federica ti risponde a breve. Per altro scrivile su WhatsApp.',
    FUORI_STAGIONE: 'Una delle notti è fuori stagione: il Nido è aperto dal 1° marzo al 31 ottobre.',
    NOTTI_MINIME: 'Il soggiorno è troppo corto per queste date.',
    TROPPO_TARDI: 'Per queste date è troppo tardi per prenotare online: scrivi a Federica.',
    TROPPO_PRESTO: 'Queste date non sono ancora prenotabili.',
    DATI_MANCANTI: 'Controlla nome ed email.',
    DATI_FATTURA: 'Controlla i dati per la fattura: indirizzo, CAP, città e provincia.',
    CODICE_FISCALE: 'Il codice fiscale non sembra corretto: controllalo.',
    NIDO_NON_DISPONIBILE: 'Questo nido non è prenotabile.'
  };
  /* ── dati per la fattura (obbligatori): chi risiede all'estero mette il paese al posto di CAP, provincia e codice fiscale ── */
  const CF_DISPARI = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
  function cfValido(cf) {
    if (!/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(cf)) return false;
    let somma = 0;
    for (let i = 0; i < 15; i++) {
      const ch = cf[i], v = /[0-9]/.test(ch) ? Number(ch) : ch.charCodeAt(0) - 65;
      somma += i % 2 === 0 ? CF_DISPARI[v] : v;
    }
    return String.fromCharCode(65 + (somma % 26)) === cf[15];
  }
  function estero() {
    const f = q('[data-cal-dati]'); if (!f) return;
    const fuori = f.estero.checked;
    radice.querySelectorAll('[data-fatt-it]').forEach((el) => { el.hidden = fuori; });
    radice.querySelectorAll('[data-fatt-estero]').forEach((el) => { el.hidden = !fuori; });
    adatta();
  }
  function datiFattura(f) {
    const v = (n) => f[n].value.trim(), fuori = f.estero.checked;
    const d = { indirizzo: v('indirizzo'), citta: v('citta') };
    if (!d.indirizzo) return 'Scrivi l’indirizzo di residenza: serve per la fattura.';
    if (fuori) {
      d.paese = v('paese'); if (v('cap')) d.cap = v('cap');
      if (!d.citta) return 'Scrivi la città di residenza.';
      if (!d.paese || /^(italia|italy|it)$/i.test(d.paese)) return 'Scrivi il paese di residenza (se vivi in Italia togli la spunta “Risiedo all’estero”).';
      return d;
    }
    d.cap = v('cap'); d.provincia = v('provincia').toUpperCase(); d.codice_fiscale = v('codice_fiscale').toUpperCase().replace(/\s/g, '');
    if (!/^\d{5}$/.test(d.cap)) return 'Controlla il CAP: sono 5 cifre.';
    if (!d.citta) return 'Scrivi la città di residenza.';
    if (!/^[A-Z]{2}$/.test(d.provincia)) return 'Scrivi la sigla della provincia, per esempio BI.';
    if (!cfValido(d.codice_fiscale)) return 'Il codice fiscale non sembra corretto: controllalo.';
    return d;
  }
  /* ── prenotazione dal sito: salvata nel database del Nido, confermata subito (le date si bloccano) ── */
  async function invia(bottone) {
    const f = q('[data-cal-dati]'), er = q('[data-cal-errore]');
    const errore = (t) => { er.textContent = t; er.hidden = false; };
    const nome = f.nome.value.trim(), email = f.email.value.trim(), tel = f.telefono.value.trim();
    if (!nome) return errore('Scrivi nome e cognome.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return errore('Controlla l’email: serve per mandarti la conferma.');
    if (tel.replace(/\D/g, '').length < 6) return errore('Scrivi un numero di telefono, serve a Federica per contattarti.');
    const fattura = datiFattura(f);
    if (typeof fattura === 'string') return errore(fattura);
    if (!f.condizioni.checked) return errore('Per prenotare devi accettare le condizioni.');
    er.hidden = true;
    if (!window.NIDO_DB || DATI.esempio) { prenota(null); return; }   /* senza database resta la simulazione */
    bottone.setAttribute('aria-disabled', 'true'); const testo = bottone.textContent; bottone.textContent = 'Un attimo…';
    try {
      const { url, chiave } = window.NIDO_DB;
      const r = await fetch(`${url}/rest/v1/rpc/prenota`, { method: 'POST', headers: { apikey: chiave, Authorization: `Bearer ${chiave}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_nido: nido, p_arrivo: iso(inizio), p_partenza: iso(fine), p_nome: nome, p_email: email, p_telefono: tel, p_persone: 2, p_extra: [...extra],
          p_note: f.note.value.trim() || null, p_fattura: fattura }) });
      const d = await r.json();
      if (!r.ok) {
        errore(MESSAGGI[d.message] || 'Non è stato possibile prenotare. Riprova o scrivi a Federica.');
        if (d.message === 'DATE_OCCUPATE') window.NIDO_DB.disponibilita().then((nuovi) => { DATI.nidi = nuovi.nidi; disegnaMesi(); }).catch(() => {});
        return;
      }
      if (d.stato === 'in_attesa_pagamento') {
        bottone.textContent = 'Ti porto al pagamento…';
        const pg = await funzione('checkout', { codice: d.codice, email }).catch(() => ({}));
        if (!pg.url) {
          funzione('annulla', { codice: d.codice, email }).catch(() => {});
          errore('Il pagamento con carta ora non risponde: riprova tra poco, oppure scrivi a Federica per il bonifico.');
          return;
        }
        try { sessionStorage.setItem(RITORNO, JSON.stringify({ d, email, nome, tel, note: f.note.value, fattura, estero: f.estero.checked, nido, inizio: iso(inizio), fine: iso(fine), extra: [...extra], ultimo })); } catch (e) { /* niente */ }
        location.href = pg.url; return;
      }
      prenota(d);
      /* le notti appena prese diventano subito occupate nel calendario */
      for (let x = inizio; x < fine; x = piu(x, 1)) DATI.nidi[nido].occupate.push(iso(x));
    } catch (e) { errore('Connessione non riuscita: riprova tra un attimo.'); }
    finally { bottone.setAttribute('aria-disabled', 'false'); bottone.textContent = testo; }
  }

  /* ── la conferma: animazione con il biglietto della prenotazione ── un'animazione di conferma. Qui arriverà la chiamata al gestionale e il pagamento ── */
  function prenota(vera) {
    const box = document.querySelector('[data-cal-fatto]'); if (!box) return;
    const nd = DATI.nidi[nido];
    /* numero di prenotazione (per ora inventato; poi lo darà il gestionale): iniziale del nido, data di arrivo e 3 cifre */
    const codice = vera?.codice || `${nd.nome.slice(0, 2).toUpperCase()}-${iso(inizio).slice(2).replace(/-/g, '')}-${String(Math.floor(100 + Math.random() * 900))}`;
    const totale = vera ? Number(vera.totale) : ultimo.totale;
    const nota = box.querySelector('[data-cal-fatto-nota]');
    if (nota) { nota.hidden = !!vera; nota.textContent = 'Anteprima: questa è una simulazione, nessuna prenotazione è stata registrata.'; }
    const testoPag = box.querySelector('.cal-fatto__nota');
    if (testoPag) { testoPag.dataset.orig ??= testoPag.textContent;
      testoPag.textContent = vera?.pagato ? `Hai pagato la prima notte, ${vera.pagato} €: ti arriva la ricevuta per email. Il resto si salda al check-in.` : testoPag.dataset.orig; }
    const scelti = DATI.extra.filter((e) => extra.has(e.id));
    /* il riepilogo come un biglietto: il nido con la sua foto, poi arrivo, partenza e totale */
    const giorno = (d) => `<b>${d.getUTCDate()} ${MESI[d.getUTCMonth()]}</b><small>${GIORNI_LUNGHI[d.getUTCDay()]}</small>`;
    box.querySelector('[data-cal-fatto-dettagli]').innerHTML = `
      <div class="cf-biglietto__nido">${nd.foto ? `<img src="${nd.foto}" alt="">` : ''}<div><span>${nd.sottotitolo}</span><strong>${nd.nome}</strong></div></div>
      <div class="cf-biglietto__righe">
        <div><span>Arrivo</span>${giorno(inizio)}</div>
        <div><span>Partenza</span>${giorno(fine)}</div>
        <div><span>${ultimo.n} ${ultimo.n === 1 ? 'notte' : 'notti'}</span><b>${totale} €</b><small>totale</small></div>
      </div>
      <div class="cf-biglietto__piede">
        <div class="cf-biglietto__codice"><span>N° prenotazione</span><b>${codice}</b></div>
        <div class="cf-biglietto__extra"><span>Coccole</span>${scelti.length ? scelti.map((e) => `<i>${e.nome} <em>${e.prezzo} €</em></i>`).join('') : '<i class="is-nessuna">Nessun extra</i>'}</div>
      </div>`;
    const cielo = box.querySelector('.cal-fatto__cielo');
    cielo.innerHTML = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2 + Math.random() * .3, r = 110 + Math.random() * 200;
      const foglia = i % 3 === 0;
      return `<i class="${foglia ? 'cf-foglia' : 'cf-stella'}" style="--x:${(Math.cos(a) * r).toFixed(0)}px;--y:${(Math.sin(a) * r * .75 - 40).toFixed(0)}px;--r:${(Math.random() * 360).toFixed(0)}deg;--d:${(.9 + Math.random() * .5).toFixed(2)}s;--s:${(.6 + Math.random() * .8).toFixed(2)}"></i>`;
    }).join('');
    box.hidden = false; box.classList.remove('is-via');
    /* anche la conferma sta tutta in una schermata: se serve si rimpicciolisce (misurata senza animazioni) */
    const parti = [box.querySelector('.cal-fatto__bollino'), box.querySelector('.cal-fatto__testo')];
    parti.forEach((el) => { el.style.zoom = ''; });
    const cs = getComputedStyle(box), libero = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const alto = parti.reduce((t, el) => t + el.getBoundingClientRect().height, 0) + 12;
    if (alto > libero) parti.forEach((el) => { el.style.zoom = String(Math.max(.6, Math.floor(libero / alto * 1000) / 1000)); });
    void box.offsetWidth; box.classList.add('is-via');
    setTimeout(() => box.querySelector('[data-cal-chiudi]')?.focus({ preventScroll: true }), 2900);
  }
  function azzeraFatto() {
    const box = document.querySelector('[data-cal-fatto]'); if (!box || box.hidden) return;
    box.hidden = true; box.classList.remove('is-via');
    inizio = fine = null; extra.clear(); qa('.calendario__extra input').forEach((c) => { c.checked = false; });
    esciDati(); q('[data-cal-dati]').reset();
    radice.classList.remove('is-riepilogo'); disegnaMesi(); disegnaRiepilogo();
  }

  /* la finestra non scorre mai: se lo schermo è basso il contenuto si rimpicciolisce.
     La misura si fa solo all'apertura e quando cambia lo schermo, sul caso più alto (date e riepilogo),
     così le scritte restano sempre della stessa grandezza mentre si usa il calendario */
  let zoomFissato = null;
  function adatta(forza) {
    const carta = radice.closest('.cal-pop__carta'); if (!carta || carta.closest('[hidden]')) return;
    const chiave = innerWidth + 'x' + innerHeight;
    if (!forza && zoomFissato === chiave) return;
    zoomFissato = chiave;
    /* la finestra entra con un piccolo rimpicciolimento: la misura si corregge per quello */
    const altezza = () => radice.getBoundingClientRect().height * (carta.offsetWidth / (carta.getBoundingClientRect().width || carta.offsetWidth));
    radice.style.zoom = '';
    const cs = getComputedStyle(carta.parentElement), cc = getComputedStyle(carta);
    /* lo spazio vero: la finestra meno i suoi margini e meno i bordi interni della carta */
    const disponibile = carta.parentElement.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(cc.paddingTop) - parseFloat(cc.paddingBottom) - parseFloat(cc.borderTopWidth) - parseFloat(cc.borderBottomWidth);
    const eraRiepilogo = radice.classList.contains('is-riepilogo');
    radice.classList.remove('is-riepilogo'); const h1 = altezza();
    radice.classList.add('is-riepilogo'); const h2 = altezza();
    const eraDati = radice.classList.contains('is-dati'); radice.classList.add('is-dati'); const h3 = altezza(); radice.classList.toggle('is-dati', eraDati);
    radice.classList.toggle('is-riepilogo', eraRiepilogo);
    const serve = Math.max(h1, h2, h3);
    if (serve <= disponibile + 1) return;
    /* con lo zoom il testo può andare a capo in modo diverso: si riprova finché ci sta tutto */
    let z = Math.floor(disponibile / serve * 1000) / 1000;
    for (let k = 0; k < 8; k++) {
      radice.style.zoom = String(Math.max(.6, z));
      radice.classList.remove('is-riepilogo'); const a1 = altezza();
      radice.classList.add('is-riepilogo'); const a2 = altezza(); radice.classList.add('is-dati'); const a3 = altezza(); radice.classList.toggle('is-dati', eraDati);
      radice.classList.toggle('is-riepilogo', eraRiepilogo);
      const h = Math.max(a1, a2, a3);
      if (h <= disponibile + 1 || z <= .6) break;
      z = Math.floor(z * disponibile / h * 1000) / 1000 - .005;
    }
  }

  /* ── la finestra: tutti i bottoni "Prenota" la aprono al centro, con il nido già scelto se il bottone lo dice ── */
  const pop = document.getElementById('calPop');
  let origine = null, aperta = false;
  const apri = (idNido) => {
    if (!pop) return;
    if (idNido) { if (DATI) scegliNido(idNido); else nido = idNido; }
    radice.classList.remove('is-riepilogo');
    if (aperta) return; aperta = true;
    origine = document.activeElement;
    pop.hidden = false; document.documentElement.classList.add('is-calendario');
    window.nidoLenis?.stop();
    adatta(); requestAnimationFrame(() => pop.classList.add('is-aperta'));
    setTimeout(() => pop.querySelector('.cal-pop__chiudi')?.focus({ preventScroll: true }), 60);
  };
  const chiudi = () => {
    if (!aperta) return; aperta = false;
    pop.classList.remove('is-aperta'); document.documentElement.classList.remove('is-calendario');
    setTimeout(() => { if (!aperta) { pop.hidden = true; azzeraFatto(); } }, 420);
    window.nidoLenis?.start();
    origine?.focus?.({ preventScroll: true });
  };
  if (pop) {
    /* in fase di cattura: così il salto alla sezione (in main.js) non parte */
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href="#prenota"], a[href="#calendario"], [data-prenota-nido]');
      if (!a || a.hasAttribute('data-no-cal') || a.hasAttribute('data-cal-invia') || pop.contains(a)) return;
      e.preventDefault(); e.stopPropagation();
      /* se il clic viene dal menu, il menu si chiude prima */
      if (document.documentElement.classList.contains('is-menu')) document.getElementById('menuBottone')?.click();
      apri(a.dataset.prenotaNido);
    }, true);
    pop.addEventListener('click', (e) => { if (e.target.closest('[data-cal-chiudi]')) chiudi(); });
    window.addEventListener('keydown', (e) => {
      if (!aperta) return;
      if (e.key === 'Escape') { chiudi(); return; }
      if (e.key === 'Tab') {   /* il fuoco resta dentro la finestra */
        const f = [...pop.querySelectorAll('button:not([disabled]), a[href], input')].filter((x) => x.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    if (location.hash === '#calendario') setTimeout(() => apri(), 600);
  }

  /* ritorno da Stripe: ?pagato=CODICE (pagamento riuscito) oppure ?pagamento=annullato (l'ospite è tornato indietro) */
  function ritornoPagamento() {
    const u = new URLSearchParams(location.search), pagato = u.get('pagato'), annullato = u.get('pagamento') === 'annullato';
    if (!pagato && !annullato) return;
    let s = null; try { s = JSON.parse(sessionStorage.getItem(RITORNO) || 'null'); sessionStorage.removeItem(RITORNO); } catch (e) { /* niente */ }
    history.replaceState(null, '', location.pathname + '#prenota');
    const codice = pagato || u.get('codice');
    if (!s || s.d?.codice !== codice) { if (pagato) { apri(); } return; }
    nido = DATI.nidi[s.nido] ? s.nido : nido; inizio = daIso(s.inizio); fine = daIso(s.fine); extra = new Set(s.extra); ultimo = s.ultimo;
    qa('.calendario__extra input').forEach((c) => { c.checked = extra.has(c.value); });
    scegliNido(nido); inizio = daIso(s.inizio); fine = daIso(s.fine); primoMese = D(inizio.getUTCFullYear(), inizio.getUTCMonth(), 1);
    disegnaMesi(); disegnaRiepilogo();
    if (pagato) {
      for (let x = inizio; x < fine; x = piu(x, 1)) DATI.nidi[nido].occupate.push(iso(x));
      apri(); setTimeout(() => prenota({ ...s.d, pagato: s.d.acconto }), 450);
    } else {
      apri(); radice.classList.add('is-riepilogo', 'is-dati'); mostraBonifico();
      const pr = q('[data-cal-prenota]'); if (pr) pr.textContent = testoConferma();
      const f = q('[data-cal-dati]'); if (f) { f.nome.value = s.nome || ''; f.email.value = s.email || ''; f.telefono.value = s.tel || ''; f.note.value = s.note || '';
        const ft = s.fattura || {}; ['indirizzo', 'cap', 'citta', 'provincia', 'codice_fiscale', 'paese'].forEach((n) => { if (f[n]) f[n].value = ft[n] || ''; });
        f.estero.checked = !!s.estero; estero(); }
      /* le notti tenute durante il pagamento si liberano, poi si rilegge la disponibilità */
      funzione('annulla', { codice, email: s.email }).catch(() => {})
        .then(() => window.NIDO_DB.disponibilita()).then((nuovi) => { DATI.nidi = nuovi.nidi; disegnaMesi(); disegnaRiepilogo(); }).catch(() => {});
      const er = q('[data-cal-errore]'); if (er) { er.textContent = 'Il pagamento non è stato completato e le date non sono state prenotate. Puoi riprovare.'; er.hidden = false; }
    }
  }

  /* per il futuro: il gestionale potrà aggiornare il calendario senza ricaricare la pagina */
  window.NidoCalendario = { aggiorna: (d) => { DATI = d; costruisci(); }, scegliNido, apri, chiudi };

  /* anteprima del Nido 3 rivelato (?nido3=svelato): compare anche nel calendario */
  const conNido3 = (d) => { if (/[?&]nido3=svelato/.test(location.search) && !d.nidi.nido3) d.nidi.nido3 = { nome: 'Moonbox', sottotitolo: 'Nido 3', foto: 'img/nidi-dall-alto.webp', occupate: [] }; return d; };
  /* disponibilità vera dal database del Nido; se non risponde, si usa il file di esempio e lo si dice */
  const dalFile = () => fetch(CONFIG.fonte, { cache: 'no-cache' }).then((r) => r.json());
  (window.NIDO_DB ? window.NIDO_DB.disponibilita().catch(dalFile) : dalFile())
    .then((d) => {
      DATI = conNido3(d); costruisci(); mostraBonifico(); zoomFissato = null;
      ritornoPagamento();
      /* i prezzi scritti nelle schede dei nidi (110 / 130) vengono dal database: se Federica li cambia, cambiano anche lì */
      if (!d.esempio && d.prezzi) document.querySelectorAll('.nido__prezzi').forEach((box) => {
        const n = box.querySelectorAll('[data-conta]'), v = [d.prezzi.feriale, d.prezzi.weekend];
        n.forEach((el, k) => { if (v[k] == null) return; const prima = el.dataset.conta; el.dataset.conta = v[k]; if (el.textContent.trim() === prima) el.textContent = v[k]; });
      });
      const pv = document.querySelector('#voucher .biglietto__prezzo');
      if (pv && !d.esempio && d.voucher?.prezzo) pv.textContent = d.voucher.prezzo + '\u00a0€';
    })
    .catch(() => { radice.classList.add('is-errore'); });
})();
