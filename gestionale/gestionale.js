/* Gestionale del Nido tra gli Ulivi — ANTEPRIMA DIMOSTRATIVA.
   Legge testi, foto, prezzi e domande dal sito vero (../index.html e ../dati/disponibilita.json)
   e permette di modificarli con l'anteprima accanto. Le modifiche restano in questa pagina:
   il sito non cambia. Quando sarà collegato al dominio vero, "Salva" scriverà sul server. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const GIORNI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const CREDENZIALI = { utente: 'federica', password: 'ulivi2027' };   /* solo per la demo: sul server vero l'accesso sarà protetto */
  const CHIAVE_TOUR = 'nidoGestionale:tutorialVisto', CHIAVE_DENTRO = 'nidoGestionale:dentro';

  /* ── stato ── */
  let SITO = null, SITO_ORIG = null, CONT = {}, DATI = null;            /* documento del sito (letto una volta) e dati del calendario */
  const modifiche = new Map();             /* chiave → descrizione: quante cose sono da salvare */
  let pagina = 'panoramica';
  /* VERO = collegato al database del Nido con un account vero; altrimenti è la versione dimostrativa */
  let VERO = false, sb = null, UTENTE = null, CONFLITTI = [], LETTURE = [];
  const db = () => (sb ||= window.supabase.createClient(window.NIDO_DB.url, window.NIDO_DB.chiave));

  const avviso = (testo) => {
    const a = $('#avviso'); a.textContent = testo; a.classList.remove('is-via'); void a.offsetWidth; a.classList.add('is-via');
    clearTimeout(avviso.t); avviso.t = setTimeout(() => a.classList.remove('is-via'), 3200);
  };
  const segna = (chiave, descr) => { modifiche.set(chiave, descr); aggiornaBarra(); };
  function aggiornaBarra() {
    const n = modifiche.size;
    $('#salva').disabled = !n; $('#annulla').hidden = !n;
    const c = $('#contaModifiche'); c.hidden = !n; c.textContent = n === 1 ? '1 modifica da salvare' : `${n} modifiche da salvare`;
  }
  let salvaPagina = null;   /* nelle pagine collegate al database: salva davvero */
  $('#salva').addEventListener('click', async () => {
    const n = modifiche.size, b = $('#salva');
    if (VERO && salvaPagina) {
      b.disabled = true; b.textContent = 'Salvataggio…';
      try { await salvaPagina(); }
      catch (err) { avviso('Non salvato: ' + (err?.message || 'errore di connessione')); b.textContent = 'Salva modifiche'; aggiornaBarra(); return; }
      b.textContent = 'Salva modifiche'; modifiche.clear(); aggiornaBarra();
      avviso('Salvato: il sito è già aggiornato'); vai(pagina, true); return;
    }
    modifiche.clear(); aggiornaBarra();
    avviso(`Salvato! ${n === 1 ? '1 modifica' : n + ' modifiche'} · anteprima: il sito vero non cambia`);
  });
  $('#annulla').addEventListener('click', () => { modifiche.clear(); aggiornaBarra(); vai(pagina, true); avviso('Modifiche annullate'); });
  window.addEventListener('beforeunload', (e) => { if (modifiche.size) { e.preventDefault(); e.returnValue = ''; } });

  /* ── accesso ── */
  const form = $('#accessoForm');
  $('.mostra', form).addEventListener('click', (e) => {
    const i = $('input[name="password"]', form), vis = i.type === 'password';
    i.type = vis ? 'text' : 'password'; e.currentTarget.textContent = vis ? 'Nascondi' : 'Mostra';
  });
  const sbagliato = (testo) => { const er = $('#accessoErrore'); er.classList.remove('is-ok'); er.textContent = testo || 'Email o password non corrette.'; er.hidden = false; form.classList.remove('is-errore'); void form.offsetWidth; form.classList.add('is-errore'); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = form.utente.value.trim().toLowerCase(), p = form.password.value, b = $('button[type="submit"]', form);
    /* la versione dimostrativa è stata tolta: si entra solo con l'account vero (email e password) */
    if (u === CREDENZIALI.utente) { sbagliato('Scrivi la tua email, non "federica": quello era l’accesso di prova, che non esiste più.'); return; }
    if (!u.includes('@') || !window.supabase || !window.NIDO_DB) { sbagliato(); return; }
    b.disabled = true; b.textContent = 'Accesso in corso…';
    try {
      const { data, error } = await db().auth.signInWithPassword({ email: u, password: p });
      if (error) { sbagliato(); return; }
      const { data: am } = await db().from('amministratori').select('user_id').eq('user_id', data.user.id);
      if (!am?.length) { await db().auth.signOut(); sbagliato('Questo account non può usare il gestionale.'); return; }
      sessionStorage.setItem(CHIAVE_DENTRO, 'vero'); VERO = true; UTENTE = data.user; entra();
    } catch (err) { sbagliato('Connessione non riuscita: riprova tra poco.'); }
    finally { b.disabled = false; b.textContent = 'Entra'; }
  });
  $('#esci').addEventListener('click', () => {
    if (modifiche.size && !confirm('Ci sono modifiche non salvate. Uscire lo stesso?')) return;
    modifiche.clear(); sessionStorage.removeItem(CHIAVE_DENTRO);
    const fuori = () => { location.hash = ''; location.reload(); };
    if (VERO) db().auth.signOut().finally(fuori); else fuori();
  });

  async function entra() {
    $('#accesso').hidden = true; $('#app').hidden = false;
    if (!SITO) {
      $('#contenuto').innerHTML = '<p class="carica">Sto leggendo il sito…</p>';
      const html = await fetch('../index.html', { cache: 'no-cache' }).then((r) => r.text());
      SITO = new DOMParser().parseFromString(html, 'text/html');
      SITO_ORIG = new DOMParser().parseFromString(html, 'text/html');
      CONT = (await window.NidoContenuti.leggi(5000)) || {};
      window.NidoContenuti.applica(SITO, CONT);
      if (VERO) { try { await caricaVeri(); } catch (err) { $('#contenuto').innerHTML = '<p class="carica">Non riesco a leggere il database: controlla la connessione e ricarica la pagina.</p>'; return; } }
      else { DATI = await fetch('../dati/disponibilita.json', { cache: 'no-cache' }).then((r) => r.json()); preparaPrenotazioni(); }
    }
    document.body.classList.toggle('is-vero', VERO);
    $('.avviso-demo').textContent = VERO
      ? 'Collegato al database del Nido: quello che salvi qui cambia subito il sito vero.'
      : 'Anteprima dimostrativa: puoi provare tutto, ma le modifiche non cambiano il sito vero.';
    if (VERO && UTENTE?.user_metadata?.cambia_password) setTimeout(chiediPassword, 600);
    vai((location.hash || '#panoramica').slice(1));
    if (!localStorage.getItem(CHIAVE_TOUR)) setTimeout(() => tour.apri(), 500);
  }
  if (/type=(recovery|invite|signup|magiclink)/.test(location.hash)) { /* gestito più sotto */ }
  else if (sessionStorage.getItem(CHIAVE_DENTRO) === 'vero' && window.supabase && window.NIDO_DB) {
    db().auth.getSession().then(({ data }) => { if (data.session) { VERO = true; UTENTE = data.session.user; entra(); } else sessionStorage.removeItem(CHIAVE_DENTRO); });
  } else sessionStorage.removeItem(CHIAVE_DENTRO);   /* niente più sessioni dimostrative rimaste aperte */

  /* password dimenticata o primo accesso: arriva un'email con un link che riporta qui */
  $('#dimenticata').addEventListener('click', async () => {
    const email = form.utente.value.trim().toLowerCase();
    if (!email.includes('@')) { sbagliato('Scrivi la tua email qui sopra, poi premi di nuovo “Password dimenticata”.'); form.utente.focus(); return; }
    const er = $('#accessoErrore');
    let errore = null;
    try { ({ error: errore } = await db().auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); } catch (e) { errore = e; }
    if (errore && (errore.status === 429 || /rate limit/i.test(errore.message || ''))) { sbagliato('Troppe email inviate nell’ultima ora: riprova tra un’ora. Il link che ti è arrivato prima, se è l’ultimo, è ancora valido.'); return; }
    er.hidden = false; er.classList.add('is-ok');
    er.textContent = 'Se l’email è del gestionale, tra poco ti arriva un messaggio con il link per scegliere la password. Controlla anche lo spam.';
  });
  /* arrivo dal link dell'email (invito o recupero): si sceglie la password e si entra */
  const daLinkEmail = /type=(recovery|invite|signup|magiclink)/.test(location.hash);
  const chiediNuovaPassword = (invito) => {
    form.hidden = true; $('#dimenticata').hidden = true; 
    const f = $('#nuovaPassForm'); f.hidden = false;
    $('#nuovaPassTesto').textContent = invito ? 'Benvenuta! Scegli la tua password per il gestionale del Nido: almeno 10 caratteri.' : 'Scegli la tua nuova password: almeno 10 caratteri.';
    f.p1.focus();
  };
  $('#nuovaPassForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, er = $('#nuovaPassErrore'), b = $('button[type="submit"]', f);
    const mostra = (t) => { er.textContent = t; er.hidden = false; };
    if (f.p1.value.length < 10) return mostra('La password deve avere almeno 10 caratteri.');
    if (f.p1.value !== f.p2.value) return mostra('Le due password non coincidono.');
    b.disabled = true; b.textContent = 'Salvataggio…';
    const { data, error } = await db().auth.updateUser({ password: f.p1.value, data: { cambia_password: false } });
    if (error) { b.disabled = false; b.textContent = 'Salva ed entra'; return mostra(/expired|invalid|session/i.test(error.message) ? 'Il link è scaduto: torna indietro e chiedi un nuovo link con “Password dimenticata”.' : 'Non salvata: ' + error.message); }
    const { data: am } = await db().from('amministratori').select('user_id').eq('user_id', data.user.id);
    if (!am?.length) { await db().auth.signOut(); return mostra('Password salvata, ma questo account non può usare il gestionale.'); }
    history.replaceState(null, '', location.pathname);
    sessionStorage.setItem(CHIAVE_DENTRO, 'vero'); VERO = true; UTENTE = data.user; f.hidden = true; entra();
  });
  if (daLinkEmail && window.supabase && window.NIDO_DB) {
    const invito = /type=(invite|signup)/.test(location.hash);
    db().auth.onAuthStateChange((evento, sessione) => { if (sessione && (evento === 'PASSWORD_RECOVERY' || evento === 'SIGNED_IN' || evento === 'INITIAL_SESSION')) chiediNuovaPassword(invito); });
    if (/error_code=|error=/.test(location.hash)) { sbagliato('Il link non è più valido (dura un’ora): chiedine uno nuovo con “Password dimenticata”.'); history.replaceState(null, '', location.pathname); }
  }

  /* primo accesso con password provvisoria: se ne sceglie una propria */
  function chiediPassword() {
    finestra('Scegli la tua password', `<p class="tenue" style="margin:0">Stai usando una password provvisoria. Scegline una tua: almeno 10 caratteri.</p>
      <label>Nuova password<input type="password" name="p1" autocomplete="new-password" minlength="10" required></label>
      <label>Ripetila<input type="password" name="p2" autocomplete="new-password" minlength="10" required></label>`, (f) => {
      if (f.p1.value.length < 10) { avviso('La password deve avere almeno 10 caratteri'); return false; }
      if (f.p1.value !== f.p2.value) { avviso('Le due password non coincidono'); return false; }
      db().auth.updateUser({ password: f.p1.value, data: { cambia_password: false } }).then(({ error }) => avviso(error ? 'Password non cambiata: ' + error.message : 'Password cambiata'));
      return true;
    });
  }

  /* ── contenuti del sito (testi, foto, nidi, domande, recensioni, contatti): un salvataggio per chiave ── */
  async function salvaContenuto(chiave, valore) {
    const { error } = await db().from('contenuti').upsert({ chiave, valore, aggiornato: new Date().toISOString() });
    if (error) throw error;
    CONT[chiave] = valore;
    SITO = SITO_ORIG.cloneNode(true); window.NidoContenuti.applica(SITO, CONT);
  }
  const srcPulito = (u) => String(u || '').replace(/^\.\.\//, '');
  /* foto dal telefono o dal computer: rimpicciolita (al massimo 2400 pixel) e caricata nella cartella delle foto del sito */
  async function caricaFoto(file) {
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { src = await new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ko(new Error('formato della foto non letto')); im.src = URL.createObjectURL(file); }); }
    const W = src.width, H = src.height, k = Math.min(1, 2400 / Math.max(W, H));
    const cv = document.createElement('canvas'); cv.width = Math.round(W * k); cv.height = Math.round(H * k);
    cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height);
    let blob = await new Promise((ok) => cv.toBlob(ok, 'image/webp', 0.85));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.86));
    const est = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const nome = `sito/${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 10)}.${est}`;
    const { error } = await db().storage.from('foto').upload(nome, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (error) throw error;
    return db().storage.from('foto').getPublicUrl(nome).data.publicUrl;
  }

  /* ── dati veri dal database ── */
  /* dati per la fattura chiesti dal sito, in una riga: indirizzo, CAP città (prov.), paese, codice fiscale */
  const testoFattura = (f) => f && f.indirizzo ? 'Fattura: ' + [f.indirizzo, [f.cap, f.citta].filter(Boolean).join(' ') + (f.provincia ? ` (${f.provincia})` : ''), f.paese && f.paese !== 'Italia' ? f.paese : '', f.codice_fiscale ? 'CF ' + f.codice_fiscale : ''].filter(Boolean).join(', ') : '';
  const ETICHETTA_CANALE = { sito: 'Sito', telefono: 'Telefono', whatsapp: 'WhatsApp', email: 'Email', 'di persona': 'Di persona', airbnb: 'Airbnb', booking: 'Booking', gestionale: 'Gestionale' };
  const CANALE_DA = { Telefono: 'telefono', WhatsApp: 'whatsapp', Airbnb: 'airbnb', Booking: 'booking', 'Di persona': 'di persona' };
  const ETICHETTA_STATO = { richiesta: 'Richiesta', confermata: 'Confermata', da_confermare: 'Da confermare', in_attesa_pagamento: 'Attende il pagamento', annullata: 'Annullata' };
  async function caricaVeri() {
    const c = db();
    const [nidi, imp, extra, pren, conf, cal] = await Promise.all([
      c.from('nidi').select('*').order('ordine'), c.from('impostazioni').select('*'), c.from('extra').select('*').order('ordine'),
      c.from('prenotazioni').select('*').neq('stato', 'annullata').order('arrivo'), c.from('conflitti').select('*').eq('risolto', false),
      c.from('calendari_esterni').select('nido_id, canale, ultima_lettura, ultimo_esito')
    ]);
    for (const r of [nidi, imp, extra, pren, conf, cal]) if (r.error) throw r.error;
    const I = Object.fromEntries(imp.data.map((x) => [x.chiave, x.valore]));
    DATI = { esempio: false, prezzi: I.prezzi, stagione: I.stagione, regole: I.regole, voucher: I.voucher,
      extra: extra.data.filter((x) => x.attivo).map((x) => ({ id: x.id, nome: x.nome, prezzo: Number(x.prezzo) })),
      nidi: Object.fromEntries(nidi.data.filter((n) => n.visibile).map((n) => [n.id, { nome: n.nome, sottotitolo: n.sottotitolo, foto: n.foto, occupate: [] }])) };
    Object.keys(DATI.nidi).forEach((id) => { if (!chiuse[id]) chiuse[id] = new Set(); chiuse[id].clear(); });
    CHIUSURE = new Map();
    PRENOTAZIONI = []; RICHIESTE = [];
    pren.data.filter((p) => DATI.nidi[p.nido_id]).forEach((p) => {
      /* le richieste dal sito non occupano il calendario: aspettano che Federica approvi la data */
      if (p.stato === 'richiesta') { if (p.partenza >= new Date().toISOString().slice(0, 10)) RICHIESTE.push(p); return; }
      if (p.tipo === 'chiusura') { for (let d = p.arrivo; d < p.partenza; d = piu(d, 1)) { chiuse[p.nido_id].add(d); CHIUSURE.set(p.nido_id + d, p); } return; }
      const link = (p.note || '').match(/https?:\/\/\S+/);
      PRENOTAZIONI.push({ id: p.id, codice: p.codice, nido: p.nido_id, ospiti: p.ospite_nome || (p.canale === 'airbnb' ? 'Ospite Airbnb' : p.canale === 'booking' ? 'Ospite Booking' : 'Ospiti'),
        arrivo: p.arrivo, partenza: p.partenza, notti: Math.round((D(p.partenza) - D(p.arrivo)) / 864e5), extra: (p.extra || []).map((x) => x.nome),
        totale: p.totale == null ? null : Number(p.totale), canale: ETICHETTA_CANALE[p.canale] || p.canale, stato: ETICHETTA_STATO[p.stato] || p.stato, statoVero: p.stato, tipo: p.tipo,
        link: link && link[0], telefono: p.telefono, email: p.email, nota: p.tipo === 'esterna' ? '' : (p.note || ''), fattura: testoFattura(p.fattura) });
    });
    CONFLITTI = conf.data; LETTURE = cal.data;
    if (!Object.keys(DATI.nidi).includes(calNido)) calNido = Object.keys(DATI.nidi)[0];
    const oggi = new Date().toISOString().slice(0, 7);
    calMese = PRENOTAZIONI.find((p) => p.partenza >= new Date().toISOString().slice(0, 10))?.arrivo.slice(0, 7) || oggi;
  }
  const erroreDb = (err) => err?.code === '23P01' ? 'Quelle notti sono già occupate: nessuna modifica salvata' : 'Non salvato: ' + (err?.message || 'errore di connessione');

  /* ── navigazione ── */
  const TITOLI = { panoramica: 'Panoramica', prenotazioni: 'Calendario e prenotazioni', pagine: 'Testi e foto del sito', nidi: 'I nidi', prezzi: 'Prezzi e coccole', domande: 'Domande frequenti', recensioni: 'Recensioni', foto: 'Libreria foto', impostazioni: 'Contatti e impostazioni' };
  window.addEventListener('hashchange', () => { if (SITO) vai(location.hash.slice(1)); });
  function vai(p, forza) {
    if (!TITOLI[p]) p = 'panoramica';
    if (p === pagina && !forza && $('#contenuto').dataset.p === p) return;
    pagina = p; $('#contenuto').dataset.p = p; salvaPagina = null;
    $$('#menu a').forEach((a) => a.classList.toggle('is-attiva', a.getAttribute('href') === '#' + p));
    $('#titoloPagina').textContent = TITOLI[p];
    $('#titoloOcchiello').textContent = p === 'panoramica' ? saluto() : 'Il Nido tra gli Ulivi';
    document.body.classList.remove('menu-aperto');
    /* un contenitore nuovo a ogni pagina: così i comandi della pagina di prima non restano attaccati (e non scattano due volte) */
    const vecchio = $('#contenuto'), c = vecchio.cloneNode(false); vecchio.replaceWith(c);
    c.innerHTML = PAGINE[p](); c.scrollTop = 0; window.scrollTo(0, 0);
    LEGA[p]?.(c);
    c.classList.remove('is-entra'); void c.offsetWidth; c.classList.add('is-entra');
  }
  const saluto = () => { const h = new Date().getHours(); return (h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera') + ' ' + (UTENTE?.user_metadata?.nome || 'Federica'); };
  $('#barraMenu').addEventListener('click', () => document.body.classList.toggle('menu-aperto'));
  /* toccando una voce del menu (anche quella della pagina in cui sei) il menu si chiude e si vede la pagina */
  $$('#menu a, .lato__logo').forEach((a) => a.addEventListener('click', () => { document.body.classList.remove('menu-aperto'); if (a.getAttribute('href') === location.hash) window.scrollTo({ top: 0, behavior: 'smooth' }); }));

  /* ── prenotazioni di esempio, ricavate dalle date occupate del calendario ── */
  const NOMI = ['Giulia e Marco', 'Sara e Luca', 'Elena e Davide', 'Chiara e Paolo', 'Marta e Andrea', 'Francesca e Simone', 'Alice e Matteo', 'Irene e Tommaso', 'Laura e Pietro', 'Anna e Giorgio', 'Valentina e Nicola', 'Silvia e Fabio', 'Martina e Riccardo', 'Federico e Camilla', 'Beatrice e Lorenzo', 'Giorgia e Stefano', 'Noemi e Alessio', 'Ilaria e Daniele'];
  const CANALI = ['Sito', 'Airbnb', 'Sito', 'Booking', 'Telefono', 'Sito'];
  let PRENOTAZIONI = [], RICHIESTE = [];
  const D = (s) => new Date(s + 'T12:00:00');
  const piu = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const breve = (s) => { const d = D(s); return `${GIORNI[d.getDay()]} ${d.getDate()} ${MESI[d.getMonth()].slice(0, 3)}`; };
  const prezzoNotte = (s) => { const d = D(s), g = d.getDay(), m = d.getMonth(); return g === 5 || g === 6 || g === 0 || m === 6 || m === 7 ? DATI.prezzi.weekend : DATI.prezzi.feriale; };
  function preparaPrenotazioni() {
    let k = 0;
    Object.entries(DATI.nidi).forEach(([id, n]) => {
      const date = [...n.occupate].sort(); let i = 0;
      while (i < date.length) {
        let j = i; while (j + 1 < date.length && piu(date[j], 1) === date[j + 1]) j++;
        const notti = j - i + 1, extra = k % 3 === 0 ? ['Vasca idromassaggio'] : k % 4 === 1 ? ['Aperitivo del Contadino'] : [];
        const tot = date.slice(i, j + 1).reduce((t, d) => t + prezzoNotte(d), 0) + (extra.includes('Vasca idromassaggio') ? 40 : 0) + (extra.includes('Aperitivo del Contadino') ? 40 : 0);
        PRENOTAZIONI.push({ codice: `${n.nome.slice(0, 2).toUpperCase()}-${date[i].slice(2).replace(/-/g, '')}-${String(100 + ((k * 37) % 900))}`, nido: id, ospiti: NOMI[k % NOMI.length], arrivo: date[i], partenza: piu(date[j], 1), notti, extra, totale: tot, canale: CANALI[k % CANALI.length], stato: k % 5 === 2 ? 'Da confermare' : 'Confermata' });
        k++; i = j + 1;
      }
    });
    PRENOTAZIONI.sort((a, b) => a.arrivo.localeCompare(b.arrivo));
  }

  /* ── utilità per i testi del sito: html ↔ testo semplice con *corsivo*, **grassetto** e [link](indirizzo) ── */
  const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'BR', 'SPAN', 'A', 'SMALL', 'SUP']);
  function aTesto(el) {
    let righe = false;
    const giro = (n) => {
      if (n.nodeType === 3) return n.textContent.replace(/\s+/g, ' ');
      if (n.nodeType !== 1) return '';
      const t = n.tagName, dentro = () => [...n.childNodes].map(giro).join('');
      if (t === 'BR') return '\n';
      if (t === 'SPAN' && n.classList.contains('riga')) { righe = true; return '\u0001' + dentro().trim(); }
      if (t === 'I' && n.parentElement?.classList.contains('riga')) return dentro();
      if (t === 'EM' || t === 'I') return '*' + dentro() + '*';
      if (t === 'B' || t === 'STRONG') return '**' + dentro() + '**';
      if (t === 'A' && el.tagName !== 'A') return `[${dentro()}](${n.getAttribute('href')})`;
      if (n.getAttribute('aria-hidden') === 'true') return '';
      return dentro();
    };
    let t = [...el.childNodes].map(giro).join('');
    if (righe) t = t.split('\u0001').map((x) => x.trim()).filter(Boolean).join('\n');
    return { testo: t.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').trim(), righe };
  }
  const { daTesto, sostituisci } = window.NidoContenuti;
  const nascosto = (el) => !!el.closest('[aria-hidden="true"], script, style, svg, template, noscript');
  function foglieTesto(radice) {
    const out = [];
    const giro = (el) => {
      if (nascosto(el) || el.tagName === 'SCRIPT') return;
      const testo = el.textContent.trim();
      if (!testo) return;
      const tutteInline = [...el.querySelectorAll('*')].every((d) => INLINE.has(d.tagName) || d.closest('svg'));
      const contenitore = /^(DIV|NAV|UL|OL|DL|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|ASIDE|FORM|MAIN)$/.test(el.tagName);
      if (tutteInline && (el.children.length === 0 || !contenitore) && (el.children.length === 0 || !INLINE.has(el.tagName) || el.tagName === 'A')) { out.push(el); return; }
      [...el.children].forEach(giro);
    };
    [...radice.children].forEach(giro);
    return out;
  }
  /* il percorso di un elemento dentro la sua sezione: serve per ritrovarlo nell'anteprima */
  function percorso(el, radice) {
    const p = []; let n = el;
    while (n && n !== radice) { const fr = [...n.parentElement.children].filter((x) => x.tagName === n.tagName); p.unshift(`${n.tagName.toLowerCase()}:nth-of-type(${fr.indexOf(n) + 1})`); n = n.parentElement; }
    return p.join(' > ');
  }
  function etichetta(el) {
    const t = el.tagName, c = el.className || '';
    if (/occhiello/.test(c)) return 'Scritta piccola sopra il titolo';
    if (t === 'H1' || t === 'H2') return 'Titolo';
    if (t === 'H3' || t === 'H4') return 'Sottotitolo';
    if (t === 'A' || t === 'BUTTON') return /bottone|btn/.test(c) || t === 'BUTTON' ? 'Bottone' : 'Collegamento';
    if (t === 'LI') return 'Voce dell’elenco';
    if (t === 'DT') return 'Etichetta';
    if (t === 'DD') return 'Informazione';
    if (t === 'BLOCKQUOTE') return 'Recensione';
    if (t === 'SMALL') return 'Nota';
    if (/prezzo/.test(c)) return 'Prezzo';
    return 'Testo';
  }

  const SEZIONI = [
    ['#hero', 'Copertina', 'La prima cosa che si vede: foto grande, titolo e bottoni.'],
    ['#federica', 'Chi ti accoglie', 'Le frasi che scorrono con la presentazione di Federica.'],
    ['#nidi', 'I tre nidi', 'Le schede di Skyroom, Starsbox e Nido 3.'],
    ['#magia', 'La magia del Nido', 'La sezione con i punti forti.'],
    ['#stelle', 'Le stelle', 'La notte con la costellazione e il testo sul tetto che si apre.'],
    ['#extra', 'Le coccole', 'Colazione, vasca, aperitivi e torta.'],
    ['#dintorni', 'Dintorni', 'Le cose da fare intorno al lago.'],
    ['#voucher', 'Voucher regalo', 'Il biglietto e il testo per regalare il Nido.'],
    ['#recensioni', 'Recensioni', 'Le parole degli ospiti.'],
    ['#domande', 'Domande frequenti', 'Le risposte alle domande più comuni.'],
    ['#prenota', 'Prenota e contatti', 'Dove siamo, orari, pagamento e contatti.'],
    ['#popup', 'Finestra di benvenuto', 'La finestrella che compare a chi entra nel sito.'],
    ['#menu', 'Menu del telefono', 'Le voci del menu che si apre su telefono.'],
    ['#piede', 'Piè di pagina', 'La parte in fondo a ogni pagina.']
  ];

  /* ── pagine ── */
  const PAGINE = {}, LEGA = {};

  /* PANORAMICA */
  PAGINE.panoramica = () => {
    const oggi = new Date().toISOString().slice(0, 10);
    const prossime = PRENOTAZIONI.filter((p) => p.partenza >= oggi).slice(0, 5);
    const notti = PRENOTAZIONI.reduce((t, p) => t + p.notti, 0), incasso = PRENOTAZIONI.reduce((t, p) => t + (p.totale || 0), 0);
    const daConf = VERO ? RICHIESTE.length + PRENOTAZIONI.filter((p) => ['in_attesa_pagamento', 'da_confermare'].includes(p.statoVero)).length : PRENOTAZIONI.filter((p) => p.stato === 'Da confermare').length;
    const ultima = LETTURE.map((l) => l.ultima_lettura).filter(Boolean).sort().pop();
    const fasciaVero = VERO ? `${CONFLITTI.length ? `<section class="riquadro riquadro--allerta"><h2>Attenzione: ${CONFLITTI.length === 1 ? 'una prenotazione' : CONFLITTI.length + ' prenotazioni'} da controllare</h2>${CONFLITTI.map((x) => `<p>${esc(DATI.nidi[x.nido_id]?.nome || x.nido_id)}: ${x.canale} ha una prenotazione dal ${breve(x.arrivo)} al ${breve(x.partenza)}, ma quelle notti risultano già prese sul sito.</p>`).join('')}</section>` : ''}
      <p class="sincro"><span class="sincro__punto"></span>Airbnb collegato${ultima ? ` · ultimo controllo ${new Date(ultima).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''} · si aggiorna da solo ogni 10 minuti</p>` : '';
    return `${fasciaVero}${VERO ? riquadroRichieste() : ''}
    <div class="griglia-num">
      <div class="num"><span>Prenotazioni in arrivo</span><b>${PRENOTAZIONI.filter((p) => p.arrivo >= oggi).length}</b><small>nella prossima stagione</small></div>
      <div class="num"><span>Notti prenotate</span><b>${notti}</b><small>Skyroom e Starsbox</small></div>
      <div class="num"><span>Incasso previsto</span><b>${incasso.toLocaleString('it-IT')} €</b><small>${VERO ? 'solo prenotazioni dal sito e a mano' : 'notti e coccole'}</small></div>
      <div class="num num--evidenza"><span>${VERO ? 'Da gestire' : 'Da confermare'}</span><b>${daConf}</b><small><a href="#prenotazioni">vai alle prenotazioni →</a></small></div>
    </div>
    <div class="due">
      <section class="riquadro">
        <div class="riquadro__testa"><h2>Prossimi arrivi</h2><a href="#prenotazioni">Tutte →</a></div>
        <ul class="arrivi">${prossime.map((p) => `<li><span class="arrivi__data"><b>${D(p.arrivo).getDate()}</b>${MESI[D(p.arrivo).getMonth()].slice(0, 3)}</span><span class="arrivi__chi"><b>${esc(p.ospiti)}</b>${DATI.nidi[p.nido].nome} · ${p.notti} ${p.notti === 1 ? 'notte' : 'notti'}${p.extra.length ? ' · ' + p.extra.join(', ') : ''}</span><span class="stato ${p.stato === 'Confermata' ? 'stato--ok' : 'stato--attesa'}">${p.stato}</span></li>`).join('')}</ul>
      </section>
      <section class="riquadro">
        <div class="riquadro__testa"><h2>Cose veloci</h2></div>
        <div class="veloci">
          <a href="#prenotazioni" class="veloce"><i><svg class="ic" aria-hidden="true"><use href="#ic-calendario"/></svg></i><b>Chiudi delle date</b><span>ferie, lavori, giorni pieni</span></a>
          <a href="#pagine" class="veloce" data-apri-sezione="#hero"><i><svg class="ic" aria-hidden="true"><use href="#ic-foto"/></svg></i><b>Cambia la foto di copertina</b><span>la prima foto del sito</span></a>
          <a href="#domande" class="veloce"><i><svg class="ic" aria-hidden="true"><use href="#ic-domanda"/></svg></i><b>Aggiungi una domanda</b><span>nelle domande frequenti</span></a>
          <a href="#prezzi" class="veloce"><i><svg class="ic" aria-hidden="true"><use href="#ic-euro"/></svg></i><b>Cambia i prezzi</b><span>notti e coccole</span></a>
        </div>
      </section>
    </div>
    <section class="riquadro riquadro--sito">
      <div><h2>Il tuo sito</h2><p>Ogni cosa che vedi sul sito si cambia da qui: testi, foto, prezzi, domande, recensioni e date. Prima di salvare vedi sempre l’anteprima.</p><a class="btn btn--pieno" href="#pagine">Modifica testi e foto</a> <a class="btn" href="../" target="_blank" rel="noopener">Apri il sito <svg class="ic" aria-hidden="true"><use href="#ic-esterno"/></svg></a></div>
      <img src="../img/coppia-tramonto.webp" alt="">
    </section>`;
  };
  /* le richieste arrivate dal sito: Federica approva la data (da lì è bloccata ovunque) oppure la rifiuta */
  const occupataDa = (r) => PRENOTAZIONI.find((p) => p.nido === r.nido_id && r.arrivo < p.partenza && r.partenza > p.arrivo && p.statoVero !== 'annullata')
    || (() => { for (let d = r.arrivo; d < r.partenza; d = piu(d, 1)) if (chiuse[r.nido_id]?.has(d)) return { ospiti: 'chiuso da te', arrivo: d, partenza: piu(d, 1) }; return null; })();
  const telWa = (t) => { let n = String(t || '').replace(/\D/g, ''); if (n.startsWith('00')) n = n.slice(2); if (n.length <= 10 && n.startsWith('3')) n = '39' + n; return n; };
  const messaggioOspite = (p, nido, arrivo, partenza) => `Ciao ${String(p.ospite_nome || p.ospiti || '').split(' ')[0]}, sono Federica del Nido tra gli Ulivi. La ${nido} è libera per te dal ${breve(arrivo)} al ${breve(partenza)}. Per confermare la data serve il pagamento della prima notte, ${prezzoNotte(arrivo)} €, con carta oppure con bonifico: dimmi tu come preferisci e ti mando i dati. Il resto si salda al check-in.`;
  function riquadroRichieste() {
    if (!RICHIESTE.length) return '';
    return `<section class="riquadro riquadro--richieste"><div class="riquadro__testa"><h2>${RICHIESTE.length === 1 ? 'Una richiesta dal sito' : RICHIESTE.length + ' richieste dal sito'}</h2></div>
      <p class="aiuto">Le richieste non bloccano le date: se nel frattempo qualcuno ti ha promesso un bonifico, la data resta sua. Quando approvi, la data si blocca sul sito e l’ospite aspetta da te i dati per pagare la prima notte.</p>
      <ul class="richieste">${RICHIESTE.map((r, i) => { const occ = occupataDa(r), nido = DATI.nidi[r.nido_id]?.nome || r.nido_id, notti = Math.round((D(r.partenza) - D(r.arrivo)) / 864e5);
        return `<li class="richiesta${occ ? ' is-occupata' : ''}">
          <div class="richiesta__chi"><b>${esc(r.ospite_nome)}</b><small>${esc([r.telefono, r.email].filter(Boolean).join(' · '))}</small>${r.note ? `<small class="nota-pren">${esc(String(r.note).replace(/^Richiesta di prova dal sito( · )?/, ''))}</small>` : ''}</div>
          <div class="richiesta__cosa"><b>${esc(nido)}</b> · ${breve(r.arrivo)} → ${breve(r.partenza)} · ${notti} ${notti === 1 ? 'notte' : 'notti'}${(r.extra || []).length ? `<small>${r.extra.map((x) => esc(x.nome)).join(', ')}</small>` : ''}<small>Totale ${Number(r.totale || 0)} € · prima notte da pagare ${prezzoNotte(r.arrivo)} €</small></div>
          ${occ ? `<p class="richiesta__avviso">Queste date non sono più libere (${esc(occ.ospiti)}): puoi solo rifiutarla.</p>` : ''}
          <div class="richiesta__azioni">${occ ? '' : `<button type="button" class="btn btn--pieno" data-approva="${i}">Approva la data</button>`}<button type="button" class="btn" data-rifiuta="${i}">Rifiuta</button></div>
        </li>`; }).join('')}</ul></section>`;
  }
  LEGA.panoramica = (c) => {
    $$('[data-apri-sezione]', c).forEach((a) => a.addEventListener('click', () => { sezioneDaAprire = a.dataset.apriSezione; }));
    c.addEventListener('click', (e) => {
      const ap = e.target.closest('[data-approva]'), ri = e.target.closest('[data-rifiuta]'); if (!ap && !ri) return;
      const r = RICHIESTE[(ap || ri).dataset[ap ? 'approva' : 'rifiuta']], nido = DATI.nidi[r.nido_id]?.nome || r.nido_id;
      if (ri) {
        conferma({ titolo: 'Rifiutare questa richiesta?', testo: `${esc(r.ospite_nome)} · ${esc(nido)}, ${breve(r.arrivo)} → ${breve(r.partenza)}. Ricordati di avvisare l’ospite.`, si: 'Sì, rifiuta' }, () => {
          db().from('prenotazioni').update({ stato: 'annullata', note: (r.note ? r.note + ' · ' : '') + 'richiesta rifiutata' }).eq('id', r.id).then((x) => { if (x.error) { avviso(erroreDb(x.error)); return; } caricaVeri().then(() => { vai('panoramica', true); avviso('Richiesta rifiutata'); }); });
        });
        return;
      }
      conferma({ titolo: 'Approvare la data?', testo: `${esc(r.ospite_nome)} · ${esc(nido)}, ${breve(r.arrivo)} → ${breve(r.partenza)}. La data si blocca sul sito e aspetta il pagamento della prima notte (${prezzoNotte(r.arrivo)} €). Quando arriva, segnala come pagata dalle prenotazioni.`, si: 'Sì, approva' }, () => {
        db().from('prenotazioni').update({ stato: 'in_attesa_pagamento', scade_il: null }).eq('id', r.id).then((x) => {
          if (x.error) { avviso(x.error.code === '23P01' ? 'Queste date sono state prese nel frattempo: la richiesta non si può approvare' : erroreDb(x.error)); return; }
          caricaVeri().then(() => {
            vai('panoramica', true);
            /* subito il messaggio pronto per l'ospite, su WhatsApp o per email */
            const testo = messaggioOspite(r, nido, r.arrivo, r.partenza), wa = telWa(r.telefono);
            finestra('Data approvata', `<p class="tenue" style="margin:0">Ora scrivi all’ospite per il pagamento della prima notte. Il messaggio è già pronto, puoi cambiarlo prima di mandarlo.</p>
              <label>Messaggio<textarea name="msg" rows="6">${esc(testo)}</textarea></label>
              <div class="finestra__scrivi">${wa ? `<a class="btn btn--pieno" data-scrivi="wa" href="#">Manda su WhatsApp</a>` : ''}${r.email ? `<a class="btn" data-scrivi="mail" href="#">Manda per email</a>` : ''}</div>`, () => true);
            const w = $$('.finestra').pop(); $('button[type=submit]', w).textContent = 'Fatto'; $('.finestra__azioni [data-chiudi]', w)?.remove();
            w.addEventListener('click', (ev) => {
              const b = ev.target.closest('[data-scrivi]'); if (!b) return; ev.preventDefault();
              const m = $('[name="msg"]', w).value;
              window.open(b.dataset.scrivi === 'wa' ? `https://wa.me/${wa}?text=${encodeURIComponent(m)}` : `mailto:${r.email}?subject=${encodeURIComponent('La tua notte al Nido tra gli Ulivi')}&body=${encodeURIComponent(m)}`, '_blank', 'noopener');
            });
          });
        });
      });
    });
  };

  /* CALENDARIO E PRENOTAZIONI */
  let calNido = 'skyroom', calMese = null;
  PAGINE.prenotazioni = () => {
    if (!calMese) { const prima = PRENOTAZIONI[0]?.arrivo || new Date().toISOString().slice(0, 10); calMese = prima.slice(0, 7); }
    return `
    <section class="riquadro">
      <div class="riquadro__testa riquadro__testa--a-capo">
        <div class="scelta-nido" role="group" aria-label="Nido">${Object.entries(DATI.nidi).map(([id, n]) => `<button type="button" data-nido="${id}" aria-pressed="${id === calNido}"><img src="../${n.foto || ''}" alt="">${n.nome}</button>`).join('')}</div>
        <div class="mese-nav"><button type="button" data-mese="-1" aria-label="Mese precedente"><svg class="ic" aria-hidden="true"><use href="#ic-prima"/></svg></button><b id="meseNome"></b><button type="button" data-mese="1" aria-label="Mese successivo"><svg class="ic" aria-hidden="true"><use href="#ic-dopo"/></svg></button></div>
      </div>
      <div class="cal" id="cal"></div>
      <ul class="leggenda"><li><i class="l-libero"></i>Libero</li><li><i class="l-pren"></i>Prenotato</li><li><i class="l-chiuso"></i>Chiuso da te</li></ul>
      <p class="aiuto">Tocca un giorno libero per <b>chiuderlo</b> (non sarà prenotabile sul sito), toccalo di nuovo per riaprirlo.</p>
    </section>
    <section class="riquadro">
      <div class="riquadro__testa"><h2>Prenotazioni</h2><button type="button" class="btn btn--pieno" id="nuovaPren">+ Aggiungi prenotazione</button></div>
      <div class="filtri"><input type="search" id="cerca" placeholder="Cerca per nome o numero"><select id="filtroNido"><option value="">Tutti i nidi</option>${Object.entries(DATI.nidi).map(([id, n]) => `<option value="${id}">${n.nome}</option>`).join('')}</select></div>
      <div class="tabella-box"><table class="tabella"><thead><tr><th>N°</th><th>Ospiti</th><th>Nido</th><th>Date</th><th>Coccole</th><th>Totale</th><th>Da</th><th>Stato</th></tr></thead><tbody id="righe"></tbody></table></div>
    </section>`;
  };
  const chiuse = { skyroom: new Set(), starsbox: new Set() };
  let CHIUSURE = new Map();   /* nido+notte → riga del database (solo con i dati veri) */
  LEGA.prenotazioni = (c) => {
    const disegnaCal = () => {
      const [a, m] = calMese.split('-').map(Number), primo = new Date(a, m - 1, 1), giorni = new Date(a, m, 0).getDate();
      $('#meseNome', c).textContent = `${MESI[m - 1]} ${a}`;
      const occ = new Map(); PRENOTAZIONI.filter((p) => p.nido === calNido).forEach((p) => { for (let d = p.arrivo; d < p.partenza; d = piu(d, 1)) occ.set(d, p); });
      let h = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((g) => `<span class="cal__int">${g}</span>`).join('');
      for (let i = 0; i < (primo.getDay() + 6) % 7; i++) h += '<span></span>';
      for (let g = 1; g <= giorni; g++) {
        const iso = `${a}-${String(m).padStart(2, '0')}-${String(g).padStart(2, '0')}`, p = occ.get(iso), ch = chiuse[calNido].has(iso);
        h += `<button type="button" class="cal__g ${p ? 'is-pren' : ch ? 'is-chiuso' : ''}" data-g="${iso}" ${p ? `title="${esc(p.ospiti)} · ${p.codice}"` : ''}><b>${g}</b>${p ? `<small>${esc(p.ospiti.split(' ')[0])}</small>` : ch ? '<small>chiuso</small>' : `<small>${prezzoNotte(iso)} €</small>`}</button>`;
      }
      $('#cal', c).innerHTML = h;
    };
    const disegnaRighe = () => {
      const q = $('#cerca', c).value.trim().toLowerCase(), f = $('#filtroNido', c).value;
      $('#righe', c).innerHTML = PRENOTAZIONI.filter((p) => (!f || p.nido === f) && (!q || (p.ospiti + ' ' + p.codice).toLowerCase().includes(q))).map((p, i) => `<tr>
        <td class="mono">${p.codice}</td><td><b>${esc(p.ospiti)}</b>${p.telefono || p.email ? `<small>${esc([p.telefono, p.email].filter(Boolean).join(' · '))}</small>` : ''}${p.nota ? `<small class="nota-pren">${esc(p.nota)}</small>` : ''}${p.fattura ? `<small class="nota-pren">${esc(p.fattura)}</small>` : ''}</td><td>${DATI.nidi[p.nido].nome}</td><td>${breve(p.arrivo)} → ${breve(p.partenza)}<small>${p.notti} ${p.notti === 1 ? 'notte' : 'notti'}</small></td>
        <td>${p.extra.length ? p.extra.map((e) => `<span class="chip">${e}</span>`).join(' ') : '<span class="tenue">—</span>'}</td><td><b>${p.totale == null ? '—' : p.totale + ' €'}</b></td><td>${p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener">${p.canale} ${'<svg class="ic" aria-hidden="true"><use href="#ic-esterno"/></svg>'}</a>` : p.canale}</td>
        <td><button type="button" class="stato ${p.stato === 'Confermata' ? 'stato--ok' : 'stato--attesa'}" data-stato="${PRENOTAZIONI.indexOf(p)}" title="${p.statoVero === 'in_attesa_pagamento' ? 'Tocca quando arriva il pagamento' : 'Tocca per cambiare'}">${p.stato}</button>${VERO && p.tipo !== 'esterna' ? `<button type="button" class="annulla-pren" data-annulla="${PRENOTAZIONI.indexOf(p)}">Annulla</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="tenue">Nessuna prenotazione trovata</td></tr>';
    };
    c.addEventListener('click', (e) => {
      const n = e.target.closest('[data-nido]'); if (n) { calNido = n.dataset.nido; $$('[data-nido]', c).forEach((b) => b.setAttribute('aria-pressed', String(b === n))); disegnaCal(); return; }
      const mm = e.target.closest('[data-mese]'); if (mm) { const [a, m] = calMese.split('-').map(Number); const d = new Date(a, m - 1 + Number(mm.dataset.mese), 1); calMese = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; disegnaCal(); return; }
      const g = e.target.closest('.cal__g'); if (g) {
        if (g.classList.contains('is-pren')) { avviso(g.title || 'Giorno prenotato'); return; }
        const s = chiuse[calNido], d0 = g.dataset.g;
        if (VERO) {
          const riga = CHIUSURE.get(calNido + d0);
          const fatto = (r) => { if (r.error) { avviso(erroreDb(r.error)); return; } caricaVeri().then(() => { disegnaCal(); avviso(riga ? 'Notte riaperta' : 'Notte chiusa: sul sito non è più prenotabile'); }); };
          if (riga) {
            if (riga.partenza !== piu(riga.arrivo, 1)) { avviso('Questa chiusura copre più notti: riaprila dalla lista'); return; }
            db().from('prenotazioni').delete().eq('id', riga.id).then(fatto);
          } else db().from('prenotazioni').insert({ nido_id: calNido, arrivo: d0, partenza: piu(d0, 1), tipo: 'chiusura', canale: 'gestionale', stato: 'confermata', note: 'Chiuso dal gestionale' }).then(fatto);
          return;
        }
        s.has(d0) ? s.delete(d0) : s.add(d0);
        segna(`chiuso-${calNido}-${d0}`, 'date'); disegnaCal(); return;
      }
      const an = e.target.closest('[data-annulla]'); if (an) {
        const p = PRENOTAZIONI[an.dataset.annulla];
        conferma({ titolo: 'Annullare questa prenotazione?', testo: `${esc(p.ospiti)} · ${DATI.nidi[p.nido].nome}, ${breve(p.arrivo)} → ${breve(p.partenza)}. Le notti tornano libere sul sito.`, si: 'Sì, annulla' }, () => {
          db().from('prenotazioni').update({ stato: 'annullata' }).eq('id', p.id).then((r) => { if (r.error) { avviso(erroreDb(r.error)); return; } caricaVeri().then(() => { disegnaCal(); disegnaRighe(); avviso('Prenotazione annullata: le notti sono di nuovo libere'); }); });
        });
        return;
      }
      const st = e.target.closest('[data-stato]'); if (st) {
        const p = PRENOTAZIONI[st.dataset.stato];
        if (VERO) {
          if (p.tipo === 'esterna') { avviso(`Questa prenotazione arriva da ${p.canale}: lo stato si cambia lì`); return; }
          const salva = (nuovo, msg) => db().from('prenotazioni').update({ stato: nuovo, scade_il: null }).eq('id', p.id).then((r) => { if (r.error) { avviso(erroreDb(r.error)); return; } caricaVeri().then(() => { disegnaRighe(); avviso(msg); }); });
          if (p.statoVero === 'confermata') conferma({ titolo: 'Rimettere in attesa di pagamento?', testo: `${esc(p.ospiti)} · ${breve(p.arrivo)} → ${breve(p.partenza)}. La data resta bloccata.`, si: 'Sì, rimetti in attesa' }, () => salva('in_attesa_pagamento', 'Di nuovo in attesa di pagamento'));
          else conferma({ titolo: 'Il pagamento è arrivato?', testo: `${esc(p.ospiti)} · ${DATI.nidi[p.nido].nome}, ${breve(p.arrivo)} → ${breve(p.partenza)}. La prenotazione diventa confermata.`, si: 'Sì, confermala', festa: true }, () => salva('confermata', 'Prenotazione confermata'));
          return;
        }
        p.stato = p.stato === 'Confermata' ? 'Da confermare' : 'Confermata'; segna('stato-' + p.codice, 'stato'); disegnaRighe(); return;
      }
      if (e.target.closest('#nuovaPren')) finestraPrenotazione(() => { disegnaCal(); disegnaRighe(); });
    });
    $('#cerca', c).addEventListener('input', disegnaRighe); $('#filtroNido', c).addEventListener('change', disegnaRighe);
    disegnaCal(); disegnaRighe();
  };
  function finestraPrenotazione(fatto) {
    finestra('Nuova prenotazione', `
      <label>Nomi degli ospiti<input name="ospiti" placeholder="Es. Giulia e Marco" required></label>
      <label>Nido<select name="nido">${Object.entries(DATI.nidi).map(([id, n]) => `<option value="${id}">${n.nome}</option>`).join('')}</select></label>
      <div class="due-campi"><label>Arrivo<input type="date" name="arrivo" required></label><label>Partenza<input type="date" name="partenza" required></label></div>
      <fieldset><legend>Coccole</legend>${DATI.extra.map((x) => `<label class="spunta"><input type="checkbox" name="extra" value="${esc(x.nome)}"> ${esc(x.nome)} <span>${x.prezzo} €</span></label>`).join('')}</fieldset>
      <label>Arrivata da<select name="canale"><option>Telefono</option><option>WhatsApp</option><option>Airbnb</option><option>Booking</option><option>Di persona</option></select></label>
      ${VERO ? '<label>Pagamento<select name="stato"><option value="confermata">Già pagata: confermata</option><option value="in_attesa_pagamento">Tengo la data, aspetto il pagamento</option></select></label>' : ''}`,
    (f) => {
      const a = f.arrivo.value, b = f.partenza.value; if (!a || !b || b <= a) { avviso('Controlla le date: la partenza deve essere dopo l’arrivo'); return false; }
      /* mai due prenotazioni sulle stesse notti dello stesso nido, né su giorni chiusi */
      const n0 = f.nido.value, sovrapposta = PRENOTAZIONI.find((p) => p.nido === n0 && a < p.partenza && b > p.arrivo);
      if (sovrapposta) { avviso(`Date già occupate: ${sovrapposta.ospiti} (${breve(sovrapposta.arrivo)} → ${breve(sovrapposta.partenza)})`); return false; }
      for (let d = a; d < b; d = piu(d, 1)) if (chiuse[n0].has(d)) { avviso(`Il ${breve(d)} è chiuso: riaprilo dal calendario`); return false; }
      let notti = 0, tot = 0; for (let d = a; d < b; d = piu(d, 1)) { notti++; tot += prezzoNotte(d); }
      const extra = $$('input[name="extra"]:checked', f).map((x) => x.value); tot += DATI.extra.filter((x) => extra.includes(x.nome)).reduce((t, x) => t + x.prezzo, 0);
      const nd = DATI.nidi[f.nido.value];
      const p = { codice: `${nd.nome.slice(0, 2).toUpperCase()}-${a.slice(2).replace(/-/g, '')}-${100 + Math.floor(Math.random() * 900)}`, nido: f.nido.value, ospiti: f.ospiti.value.trim() || 'Ospiti', arrivo: a, partenza: b, notti, extra, totale: tot, canale: f.canale.value, stato: 'Confermata' };
      if (VERO) {
        db().from('prenotazioni').insert({ codice: p.codice, nido_id: p.nido, arrivo: a, partenza: b, tipo: 'prenotazione', canale: CANALE_DA[p.canale] || 'telefono', stato: f.stato?.value || 'confermata',
          ospite_nome: p.ospiti, extra: DATI.extra.filter((x) => extra.includes(x.nome)), totale: tot })
          .then((r) => { if (r.error) { avviso(erroreDb(r.error)); return; } calNido = p.nido; calMese = a.slice(0, 7); caricaVeri().then(() => { fatto(); avviso(`Prenotazione ${p.codice} salvata: le date ora risultano occupate anche sul sito`); }); });
        return true;
      }
      PRENOTAZIONI.push(p); PRENOTAZIONI.sort((x, y) => x.arrivo.localeCompare(y.arrivo)); calNido = p.nido; calMese = a.slice(0, 7);
      segna('pren-' + p.codice, 'prenotazione'); avviso(`Prenotazione ${p.codice} aggiunta: le date ora risultano occupate`); fatto(); return true;
    });
  }

  /* TESTI E FOTO DEL SITO: elenco delle sezioni con i loro campi, anteprima del sito accanto */
  let sezioneDaAprire = null;
  PAGINE.pagine = () => `
    <div class="editor">
      <div class="editor__campi">
        <p class="aiuto aiuto--su">Apri una sezione, cambia il testo e guardalo subito nell’anteprima. Per il <em>corsivo</em> metti il testo tra *asterischi*, per il <b>grassetto</b> tra **due asterischi**. Per andare a capo premi Invio.</p>
        ${SEZIONI.map(([sel, nome, descr], i) => `<details class="sez" data-sez="${sel}"${(sezioneDaAprire ? sezioneDaAprire === sel : i === 0) ? ' open' : ''}><summary><b>${nome}</b><span>${descr}</span></summary><div class="sez__corpo" data-corpo></div></details>`).join('')}
      </div>
      <div class="editor__anteprima">
        <div class="anteprima-barra"><span>Anteprima</span><div class="schermi"><button type="button" data-schermo="pc" aria-pressed="true">Computer</button><button type="button" data-schermo="tel" aria-pressed="false">Telefono</button></div></div>
        <div class="anteprima-cornice" id="cornice"><iframe id="anteprima" title="Anteprima del sito" src="about:blank" data-src="../index.html"></iframe></div>
      </div>
    </div>`;
  LEGA.pagine = (c) => {
    sezioneDaAprire = null;
    const ifr = $('#anteprima', c);
    const docA = () => { try { return ifr.contentDocument; } catch (e) { return null; } };
    const riempi = (det) => {
      const corpo = $('[data-corpo]', det); if (corpo.dataset.pieno) return; corpo.dataset.pieno = '1';
      const sez = $(det.dataset.sez, SITO); if (!sez) { corpo.innerHTML = '<p class="tenue">Sezione non trovata.</p>'; return; }
      const altrove = (el) => el.closest('.fisarmonica__voce, .citazione, article.nido, .prenota__info');
      const testi = foglieTesto(sez).filter((el) => !altrove(el)), foto = $$('img', sez).filter((im) => !nascosto(im) && im.getAttribute('src') && !altrove(im));
      const rimando = { '#nidi': ['nidi', 'Le schede dei nidi (testi, elenco, foto e galleria) si cambiano dalla pagina I nidi.'], '#domande': ['domande', 'Le domande e le risposte si cambiano dalla pagina Domande frequenti.'], '#recensioni': ['recensioni', 'Le recensioni si cambiano dalla pagina Recensioni.'], '#prenota': ['impostazioni', 'Indirizzo, orari e pagamento si cambiano da Contatti e impostazioni.'] }[det.dataset.sez];
      corpo.innerHTML = (foto.length ? `<div class="foto-sez">${foto.map((im) => `<figure class="foto-campo" data-percorso="${esc(percorso(im, sez))}"><img src="${esc(urlFoto(im.getAttribute('src')))}" alt=""><figcaption><input value="${esc(im.getAttribute('alt') || '')}" placeholder="Descrizione della foto (per Google e per chi non vede)" data-alt><button type="button" class="btn btn--piccolo" data-sostituisci>Cambia foto</button></figcaption></figure>`).join('')}</div>` : '')
        + testi.map((el) => { const { testo, righe } = aTesto(el); const lungo = testo.length > 70 || testo.includes('\n'); return `<label class="campo" data-percorso="${esc(percorso(el, sez))}" data-righe="${righe ? 1 : ''}"><span>${etichetta(el)}</span>${lungo ? `<textarea rows="${Math.min(8, Math.ceil(testo.length / 60) + (testo.match(/\n/g) || []).length)}">${esc(testo)}</textarea>` : `<input value="${esc(testo)}">`}</label>`; }).join('')
        + (rimando ? `<p class="aiuto"><a href="#${rimando[0]}">${rimando[1]}</a></p>` : '');
    };
    const trova = (det, p) => { const d = docA(); if (!d) return null; const s = $(det.dataset.sez, d); if (!s) return null; try { return p ? $(':scope > ' + p, s) : s; } catch (e) { return null; } };
    const evidenzia = (el) => {
      if (!el) return;
      /* il sito usa uno scorrimento morbido suo: si chiede a lui di arrivare al punto, così le animazioni restano quelle vere */
      const w = ifr.contentWindow;
      if (w?.nidoLenis) w.nidoLenis.scrollTo(el, { offset: -(w.innerHeight / 2) + el.getBoundingClientRect().height / 2, duration: 1.1 });
      else el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const d = docA(); $$('.gest-evidenzia', d).forEach((x) => x.classList.remove('gest-evidenzia')); el.classList.add('gest-evidenzia');
    };
    /* il sito nell'anteprima ha la sua larghezza vera (computer 1440, telefono 390) ed è rimpicciolito per entrare nella cornice */
    const scala = () => {
      const cor = $('#cornice', c); if (!cor) return;
      const W = cor.classList.contains('is-tel') ? 390 : 1440, k = Math.min(1, cor.clientWidth / W);
      Object.assign(ifr.style, { width: W + 'px', height: cor.clientHeight / k + 'px', transform: `scale(${k})`, transformOrigin: '0 0' });
    };
    if (matchMedia('(max-width: 900px)').matches) { $('#cornice', c).classList.add('is-tel'); $$('[data-schermo]', c).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.schermo === 'tel'))); }
    scala(); window.addEventListener('resize', scala);
    /* l'anteprima è il sito vero, identico a quello online (stesse animazioni e colori), solo senza la finestrella di benvenuto */
    try { sessionStorage.setItem('nido:popup', '1'); sessionStorage.removeItem('nido:scroll'); } catch (e) { /* niente */ }
    const carica = () => { ifr.src = ifr.dataset.src + '?anteprima=' + Date.now(); };
    carica();
    /* le modifiche fatte restano anche quando l'anteprima si ricarica (cambio computer/telefono) */
    const applicate = new Map();
    if (VERO) salvaPagina = async () => {
      const T = { ...(CONT.testi || {}) }, N = window.NidoContenuti;
      applicate.forEach((m) => {
        const o = N.trova(SITO_ORIG, m.sez, m.p); if (!o) return;
        const orig = m.tipo === 'testo' ? N.pulito(o.textContent) : m.tipo === 'foto' ? o.getAttribute('src') : null;
        T[m.tipo[0] + m.sez + '|' + m.p] = { sez: m.sez, p: m.p, tipo: m.tipo, v: m.v, righe: !!m.righe, orig };
      });
      await salvaContenuto('testi', T);
    };
    const applica = (k) => { const m = applicate.get(k); const el = m && trova({ dataset: { sez: m.sez } }, m.p); if (!el) return null;
      if (m.tipo === 'testo') sostituisci(el, m.v, m.righe); else if (m.tipo === 'alt') el.alt = m.v; else { el.src = m.v; el.removeAttribute('srcset'); el.closest('picture')?.querySelectorAll('source').forEach((x) => x.remove()); }
      return el; };
    ifr.addEventListener('load', () => {
      if (ifr.src === 'about:blank') return;
      const d = docA(); if (!d) return;
      applicate.forEach((_, k) => applica(k));
      const st = d.createElement('style'); st.textContent = '.gest-evidenzia{outline:3px solid #A0B028!important;outline-offset:4px;border-radius:6px;transition:outline-color .3s} html{scroll-behavior:smooth}'; d.head.append(st);
      const aperta = $('details.sez[open]', c); if (aperta) evidenzia(trova(aperta, ''));
    });
    $$('details.sez', c).forEach((det) => {
      if (det.open) riempi(det);
      det.addEventListener('toggle', () => { if (det.open) { riempi(det); evidenzia(trova(det, '')); } });
    });
    c.addEventListener('focusin', (e) => { const f = e.target.closest('[data-percorso]'); if (f) evidenzia(trova(f.closest('details'), f.dataset.percorso)); });
    c.addEventListener('input', (e) => {
      const f = e.target.closest('[data-percorso]'); if (!f) return;
      const det = f.closest('details'), el = trova(det, f.dataset.percorso);
      if (e.target.matches('[data-alt]')) { applicate.set('a' + det.dataset.sez + f.dataset.percorso, { sez: det.dataset.sez, p: f.dataset.percorso, tipo: 'alt', v: e.target.value }); if (el) el.alt = e.target.value; segna('alt-' + det.dataset.sez + f.dataset.percorso, 'alt'); return; }
      applicate.set('t' + det.dataset.sez + f.dataset.percorso, { sez: det.dataset.sez, p: f.dataset.percorso, tipo: 'testo', v: e.target.value, righe: !!f.dataset.righe });
      if (el) sostituisci(el, e.target.value, !!f.dataset.righe);
      segna('testo-' + det.dataset.sez + f.dataset.percorso, 'testo');
    });
    c.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sostituisci]'); if (b) {
        const fig = b.closest('.foto-campo'), det = fig.closest('details');
        scegliFoto((url) => { $('img', fig).src = url; const k = 'f' + det.dataset.sez + fig.dataset.percorso; applicate.set(k, { sez: det.dataset.sez, p: fig.dataset.percorso, tipo: 'foto', v: url }); evidenzia(applica(k)); segna('foto-' + det.dataset.sez + fig.dataset.percorso, 'foto'); avviso('Foto cambiata nell’anteprima'); });
        return;
      }
      const s = e.target.closest('[data-schermo]'); if (s) { $$('[data-schermo]', c).forEach((x) => x.setAttribute('aria-pressed', String(x === s))); $('#cornice', c).classList.toggle('is-tel', s.dataset.schermo === 'tel'); setTimeout(() => { scala(); carica(); }, 420); }
    });
  };

  /* I NIDI */
  const NIDI_SEL = ['#skyroom', '#starsbox'];
  function leggiNido(art) {
    const c = $('.nido__corpo', art) || art, gal = $('[data-galleria]', art);
    return {
      id: art.id,
      occhiello: $('.occhiello', c)?.textContent.trim() || '',
      titolo: aTesto($('.nido__nome', c) || $('h3, h2', c) || c).testo,
      motto: $('.nido__motto', c)?.textContent.trim() || '',
      descr: $('.nido__motto + p', c) ? aTesto($('.nido__motto + p', c)).testo : '',
      dettagli: $$('.nido__lista > li', c).map((li) => li.textContent.trim()),
      foto: $('.nido__foto img', art)?.getAttribute('src') || '',
      galleria: gal ? gal.dataset.galleria.split(',').filter(Boolean) : []
    };
  }
  const urlFoto = (f) => /^(https?:|blob:|data:)/.test(f) ? f : '../' + f;
  PAGINE.nidi = () => {
    const nidi = NIDI_SEL.map((s) => $(s, SITO)).filter(Boolean).map(leggiNido);
    const tre = $$('#nidi .occhiello', SITO).find((o) => /Nido 3/.test(o.textContent));
    return nidi.map((n) => `
      <section class="riquadro nido-ed" data-id="${n.id}">
        <div class="nido-ed__testa"><img src="${esc(urlFoto(n.foto))}" alt=""><div><p class="occhiello">${esc(n.occhiello)}</p><h2>${esc(n.titolo.replace(/\*/g, ''))}</h2></div><button type="button" class="btn btn--piccolo" data-sost-cop>Cambia foto principale</button></div>
        <div class="due-campi">
          <label class="campo"><span>Nome e numero</span><input value="${esc(n.occhiello)}" data-c="occhiello"></label>
          <label class="campo"><span>Titolo della scheda</span><input value="${esc(n.titolo)}" data-c="titolo"></label>
        </div>
        <label class="campo"><span>Frase in corsivo</span><input value="${esc(n.motto)}" data-c="motto"></label>
        <label class="campo"><span>Descrizione</span><textarea rows="4" data-c="descr">${esc(n.descr)}</textarea></label>
        <div class="campo"><span>Cosa c’è nel nido</span><ul class="lista-ed" data-lista>${n.dettagli.map((d) => voceLista(d)).join('')}</ul><button type="button" class="aggiungi" data-agg-voce>+ Aggiungi una voce</button></div>
        <div class="campo"><span>Galleria “Guarda le foto” <small>(la prima è quella che si vede per prima)</small></span><div class="galleria-ed" data-galleria-ed>${n.galleria.map((f) => fotoGalleria(urlFoto(f))).join('')}<button type="button" class="galleria-ed__agg" data-agg-foto><b>+</b><span>Aggiungi foto</span></button></div></div>
      </section>`).join('') + (tre ? (() => {
      const art = tre.closest('article, .nido') || tre.parentElement.parentElement;
      const N3 = CONT.nidi?.nido3 || {}, svelato3 = !!N3.svelato;
      const motto = N3.motto ?? ($('.nido__motto', art)?.textContent.trim() || ''), titolo = N3.titolo ?? aTesto($('h3', art)).testo;
      const descr = N3.descr ?? ($$('p', art).filter((p) => !p.className && p.textContent.trim().length > 60).map((p) => p.textContent.trim())[0] || '');
      const indizi = N3.dettagli ?? $$('ul li', art).map((li) => li.textContent.trim());
      const nome3 = N3.occhiello || 'Nido 3', gal3 = N3.galleria || [];
      return `
      <section class="riquadro nido-ed nido-ed--segreto${svelato3 ? ' is-pubblico' : ''}" data-id="nido3">
        <div class="nido-ed__testa">${N3.foto ? `<img src="${esc(urlFoto(N3.foto))}" alt="">` : '<div class="foto-segreta" aria-label="Foto non ancora caricata"><span>Foto in arrivo</span></div>'}<div><p class="occhiello">Nido 3</p><h2>${esc(titolo.replace(/\*/g, ''))}</h2></div><button type="button" class="btn btn--piccolo" data-sost-cop>Carica la foto principale</button></div>
        <div class="visibile">
          <div><b data-stato-titolo>${svelato3 ? 'Rivelato' : 'Ancora segreto'}</b><span data-stato-testo>${svelato3 ? 'Il Nido 3 è visibile sul sito come gli altri nidi e si può prenotare.' : 'Sul sito si vede come “in arrivo”, con la scritta Presto e qualche indizio. Non si può ancora prenotare.'}</span></div>
          <div class="rivela-azioni"><a class="btn" href="../?nido3=svelato" target="_blank" rel="noopener">Guarda come apparirà</a><button type="button" class="btn btn--rivela${svelato3 ? '' : ' btn--pieno'}" data-rivela>${svelato3 ? 'Nascondi di nuovo' : 'Rivela il nido segreto'}</button></div>
        </div>
        <div class="due-campi">
          <label class="campo"><span>Nome del nido</span><input value="${esc(nome3)}" data-c="occhiello" placeholder="Es. Moonbox"></label>
          <label class="campo"><span>Titolo della scheda</span><input value="${esc(titolo)}" data-c="titolo"></label>
        </div>
        <label class="campo"><span>Frase in corsivo</span><input value="${esc(motto)}" data-c="motto"></label>
        <label class="campo"><span>Descrizione</span><textarea rows="4" data-c="descr">${esc(descr)}</textarea></label>
        <div class="campo"><span>Indizi (quando lo riveli diventano “Cosa c’è nel nido”)</span><ul class="lista-ed" data-lista>${indizi.map((d) => voceLista(d)).join('')}</ul><button type="button" class="aggiungi" data-agg-voce>+ Aggiungi una voce</button></div>
        <div class="campo"><span>Galleria “Guarda le foto”</span><div class="galleria-ed" data-galleria-ed>${gal3.map((f) => fotoGalleria(urlFoto(f))).join('')}<button type="button" class="galleria-ed__agg" data-agg-foto><b>+</b><span>Aggiungi foto</span></button></div></div>
      </section>`;
    })() : '');
  };
  const voceLista = (t) => `<li><span class="maniglia" aria-hidden="true"><svg class="ic" aria-hidden="true"><use href="#ic-maniglia"/></svg></span><input value="${esc(t)}"><button type="button" class="su" title="Sposta su" aria-label="Sposta su"><svg class="ic" aria-hidden="true"><use href="#ic-su"/></svg></button><button type="button" class="giu" title="Sposta giù" aria-label="Sposta giù"><svg class="ic" aria-hidden="true"><use href="#ic-giu"/></svg></button><button type="button" class="via" title="Togli" aria-label="Togli"><svg class="ic" aria-hidden="true"><use href="#ic-x"/></svg></button></li>`;
  const fotoGalleria = (src) => `<figure><img src="${esc(src)}" alt=""><div><button type="button" class="su" title="Sposta prima" aria-label="Sposta prima"><svg class="ic" aria-hidden="true"><use href="#ic-sx"/></svg></button><button type="button" class="giu" title="Sposta dopo" aria-label="Sposta dopo"><svg class="ic" aria-hidden="true"><use href="#ic-dx"/></svg></button><button type="button" class="via" title="Togli dalla galleria" aria-label="Togli dalla galleria"><svg class="ic" aria-hidden="true"><use href="#ic-x"/></svg></button></div></figure>`;
  LEGA.nidi = (c) => {
    const leggiForm = () => {
      const N = { ...(CONT.nidi || {}) };
      $$('section[data-id]', c).forEach((s) => {
        const id = s.dataset.id, val = (k) => $(`[data-c="${k}"]`, s)?.value ?? '';
        const prima = N[id] || {}, cop = $('.nido-ed__testa img', s)?.getAttribute('src');
        N[id] = { ...prima, occhiello: val('occhiello').trim(), titolo: val('titolo').trim(), motto: val('motto').trim(), descr: val('descr').trim(),
          dettagli: $$('[data-lista] input', s).map((i) => i.value.trim()).filter(Boolean),
          foto: cop ? srcPulito(cop) : (prima.foto || ''),
          galleria: $$('[data-galleria-ed] figure img', s).map((im) => srcPulito(im.getAttribute('src'))) };
      });
      return N;
    };
    if (VERO) salvaPagina = async () => {
      const N = leggiForm();
      if (N.nido3?.svelato) { const r = await db().from('nidi').update({ nome: N.nido3.occhiello || 'Nido 3', foto: N.nido3.foto || null }).eq('id', 'nido3'); if (r.error) throw r.error; }
      await salvaContenuto('nidi', N);
    };
    c.addEventListener('input', (e) => { const s = e.target.closest('[data-id]'); if (s) segna('nido-' + s.dataset.id + '-' + (e.target.dataset.c || 'lista'), 'nido'); });
    c.addEventListener('click', (e) => {
      const s = e.target.closest('[data-id]'); if (!s) return; const k = 'nido-' + s.dataset.id;
      const li = e.target.closest('li, figure');
      if (e.target.closest('.via') && li) { li.remove(); segna(k + '-rimozione-' + Math.random(), 'nido'); return; }
      if (e.target.closest('.su') && li?.previousElementSibling) { li.parentNode.insertBefore(li, li.previousElementSibling); segna(k + '-ordine', 'nido'); return; }
      if (e.target.closest('.giu') && li?.nextElementSibling && !li.nextElementSibling.matches('[data-agg-foto]')) { li.parentNode.insertBefore(li.nextElementSibling, li); segna(k + '-ordine', 'nido'); return; }
      if (e.target.closest('[data-agg-voce]')) { const ul = $('[data-lista]', s); ul.insertAdjacentHTML('beforeend', voceLista('')); $('li:last-child input', ul).focus(); segna(k + '-lista', 'nido'); return; }
      if (e.target.closest('[data-agg-foto]')) { scegliFoto((url) => { $('[data-agg-foto]', s).insertAdjacentHTML('beforebegin', fotoGalleria(url)); segna(k + '-galleria', 'nido'); avviso('Foto aggiunta alla galleria'); }); return; }
      const riv = e.target.closest('[data-rivela]');
      if (riv) {
        const svelato = s.classList.contains('is-pubblico');
        conferma(svelato
          ? { titolo: 'Vuoi nascondere di nuovo il Nido 3?', testo: 'Sul sito tornerà “in arrivo”, con la scritta Presto, e non si potrà più prenotare.', si: 'Sì, nascondilo' }
          : { titolo: 'Sei sicura di svelare il nido segreto?', testo: 'Il Nido 3 comparirà sul sito come gli altri: foto, galleria e prenotazione nel calendario. Controlla prima che foto e testi siano pronti.', si: 'Sì, rivelalo', festa: true },
        async () => {
          const on = !svelato;
          if (VERO) {
            /* nel gestionale vero: si salvano anche testi e foto scritti nella pagina, poi il nido diventa visibile e prenotabile */
            try {
              const N = leggiForm(); N.nido3 = { ...N.nido3, svelato: on };
              const r = await db().from('nidi').update({ visibile: on, nome: N.nido3.occhiello || 'Nido 3', foto: N.nido3.foto || null }).eq('id', 'nido3'); if (r.error) throw r.error;
              await salvaContenuto('nidi', N); await caricaVeri(); modifiche.clear(); aggiornaBarra();
            } catch (err) { avviso('Non salvato: ' + (err?.message || 'errore di connessione')); return; }
          }
          s.classList.toggle('is-pubblico', on);
          $('[data-stato-titolo]', s).textContent = on ? 'Rivelato' : 'Ancora segreto';
          $('[data-stato-testo]', s).textContent = on ? 'Il Nido 3 è visibile sul sito come gli altri nidi e si può prenotare.' : 'Sul sito si vede come “in arrivo”, con la scritta Presto e qualche indizio. Non si può ancora prenotare.';
          riv.textContent = on ? 'Nascondi di nuovo' : 'Rivela il nido segreto'; riv.classList.toggle('btn--pieno', !on);
          if (VERO) avviso(on ? 'Nido 3 rivelato: ora è sul sito e si può prenotare' : 'Nido 3 di nuovo segreto sul sito');
          else { segna('nido3-rivela', 'nido'); avviso(on ? 'Nido segreto rivelato (anteprima: il sito vero non cambia)' : 'Nido 3 di nuovo segreto'); }
        });
        return;
      }
      if (e.target.closest('[data-sost-cop]')) scegliFoto((url) => { const seg = $('.foto-segreta', s); if (seg) seg.outerHTML = `<img src="${esc(url)}" alt="">`; $('.nido-ed__testa img', s).setAttribute('src', url); segna(k + '-foto', 'nido'); avviso('Foto principale cambiata: ricordati di salvare'); });
    });
  };

  /* PREZZI E COCCOLE */
  PAGINE.prezzi = () => {
    const voucher = (VERO && DATI.voucher?.prezzo) || $('#voucher', SITO)?.textContent.match(/(\d+)\s*(?:&nbsp;| |\s)?€/)?.[1] || '130';
    const ape = DATI.stagione.apertura.split('-'), chi = DATI.stagione.chiusura.split('-');
    return `
    <section class="riquadro"><h2>Prezzo a notte</h2><p class="aiuto">Valgono per tutti i nidi, per due persone con la colazione.</p>
      <div class="due-campi">
        <label class="campo campo--euro"><span>Da lunedì a giovedì</span><input type="number" min="0" value="${DATI.prezzi.feriale}" data-k="feriale"><i>€</i></label>
        <label class="campo campo--euro"><span>Venerdì, sabato, domenica, festivi, luglio e agosto</span><input type="number" min="0" value="${DATI.prezzi.weekend}" data-k="weekend"><i>€</i></label>
      </div>
    </section>
    <section class="riquadro"><h2>Le coccole</h2><p class="aiuto">Compaiono nel calendario quando si prenota e nella sezione “Le coccole”.</p>
      <ul class="extra-ed" id="extraEd">${DATI.extra.map((x) => rigaExtra(x.nome, x.prezzo, x.id)).join('')}</ul>
      <button type="button" class="aggiungi" id="aggExtra">+ Aggiungi una coccola</button>
    </section>
    <section class="riquadro"><h2>Stagione e voucher</h2>
      <div class="tre-campi">
        <label class="campo"><span>Apertura</span><input type="date" value="2027-${ape[0]}-${ape[1]}" data-k="apertura"></label>
        <label class="campo"><span>Chiusura</span><input type="date" value="2027-${chi[0]}-${chi[1]}" data-k="chiusura"></label>
        <label class="campo campo--euro"><span>Prezzo del voucher regalo</span><input type="number" min="0" value="${voucher}" data-k="voucher"><i>€</i></label>
      </div>
    </section>`;
  };
  const rigaExtra = (n, p, id = '') => `<li data-id="${esc(id)}"><input value="${esc(n)}" placeholder="Nome della coccola"><label class="campo--euro"><input type="number" min="0" value="${p}"><i>€</i></label><button type="button" class="via" title="Togli" aria-label="Togli"><svg class="ic" aria-hidden="true"><use href="#ic-x"/></svg></button></li>`;
  LEGA.prezzi = (c) => {
    if (VERO) salvaPagina = async () => {
      const v = (k) => $(`[data-k="${k}"]`, c).value;
      const feriale = Number(v('feriale')), weekend = Number(v('weekend')), voucher = Number(v('voucher'));
      if (!(feriale > 0) || !(weekend > 0)) throw new Error('i prezzi a notte devono essere maggiori di zero');
      const ape = v('apertura').slice(5), chi = v('chiusura').slice(5);
      if (!/^\d\d-\d\d$/.test(ape) || !/^\d\d-\d\d$/.test(chi) || ape >= chi) throw new Error('controlla le date di apertura e chiusura');
      const righe = $$('#extraEd li', c).map((li, k) => ({ li, nome: $('input', li).value.trim(), prezzo: Number($('input[type="number"]', li).value), ordine: k + 1 })).filter((x) => x.nome);
      if (righe.some((x) => !(x.prezzo >= 0))) throw new Error('ogni coccola deve avere un prezzo');
      const slug = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'coccola';
      const usati = new Set(righe.map((x) => x.li.dataset.id).filter(Boolean));
      const nuovoId = (t) => { let id = slug(t), k = 2; while (usati.has(id)) id = slug(t) + '-' + k++; usati.add(id); return id; };
      const extra = righe.map((x) => ({ id: x.li.dataset.id || nuovoId(x.nome), nome: x.nome, prezzo: x.prezzo, ordine: x.ordine, attivo: true }));
      const c0 = db();
      const r1 = await c0.from('impostazioni').upsert([
        { chiave: 'prezzi', valore: { feriale, weekend } },
        { chiave: 'stagione', valore: { apertura: ape, chiusura: chi } },
        { chiave: 'voucher', valore: { prezzo: voucher } }]);
      if (r1.error) throw r1.error;
      if (extra.length) { const r2 = await c0.from('extra').upsert(extra); if (r2.error) throw r2.error; }
      const tenute = extra.map((x) => x.id);
      const tolte = DATI.extra.map((x) => x.id).filter((id) => !tenute.includes(id));
      if (tolte.length) { const r3 = await c0.from('extra').update({ attivo: false }).in('id', tolte); if (r3.error) throw r3.error; }
      await caricaVeri();
    };
    c.addEventListener('input', (e) => segna('prezzi-' + (e.target.dataset.k || 'extra'), 'prezzi'));
    c.addEventListener('click', (e) => {
      if (e.target.closest('.via')) { e.target.closest('li').remove(); segna('prezzi-extra-via-' + Math.random(), 'prezzi'); }
      if (e.target.closest('#aggExtra')) { $('#extraEd', c).insertAdjacentHTML('beforeend', rigaExtra('', '')); $('#extraEd li:last-child input', c).focus(); segna('prezzi-extra', 'prezzi'); }
    });
  };

  /* DOMANDE FREQUENTI */
  PAGINE.domande = () => {
    const voci = $$('.fisarmonica__voce', SITO).map((v) => ({ d: $('button', v).textContent.trim(), r: $$('.fisarmonica__pannello p', v).map((p) => aTesto(p).testo).join('\n\n') }));
    return `<section class="riquadro"><p class="aiuto">Cambia l’ordine con le frecce. La prima domanda è quella che si legge per prima sul sito.</p><ol class="faq-ed" id="faqEd">${voci.map((v) => rigaFaq(v.d, v.r)).join('')}</ol><button type="button" class="aggiungi" id="aggFaq">+ Aggiungi una domanda</button></section>`;
  };
  const rigaFaq = (d, r) => `<li><div class="faq-ed__campi"><label class="campo"><span>Domanda</span><input value="${esc(d)}" placeholder="Es. Si possono portare animali?"></label><label class="campo"><span>Risposta</span><textarea rows="${Math.max(2, Math.ceil(r.length / 80))}">${esc(r)}</textarea></label></div><div class="ordina"><button type="button" class="su" title="Sposta su" aria-label="Sposta su"><svg class="ic" aria-hidden="true"><use href="#ic-su"/></svg></button><button type="button" class="giu" title="Sposta giù" aria-label="Sposta giù"><svg class="ic" aria-hidden="true"><use href="#ic-giu"/></svg></button><button type="button" class="via" title="Togli" aria-label="Togli"><svg class="ic" aria-hidden="true"><use href="#ic-x"/></svg></button></div></li>`;
  const listaOrdinabile = (c, lista, agg, nuova, chiave) => {
    c.addEventListener('input', () => segna(chiave, chiave));
    c.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (e.target.closest('.via') && li) { if (confirm('Vuoi togliere questa voce?')) { li.remove(); segna(chiave + Math.random(), chiave); } return; }
      if (e.target.closest('.su') && li?.previousElementSibling) { li.parentNode.insertBefore(li, li.previousElementSibling); segna(chiave, chiave); return; }
      if (e.target.closest('.giu') && li?.nextElementSibling) { li.parentNode.insertBefore(li.nextElementSibling, li); segna(chiave, chiave); return; }
      if (e.target.closest(agg)) { $(lista, c).insertAdjacentHTML('beforeend', nuova()); const u = $(lista + ' > li:last-child', c); u.scrollIntoView({ block: 'center', behavior: 'smooth' }); $('input, textarea', u).focus(); segna(chiave, chiave); }
    });
  };
  LEGA.domande = (c) => {
    listaOrdinabile(c, '#faqEd', '#aggFaq', () => rigaFaq('', ''), 'domande');
    if (VERO) salvaPagina = async () => {
      const L = $$('#faqEd > li', c).map((li) => ({ d: $('input', li).value.trim(), r: $('textarea', li).value.trim() })).filter((x) => x.d && x.r);
      if (!L.length) throw new Error('serve almeno una domanda con la sua risposta');
      await salvaContenuto('domande', L);
    };
  };

  /* RECENSIONI */
  PAGINE.recensioni = () => {
    const rec = $$('.citazione', SITO).map((r) => ({ t: $('blockquote', r)?.textContent.trim() || '', n: $('footer b', r)?.textContent.trim() || '', q: $('footer span:not(.nido)', r)?.textContent.trim() || '', nido: $('footer .nido', r)?.textContent.trim() || '' }));
    return `<section class="riquadro"><p class="aiuto">Le recensioni che scorrono sul sito. Puoi copiarle da Airbnb o Booking.</p><ol class="faq-ed rec-ed" id="recEd">${rec.map((r) => rigaRec(r)).join('')}</ol><button type="button" class="aggiungi" id="aggRec">+ Aggiungi una recensione</button></section>`;
  };
  const rigaRec = (r) => `<li><div class="faq-ed__campi"><label class="campo"><span>Cosa ha scritto</span><textarea rows="3">${esc(r.t)}</textarea></label><div class="tre-campi"><label class="campo"><span>Nome</span><input value="${esc(r.n)}"></label><label class="campo"><span>Quando</span><input value="${esc(r.q)}" placeholder="Es. agosto 2026"></label><label class="campo"><span>Nido</span><select>${['Skyroom', 'Starsbox'].map((x) => `<option${x === r.nido ? ' selected' : ''}>${x}</option>`).join('')}</select></label></div></div><div class="ordina"><button type="button" class="su" aria-label="Sposta su"><svg class="ic" aria-hidden="true"><use href="#ic-su"/></svg></button><button type="button" class="giu" aria-label="Sposta giù"><svg class="ic" aria-hidden="true"><use href="#ic-giu"/></svg></button><button type="button" class="via" aria-label="Togli"><svg class="ic" aria-hidden="true"><use href="#ic-x"/></svg></button></div></li>`;
  LEGA.recensioni = (c) => {
    listaOrdinabile(c, '#recEd', '#aggRec', () => rigaRec({ t: '', n: '', q: '', nido: 'Skyroom' }), 'recensioni'); c.addEventListener('change', () => segna('recensioni', 'recensioni'));
    if (VERO) salvaPagina = async () => {
      const L = $$('#recEd > li', c).map((li) => { const i = $$('input', li); return { t: $('textarea', li).value.trim(), n: i[0].value.trim(), q: i[1].value.trim(), nido: $('select', li).value }; }).filter((x) => x.t && x.n);
      if (!L.length) throw new Error('serve almeno una recensione con testo e nome');
      await salvaContenuto('recensioni', L);
    };
  };

  /* LIBRERIA FOTO */
  PAGINE.foto = () => {
    const usi = new Map();
    const aggiungi = (src, dove) => { if (!src || /logo|favicon/.test(src)) return; if (!usi.has(src)) usi.set(src, new Set()); usi.get(src).add(dove); };
    SEZIONI.forEach(([sel, nome]) => { const s = $(sel, SITO); if (!s) return; $$('img', s).forEach((im) => aggiungi(im.getAttribute('src'), nome)); $$('[data-galleria]', s).forEach((g) => g.dataset.galleria.split(',').forEach((f) => aggiungi(f, 'Galleria ' + (g.dataset.nome || '').replace(/^(il|la) /, '')))); });
    const sost = CONT.libreria || {};
    return `<section class="riquadro"><div class="riquadro__testa"><p class="aiuto">${usi.size} foto usate nel sito. Sotto ognuna vedi dove compare. Cambiandola qui, cambia ovunque.</p><button type="button" class="btn btn--pieno" id="caricaFoto">+ Carica nuove foto</button></div>
      <div class="libreria">${[...usi].map(([src, dove]) => `<figure data-src="${esc(Object.keys(sost).find((k) => sost[k] === src) || src.split('?')[0])}"><img src="${esc(urlFoto(src.split('?')[0]))}" alt="" loading="lazy"><figcaption><b>${esc(src.split('/').pop().split('?')[0])}</b><span>${[...dove].join(' · ')}</span><button type="button" class="btn btn--piccolo" data-sost>Sostituisci</button></figcaption></figure>`).join('')}</div></section>`;
  };
  const daSostituire = new Map();
  LEGA.foto = (c) => {
    daSostituire.clear();
    if (VERO) salvaPagina = async () => { const M = { ...(CONT.libreria || {}) }; daSostituire.forEach((n, v) => { M[v] = n; }); await salvaContenuto('libreria', M); };
    c.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sost]'); if (b) { const fig = b.closest('figure'); scegliFoto((url) => { $('img', fig).src = url; daSostituire.set(fig.dataset.src, url); segna('libreria-' + fig.dataset.src, 'foto'); avviso(VERO ? 'Foto pronta: premi Salva e cambia in tutto il sito' : 'Foto sostituita in tutto il sito (anteprima)'); }); return; }
    if (e.target.closest('#caricaFoto')) scegliFoto((url) => { $('.libreria', c).insertAdjacentHTML('afterbegin', `<figure><img src="${esc(url)}" alt=""><figcaption><b>Nuova foto</b><span>Non ancora usata: aggiungila a un nido o a una sezione</span></figcaption></figure>`); avviso('Foto caricata'); });
    });
  };

  /* CONTATTI E IMPOSTAZIONI */
  PAGINE.impostazioni = () => {
    const href = (re) => $$('a[href]', SITO).map((a) => a.getAttribute('href')).find((h) => re.test(h)) || '';
    const wa = (href(/wa\.me\/\d+/).match(/wa\.me\/(\d+)/) || [])[1] || '', tel = href(/^tel:/).replace('tel:', ''), mail = href(/^mailto:[^?]*ilnido/).replace('mailto:', '').split('?')[0], ig = href(/instagram\.com/);
    const dd = (t) => { const d = $$('.prenota__info div', SITO).find((x) => $('dt', x)?.textContent.trim() === t)?.querySelector('dd'); return d ? aTesto(d).testo : ''; };
    return `
    <section class="riquadro"><h2>Contatti</h2><p class="aiuto">Cambiandoli qui, si aggiornano tutti i bottoni del sito (WhatsApp, chiama, email).</p>
      <div class="due-campi">
        <label class="campo"><span>WhatsApp</span><input value="+${esc(wa)}" data-c="whatsapp"></label>
        <label class="campo"><span>Telefono</span><input value="${esc(tel)}" data-c="telefono"></label>
        <label class="campo"><span>Email</span><input type="email" value="${esc(mail)}" data-c="email"></label>
        <label class="campo"><span>Instagram</span><input value="${esc(ig)}" data-c="instagram"></label>
      </div>
    </section>
    <section class="riquadro"><h2>Dove e quando</h2>
      <label class="campo"><span>Indirizzo e indicazioni</span><textarea rows="3" data-c="dove">${esc(dd('Dove'))}</textarea></label>
      <label class="campo"><span>Orari di check-in e check-out</span><textarea rows="3" data-c="orari">${esc(dd('Orari'))}</textarea></label>
      <label class="campo"><span>Pagamento</span><textarea rows="3" data-c="pagamento">${esc(dd('Pagamento'))}</textarea></label>
    </section>
    ${VERO ? `<section class="riquadro" id="collegamenti"><h2>Collegamenti</h2>
      <p class="aiuto">Le chiavi dei servizi collegati al sito. Si incollano qui e si salvano nel database in modo protetto: da lì non si possono più leggere, né da qui né dal sito. Non mandarle mai in chat o per email.</p>
      ${COLLEGAMENTI.map((g) => `<div class="collega" data-gruppo="${g.id}">
        <div class="collega__testa"><b>${g.nome}</b><span class="collega__stato" data-stato-collega>Controllo…</span></div>
        <p class="aiuto">${g.aiuto}</p>
        <div class="due-campi">${g.campi.map((x) => `<label class="campo"><span>${x.nome}</span><input type="password" autocomplete="off" spellcheck="false" data-chiave="${x.id}" placeholder="Incolla qui"></label>`).join('')}</div>
        <button type="button" class="btn" data-salva-chiavi="${g.id}">Salva ${g.campi.length > 1 ? 'le chiavi' : 'la chiave'}</button>
      </div>`).join('')}
    </section>` : ''}
    <section class="riquadro"><h2>Il tuo accesso</h2>
      ${VERO ? `<p class="aiuto">Entri con ${esc(UTENTE?.email || '')}.</p><button type="button" class="btn" id="cambiaPass">Cambia la password</button>` : `<div class="due-campi"><label class="campo"><span>Nome utente</span><input value="federica" autocomplete="off"></label><label class="campo"><span>Nuova password</span><input type="password" placeholder="Lascia vuoto per non cambiarla" autocomplete="new-password"></label></div>
      <p class="aiuto">Nell’anteprima la password non si può cambiare davvero.</p>`}
      <button type="button" class="btn" id="rivediTour"><svg class="ic" aria-hidden="true"><use href="#ic-play"/></svg> Rivedi il tutorial</button>
    </section>`;
  };
  const COLLEGAMENTI = [
    { id: 'smoobu', nome: 'Smoobu', aiuto: 'Su Smoobu: Impostazioni, Avanzate, API Keys, Crea API Key, con la casella “Guest Data (PII)” spuntata. Copia subito il segreto: Smoobu lo mostra una volta sola.', campi: [{ id: 'smoobu', nome: 'API Key' }, { id: 'smoobu_segreto', nome: 'API Secret' }] },
    { id: 'stripe', nome: 'Stripe (pagamenti con carta)', aiuto: 'Su Stripe: Sviluppatori, Chiavi API, Crea chiave, “Creare la tua integrazione”, “Accesso completo, tranne operazioni sensibili”. La chiave comincia con rk_live (o sk_live).', campi: [{ id: 'stripe', nome: 'Chiave segreta' }] },
    { id: 'resend', nome: 'Resend (email di conferma)', aiuto: 'Su Resend: API Keys, Create API Key.', campi: [{ id: 'resend', nome: 'API Key' }] }
  ];
  LEGA.impostazioni = (c) => {
    if (VERO && $('#collegamenti', c)) {
      const stato = () => db().rpc('chiavi_salvate').then(({ data, error }) => {
        const ci = new Set((data || []).map((x) => x.chiave));
        COLLEGAMENTI.forEach((g) => { const el = $(`[data-gruppo="${g.id}"] [data-stato-collega]`, c); if (!el) return;
          const tutte = g.campi.every((x) => ci.has(x.id));
          el.textContent = error ? 'Non controllabile' : tutte ? 'Chiavi salvate' : g.campi.some((x) => ci.has(x.id)) ? 'Manca una chiave' : 'Non collegato';
          el.classList.toggle('is-ok', !error && tutte); });
      });
      stato();
      c.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-salva-chiavi]'); if (!b) return;
        const box = b.closest('[data-gruppo]'), campi = $$('[data-chiave]', box).filter((i) => i.value.trim());
        if (!campi.length) { avviso('Incolla prima la chiave'); return; }
        b.disabled = true;
        try { for (const i of campi) { const { error } = await db().rpc('salva_chiave', { p_chiave: i.dataset.chiave, p_valore: i.value.trim() }); if (error) throw error; i.value = ''; } avviso('Chiavi salvate in modo protetto'); }
        catch (err) { avviso('Non salvata: ' + (err?.message || 'errore di connessione')); }
        b.disabled = false; stato();
      });
    }
    c.addEventListener('input', (e) => { if (e.target.dataset.chiave) return; if (e.target.dataset.c || !VERO) segna('impostazioni', 'impostazioni'); });
    $('#rivediTour', c).addEventListener('click', () => tour.apri());
    $('#cambiaPass', c)?.addEventListener('click', chiediPassword);
    if (VERO) salvaPagina = async () => {
      const C = Object.fromEntries($$('[data-c]', c).map((i) => [i.dataset.c, i.value.trim()]));
      if (C.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(C.email)) throw new Error('l’email non sembra giusta');
      if (C.whatsapp.replace(/\D/g, '').length < 8) throw new Error('controlla il numero di WhatsApp (con il prefisso, es. +39)');
      await salvaContenuto('contatti', C);
    };
  };

  /* ── scelta di una foto dal dispositivo (resta nel browser: nell'anteprima non viene caricata da nessuna parte) ── */
  let quandoScelta = null;
  const scegliFoto = (fn) => { quandoScelta = fn; $('#sceltaFoto').value = ''; $('#sceltaFoto').click(); };
  $('#sceltaFoto').addEventListener('change', async (e) => {
    const f = e.target.files[0], fn = quandoScelta; quandoScelta = null; if (!f || !fn) return;
    if (!VERO) { fn(URL.createObjectURL(f)); return; }
    avviso('Carico la foto…');
    try { fn(await caricaFoto(f)); } catch (err) { avviso('Foto non caricata: ' + (err?.message || 'controlla la connessione')); }
  });

  /* ── finestra (per aggiungere una prenotazione) ── */
  function conferma(o, fatto) {
    const w = document.createElement('div'); w.className = 'finestra finestra--conferma';
    w.innerHTML = `<div class="finestra__velo" data-chiudi></div><div class="finestra__carta" role="alertdialog" aria-modal="true" aria-labelledby="confTitolo">
      <div class="conferma__icona${o.festa ? ' is-festa' : ''}" aria-hidden="true"><svg class="ic"><use href="#ic-nido"/></svg></div>
      <h2 id="confTitolo">${o.titolo}</h2><p>${o.testo}</p>
      <div class="finestra__azioni"><button type="button" class="btn" data-chiudi>Annulla</button><button type="button" class="btn btn--pieno" data-si>${o.si}</button></div></div>`;
    document.body.append(w); requestAnimationFrame(() => w.classList.add('is-aperta'));
    const chiudi = () => { w.classList.remove('is-aperta'); setTimeout(() => w.remove(), 300); };
    w.addEventListener('click', (e) => { if (e.target.closest('[data-chiudi]')) chiudi(); if (e.target.closest('[data-si]')) { chiudi(); fatto(); } });
    w.addEventListener('keydown', (e) => { if (e.key === 'Escape') chiudi(); });
    $('[data-chiudi].btn', w).focus();
  }
  function finestra(titolo, campi, conferma) {
    const w = document.createElement('div'); w.className = 'finestra';
    w.innerHTML = `<div class="finestra__velo" data-chiudi></div><form class="finestra__carta" role="dialog" aria-modal="true"><button type="button" class="finestra__x" data-chiudi aria-label="Chiudi"><svg class="ic" aria-hidden="true"><use href="#ic-x"/></svg></button><h2>${titolo}</h2>${campi}<div class="finestra__azioni"><button type="button" class="btn" data-chiudi>Annulla</button><button class="btn btn--pieno" type="submit">Salva</button></div></form>`;
    document.body.append(w); requestAnimationFrame(() => w.classList.add('is-aperta'));
    const chiudi = () => { w.classList.remove('is-aperta'); setTimeout(() => w.remove(), 300); };
    w.addEventListener('click', (e) => { if (e.target.closest('[data-chiudi]')) chiudi(); });
    $('form', w).addEventListener('submit', (e) => { e.preventDefault(); if (conferma(e.target) !== false) chiudi(); });
    $('input, select', w)?.focus();
  }

  /* ── tutorial: alla prima visita da un dispositivo, e quando si vuole dal bottone "Rivedi il tutorial" ── */
  const PASSI = [
    { t: 'Benvenuta nel gestionale del Nido', x: 'Da qui puoi cambiare tutto il sito da sola: testi, foto, prezzi, date e prenotazioni. Ti faccio fare un giro veloce, ci vuole un minuto.' },
    { s: '[data-tour="panoramica"]', t: 'Panoramica', x: 'La prima pagina: i prossimi arrivi, le prenotazioni da confermare, l’incasso previsto e le scorciatoie per le cose che fai più spesso.' },
    { s: '[data-tour="prenotazioni"]', t: 'Calendario e prenotazioni', x: 'Vedi chi arriva e quando, per ogni nido. Tocca un giorno per chiuderlo (ferie, lavori) e aggiungi a mano le prenotazioni arrivate per telefono.' },
    { s: '[data-tour="pagine"]', t: 'Testi e foto del sito', x: 'Ogni sezione del sito, dalla copertina al piè di pagina. Cambi un testo o una foto e lo vedi subito nell’anteprima accanto, anche come appare sul telefono.' },
    { s: '[data-tour="nidi"]', t: 'I nidi', x: 'Le schede di Skyroom e Starsbox: descrizione, cosa c’è dentro, foto principale e galleria. Puoi aggiungere, togliere e riordinare le foto.' },
    { s: '[data-tour="prezzi"]', t: 'Prezzi e coccole', x: 'I prezzi a notte, le coccole (vasca, aperitivi, torta), le date di apertura e il prezzo del voucher. Il calendario del sito si aggiorna da solo.' },
    { s: '[data-tour="domande"]', t: 'Domande e recensioni', x: 'Aggiungi, cambia o riordina le domande frequenti. Sotto ci sono le recensioni che scorrono sul sito.' },
    { s: '[data-tour="foto"]', t: 'Libreria foto', x: 'Tutte le foto del sito in un posto solo, con scritto dove compaiono. Ne sostituisci una e cambia ovunque.' },
    { s: '[data-tour="impostazioni"]', t: 'Contatti e impostazioni', x: 'Numero di WhatsApp, telefono, email, indirizzo e orari: li cambi una volta e si aggiornano su tutti i bottoni.' },
    { s: '[data-tour="salva"]', t: 'Ricordati di salvare', x: 'Quando cambi qualcosa qui compare il numero di modifiche. Premi “Salva modifiche” e il sito si aggiorna. Con “Annulla” torni a com’era.' },
    { s: '[data-tour="tutorial"]', t: 'Quando vuoi, lo rivedi', x: 'Questo giro lo trovi sempre qui, nel menu a sinistra. Buon lavoro!' }
  ];
  const tour = (() => {
    let i = 0;
    const T = $('#tour'), buco = $('#tourBuco'), carta = $('#tourCarta');
    const mostra = () => {
      const p = PASSI[i], el = p.s ? $(p.s) : null, tel = matchMedia('(max-width: 900px)').matches;
      document.body.classList.toggle('menu-aperto', tel && !!el && !!el.closest('#lato'));
      $('#tourPasso').textContent = `${i + 1} di ${PASSI.length}`; $('#tourTitolo').textContent = p.t; $('#tourTesto').textContent = p.x;
      $('#tourPuntini').innerHTML = PASSI.map((_, k) => `<i class="${k === i ? 'is-attivo' : ''}"></i>`).join('');
      $('#tourIndietro').hidden = i === 0; $('#tourAvanti').textContent = i === PASSI.length - 1 ? 'Ho capito' : i === 0 ? 'Iniziamo' : 'Avanti';
      $('#tourSalta').hidden = i === PASSI.length - 1;
      setTimeout(() => {
        if (el) {
          const r = el.getBoundingClientRect(), m = 6;
          Object.assign(buco.style, { left: r.left - m + 'px', top: r.top - m + 'px', width: r.width + 2 * m + 'px', height: r.height + 2 * m + 'px', opacity: 1 });
          /* il velo sfocato ha un buco esattamente sopra la voce spiegata */
          const x0 = r.left - m, y0 = r.top - m, w = r.width + 2 * m, h = r.height + 2 * m, k = 14;
          $('#tourVelo').style.clipPath = `path(evenodd, 'M0 0H${innerWidth}V${innerHeight}H0Z M${x0 + k} ${y0}H${x0 + w - k}Q${x0 + w} ${y0} ${x0 + w} ${y0 + k}V${y0 + h - k}Q${x0 + w} ${y0 + h} ${x0 + w - k} ${y0 + h}H${x0 + k}Q${x0} ${y0 + h} ${x0} ${y0 + h - k}V${y0 + k}Q${x0} ${y0} ${x0 + k} ${y0}Z')`;
          const cw = carta.offsetWidth, ch = carta.offsetHeight;
          let x = r.right + 18, y = r.top + r.height / 2 - ch / 2;
          if (x + cw > innerWidth - 12) { x = Math.min(innerWidth - cw - 12, Math.max(12, r.left + r.width / 2 - cw / 2)); y = r.bottom + 18; if (y + ch > innerHeight - 12) y = r.top - ch - 18; }
          carta.style.left = Math.max(12, x) + 'px'; carta.style.top = Math.max(12, Math.min(innerHeight - ch - 12, y)) + 'px'; carta.classList.remove('is-centro');
        } else { buco.style.opacity = 0; $('#tourVelo').style.clipPath = 'none'; Object.assign(buco.style, { left: '50%', top: '50%', width: '0px', height: '0px' }); carta.style.left = ''; carta.style.top = ''; carta.classList.add('is-centro'); }
        carta.classList.remove('is-entra'); void carta.offsetWidth; carta.classList.add('is-entra');
      }, document.body.classList.contains('menu-aperto') ? 320 : 0);
    };
    const chiudi = () => { T.hidden = true; document.body.classList.remove('menu-aperto'); localStorage.setItem(CHIAVE_TOUR, '1'); $('#apriTutorial').focus({ preventScroll: true }); };
    $('#tourAvanti').addEventListener('click', () => { if (i < PASSI.length - 1) { i++; mostra(); } else chiudi(); });
    $('#tourIndietro').addEventListener('click', () => { if (i > 0) { i--; mostra(); } });
    $('#tourSalta').addEventListener('click', chiudi);
    window.addEventListener('keydown', (e) => { if (T.hidden) return; if (e.key === 'Escape') chiudi(); if (e.key === 'ArrowRight') $('#tourAvanti').click(); if (e.key === 'ArrowLeft') $('#tourIndietro').click(); });
    window.addEventListener('resize', () => { if (!T.hidden) mostra(); });
    return { apri: () => { i = 0; T.hidden = false; mostra(); $('#tourAvanti').focus({ preventScroll: true }); } };
  })();
  $('#apriTutorial').addEventListener('click', () => tour.apri());
})();
