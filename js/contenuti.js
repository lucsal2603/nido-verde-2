/* Il Nido tra gli Ulivi: i contenuti che Federica cambia dal gestionale (testi, foto, nidi, domande, recensioni, contatti).
   Stanno nel database (tabella "contenuti") e vengono messi nella pagina PRIMA che partano le animazioni:
   main.js aspetta window.NIDO_CONTENUTI (al massimo un attimo, poi parte comunque con il sito com'è scritto).
   Lo stesso file lo usa il gestionale, per mostrare e salvare gli stessi contenuti. */
(() => {
  const CACHE = 'nido:contenuti';
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pulito = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

  /* testo semplice con *corsivo*, **grassetto**, [link](indirizzo) e a capo → html */
  function daTesto(t, righe) {
    const linea = (s) => esc(s).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, a, h) => /^(https?:|mailto:|tel:|#)/.test(h) ? `<a href="${h}"${/^https?:/.test(h) ? ' target="_blank" rel="noreferrer"' : ''}>${a}</a>` : a)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
    if (righe) return String(t).split('\n').filter((x) => x.trim()).map((x) => `<span class="riga"><i>${linea(x.trim())}</i></span>`).join(' ');
    return String(t).split('\n').map(linea).join('<br>');
  }
  /* titoli a righe: si riusano le righe che ci sono già (sono quelle che il sito anima) */
  function sostituisci(el, testo, righe) {
    const esistenti = [...el.querySelectorAll(':scope > .riga')];
    if (righe && esistenti.length) {
      const linee = String(testo).split('\n').filter((x) => x.trim());
      linee.forEach((l, k) => {
        let r = esistenti[k];
        if (!r) { r = esistenti[esistenti.length - 1].cloneNode(true); el.append(' ', r); esistenti.push(r); }
        (r.querySelector('i') || r).innerHTML = daTesto(l.trim(), false);
      });
      esistenti.slice(linee.length).forEach((r) => r.remove());
      return;
    }
    el.innerHTML = daTesto(testo, righe);
  }
  const trova = (doc, sez, p) => { const s = doc.querySelector(sez); if (!s) return null; try { return p ? s.querySelector(':scope > ' + p) : s; } catch (e) { return null; } };
  const foto = (img, src) => { if (!img || !src) return; img.setAttribute('src', src); img.removeAttribute('srcset'); img.closest('picture')?.querySelectorAll('source').forEach((x) => x.remove()); };
  /* una lista rifatta copiando il primo elemento come modello */
  const rifai = (box, sel, voci, riempi) => {
    if (!box) return; const mod = box.querySelector(sel); if (!mod) return;
    const tutti = [...box.querySelectorAll(sel)], dopo = tutti[tutti.length - 1].nextSibling;
    tutti.forEach((x) => x.remove());
    voci.forEach((v) => { const n = mod.cloneNode(true); riempi(n, v); box.insertBefore(n, dopo); });
  };

  const APPLICA = {
    /* testi e foto cambiati uno per uno: si applicano solo se lì c'è ancora il testo originale (se il sito cambia, niente finisce nel posto sbagliato) */
    testi(doc, T) {
      Object.values(T || {}).forEach((m) => {
        const el = trova(doc, m.sez, m.p); if (!el) return;
        if (m.tipo === 'testo') { if (m.orig != null && pulito(el.textContent) !== m.orig) return; sostituisci(el, m.v, m.righe); }
        else if (m.tipo === 'alt') { if (el.tagName === 'IMG') el.alt = m.v; }
        else if (m.tipo === 'foto') { if (el.tagName === 'IMG' && (m.orig == null || el.getAttribute('src') === m.orig)) foto(el, m.v); }
      });
    },
    nidi(doc, N) {
      Object.entries(N || {}).forEach(([id, d]) => {
        if (id === 'nido3') {
          if (!d.svelato) return;
          const art = doc.querySelector('[data-nido3]') || doc.querySelector('#nido3');
          if (art && doc.defaultView?.nidoSvela3) doc.defaultView.nidoSvela3(art, d);
          return;
        }
        const art = doc.getElementById(id); if (!art) return;
        const c = art.querySelector('.nido__corpo') || art;
        if (d.occhiello != null) { const o = c.querySelector('.occhiello'); if (o) o.textContent = d.occhiello; }
        if (d.titolo != null) { const h = c.querySelector('.nido__nome'); if (h) h.innerHTML = daTesto(d.titolo); }
        if (d.motto != null) { const m = c.querySelector('.nido__motto'); if (m) m.textContent = d.motto; }
        if (d.descr != null) { const p = c.querySelector('.nido__motto + p'); if (p) p.innerHTML = daTesto(d.descr); }
        if (Array.isArray(d.dettagli)) rifai(c.querySelector('.nido__lista'), ':scope > li', d.dettagli.filter((x) => pulito(x)), (li, v) => { li.textContent = v; });
        if (d.foto) { const im = art.querySelector('.nido__foto img'); foto(im, d.foto); }
        if (Array.isArray(d.galleria) && d.galleria.length) { const g = art.querySelector('[data-galleria]'); if (g) g.dataset.galleria = d.galleria.join(','); }
      });
    },
    domande(doc, L) {
      if (!Array.isArray(L) || !L.length) return;
      rifai(doc.querySelector('.fisarmonica'), ':scope > .fisarmonica__voce', L, (v, x) => {
        const b = v.querySelector('button'); if (b) { const s = b.querySelector('span'); b.textContent = x.d; if (s) b.append(s); b.setAttribute('aria-expanded', 'false'); }
        const p = v.querySelector('.fisarmonica__pannello'); if (p) p.innerHTML = String(x.r).split(/\n\s*\n/).filter((t) => t.trim()).map((t) => `<p>${daTesto(t.trim())}</p>`).join('');
      });
    },
    recensioni(doc, L) {
      if (!Array.isArray(L) || !L.length) return;
      const prima = doc.querySelector('.citazione'); if (!prima) return;
      rifai(prima.parentElement, ':scope > .citazione', L, (a, x) => {
        const q = a.querySelector('blockquote'); if (q) q.textContent = x.t;
        const b = a.querySelector('footer b'); if (b) b.textContent = x.n;
        const s = a.querySelector('footer span:not(.nido)'); if (s) s.textContent = x.q;
        const n = a.querySelector('footer .nido'); if (n) n.textContent = x.nido;
      });
    },
    contatti(doc, C) {
      if (!C) return;
      const cifre = (t) => String(t || '').replace(/[^\d]/g, '');
      const wa = cifre(C.whatsapp), tel = cifre(C.telefono);
      if (wa) doc.querySelectorAll('a[href*="wa.me/"]').forEach((a) => { a.href = a.getAttribute('href').replace(/wa\.me\/\d+/, 'wa.me/' + wa); });
      if (tel) doc.querySelectorAll('a[href^="tel:"]').forEach((a) => {
        const vecchio = cifre(a.getAttribute('href'));
        a.href = 'tel:' + (C.telefono.trim().startsWith('+') ? '+' : '') + tel;
        if (/^[\d\s+().-]+$/.test(a.textContent.trim()) && cifre(a.textContent).length > 5) a.textContent = C.telefono.replace(/^\+39\s?/, '');
        else if (vecchio.length > 5) {
          /* "Chiama, 351 598 7323": si cerca il vecchio numero anche scritto con gli spazi */
          const naz = vecchio.replace(/^39(?=\d{9,})/, ''), re = new RegExp('(\\+?39[\\s.]?)?' + naz.split('').join('[\\s.]?'));
          a.childNodes.forEach((n) => { if (n.nodeType === 3 && re.test(n.textContent)) n.textContent = n.textContent.replace(re, C.telefono.replace(/^\+39\s?/, '')); });
        }
      });
      if (C.email && /@/.test(C.email)) doc.querySelectorAll('a[href^="mailto:"]').forEach((a) => {
        const h = a.getAttribute('href'), vecchia = h.slice(7).split('?')[0];
        if (!/ilnidotragliulivi/.test(vecchia)) return;
        a.href = 'mailto:' + C.email.trim() + h.slice(7 + vecchia.length);
        if (a.textContent.includes(vecchia)) a.textContent = a.textContent.replace(vecchia, C.email.trim());
      });
      if (C.instagram) doc.querySelectorAll('a[href*="instagram.com"]').forEach((a) => {
        const u = /^https?:/.test(C.instagram) ? C.instagram.trim() : 'https://www.instagram.com/' + C.instagram.replace(/^@/, '').trim() + '/';
        a.href = u; const nome = u.replace(/\/+$/, '').split('/').pop();
        a.childNodes.forEach((n) => { if (n.nodeType === 3 && /@\S+/.test(n.textContent)) n.textContent = n.textContent.replace(/@\S+/, '@' + nome); });
      });
      const dd = (t) => [...doc.querySelectorAll('.prenota__info > div')].find((d) => pulito(d.querySelector('dt')?.textContent) === t)?.querySelector('dd');
      [['Dove', C.dove], ['Orari', C.orari], ['Pagamento', C.pagamento]].forEach(([t, v]) => { const d = dd(t); if (d && v != null && pulito(v)) d.innerHTML = daTesto(v); });
    },
    /* una foto sostituita dalla libreria: cambia ovunque compaia */
    libreria(doc, M) {
      Object.entries(M || {}).forEach(([vecchia, nuova]) => {
        if (!nuova) return;
        doc.querySelectorAll('img').forEach((im) => { if ((im.getAttribute('src') || '').split('?')[0] === vecchia) foto(im, nuova); });
        doc.querySelectorAll('[data-galleria]').forEach((g) => { g.dataset.galleria = g.dataset.galleria.split(',').map((f) => f.split('?')[0] === vecchia ? nuova : f).join(','); });
      });
    }
  };
  const ORDINE = ['nidi', 'domande', 'recensioni', 'contatti', 'libreria', 'testi'];
  function applica(doc, dati) {
    ORDINE.forEach((k) => { if (dati && dati[k]) { try { APPLICA[k](doc, dati[k]); } catch (e) { /* un contenuto rovinato non deve fermare il sito */ } } });
  }
  async function leggi(attesa = 1500) {
    const db = window.NIDO_DB; if (!db) return null;
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), attesa);
    try {
      const r = await fetch(`${db.url}/rest/v1/contenuti?select=chiave,valore`, { headers: { apikey: db.chiave, Authorization: 'Bearer ' + db.chiave }, signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const dati = Object.fromEntries((await r.json()).map((x) => [x.chiave, x.valore]));
      try { localStorage.setItem(CACHE, JSON.stringify(dati)); } catch (e) { /* niente */ }
      return dati;
    } catch (e) {
      try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (e2) { return null; }
    } finally { clearTimeout(t); }
  }

  window.NidoContenuti = { applica, leggi, daTesto, sostituisci, pulito, trova };
  /* sul sito: si mettono i contenuti e poi si dà il via alle animazioni */
  if (document.querySelector('#hero') && !document.querySelector('#accesso')) {
    /* per Google: le domande frequenti come dati strutturati, prese dalla pagina (quindi sempre uguali a quelle che Federica scrive) */
    const domandePerGoogle = () => {
      const voci = [...document.querySelectorAll('.fisarmonica__voce')].map((v) => ({
        '@type': 'Question', name: pulito(v.querySelector('button')?.textContent),
        acceptedAnswer: { '@type': 'Answer', text: pulito(v.querySelector('.fisarmonica__pannello')?.textContent) } })).filter((x) => x.name && x.acceptedAnswer.text);
      if (!voci.length) return;
      const sc = document.createElement('script'); sc.type = 'application/ld+json';
      sc.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: voci });
      document.head.appendChild(sc);
    };
    window.NIDO_CONTENUTI = leggi().then((d) => { if (d) applica(document, d); return d; }).catch(() => null)
      .then((d) => { try { domandePerGoogle(); } catch (e) { /* niente */ } return d; });
  }
})();
