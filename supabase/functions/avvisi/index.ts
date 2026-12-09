// Funzione Supabase "avvisi": quando qualcuno prenota dal sito manda due email
//  · all'ospite: il riepilogo (codice, nido, date, coccole, totale, orari, come arrivare)
//  · a Federica: "nuova prenotazione dal sito", con i recapiti dell'ospite
// La chiama il database (trigger in 008_avvisi.sql) con la chiave del timer, quando una prenotazione del sito
// diventa confermata: subito se si paga a parte, oppure appena Stripe conferma il pagamento della prima notte. Le email partono con Resend
// (https://resend.com) dall'indirizzo del dominio: la chiave sta nella tabella privata "segreti" (chiave 'resend').
// Finché la chiave non c'è, la funzione risponde { attivo: false } e non fa niente.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const MITTENTE = 'Il Nido tra gli Ulivi <prenotazioni@ilnidotragliulivi.com>';
const FEDERICA = 'federica@ilnidotragliulivi.com';
const SITO = 'https://ilnidotragliulivi.com/';
const MAPPA = 'https://maps.app.goo.gl/ATKsmpqH1qeMMkuy7';
const TASSA = 0.75;   // tassa di soggiorno, a persona a notte

async function segreto(nome: string) {
  const { data } = await db.from('segreti').select('valore').eq('chiave', nome).maybeSingle();
  return (data?.valore as string) ?? '';
}
const esc = (t: unknown) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const data = (d: string) => { const x = new Date(d + 'T12:00:00Z'); return `${GIORNI[x.getUTCDay()]} ${x.getUTCDate()} ${MESI[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
const euro = (n: unknown) => `${Number(n ?? 0).toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;

type Bottone = { testo: string; link: string; pieno?: boolean };
/* email con tabelle e stili in linea, così si vede bene anche su Gmail, Outlook e telefono */
function pagina(o: { anteprima: string; titolo: string; intro?: string; righe: [string, string][]; riquadro?: string; bottoni?: Bottone[]; testo: string; foto?: boolean }) {
  const verde = '#3E5C3B', salvia = '#637861', fondo = '#EEF0E8';
  const bott = (o.bottoni ?? []).map((b) => `<tr><td style="padding:6px 0" align="center"><a href="${b.link}" style="display:block;padding:14px 18px;border-radius:999px;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:bold;text-decoration:none;${b.pieno ? `background:${verde};color:#ffffff;border:1px solid ${verde}` : `background:#ffffff;color:${verde};border:1px solid ${verde}`}">${esc(b.testo)}</a></td></tr>`).join('');
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(o.titolo)}</title></head>
<body style="margin:0;padding:0;background:${fondo};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(o.anteprima)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${fondo}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
  <tr><td align="center" style="padding:4px 0 18px"><a href="${SITO}"><img src="${SITO}img/logo-testata.png" width="70" height="80" alt="Il Nido tra gli Ulivi" style="display:block;border:0"></a></td></tr>
  <tr><td style="background:#ffffff;border-radius:18px;overflow:hidden">
    ${o.foto ? `<img src="${SITO}img/condivisione.jpg" width="560" alt="" style="display:block;width:100%;height:auto;border:0;border-radius:18px 18px 0 0">` : ''}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:28px 26px 8px;font-family:Helvetica,Arial,sans-serif;color:#1F2A1F">
      <p style="margin:0 0 6px;font-family:Georgia,serif;font-style:italic;font-size:15px;color:${salvia}">Il Nido tra gli Ulivi</p>
      <h1 style="margin:0 0 12px;font-family:Georgia,serif;font-weight:normal;font-size:27px;line-height:1.2;color:#1F2A1F">${esc(o.titolo)}</h1>
      ${o.intro ? `<p style="margin:0 0 18px;font-size:15px;line-height:1.55">${o.intro}</p>` : ''}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${fondo}">${o.righe.map(([k, v]) => `<tr><td valign="top" style="padding:11px 10px 11px 0;width:34%;font-size:13px;color:${salvia};border-bottom:1px solid ${fondo}">${esc(k)}</td><td valign="top" style="padding:11px 0;font-size:15px;line-height:1.4;border-bottom:1px solid ${fondo}">${v}</td></tr>`).join('')}</table>
      ${o.riquadro ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr><td style="background:${fondo};border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.55">${o.riquadro}</td></tr></table>` : ''}
      ${bott ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px">${bott}</table>` : ''}
      <div style="font-size:15px;line-height:1.6;margin-top:14px">${o.testo}</div>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:20px 16px 8px;font-family:Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:${salvia}">
    Il Nido tra gli Ulivi · Via Zimone 43, frazione Rolle · 13886 Viverone (BI)<br>
    CIR 096080-SRI-00001 · CIN IT096080B9UTTE63WL<br>
    <a href="${SITO}" style="color:${salvia}">ilnidotragliulivi.com</a> · <a href="${SITO}condizioni.html" style="color:${salvia}">Condizioni di prenotazione</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

let ANTEPRIMA: { a: string; oggetto: string; html: string }[] | null = null;
async function invia(chiave: string, a: string, oggetto: string, html: string, rispondiA?: string) {
  if (ANTEPRIMA) { ANTEPRIMA.push({ a, oggetto, html }); return; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${chiave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: MITTENTE, to: [a], subject: oggetto, html, ...(rispondiA ? { reply_to: rispondiA } : {}) })
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Metodo non ammesso', { status: 405 });
  const t = await segreto('timer');
  if (!t || req.headers.get('Authorization') !== `Bearer ${t}`) return new Response('Non autorizzato', { status: 401 });
  const chiave = await segreto('resend');
  if (!chiave) return Response.json({ attivo: false });
  const { id, prova, anteprima } = await req.json().catch(() => ({}));   // anteprima: non manda niente, restituisce le due email   // prova: manda solo all'indirizzo di prova di Resend, niente a Federica
  const { data: p, error } = await db.from('prenotazioni').select('*, nidi(nome, sottotitolo)').eq('id', id).maybeSingle();
  if (error || !p) return Response.json({ errore: 'prenotazione non trovata' }, { status: 404 });
  if (p.canale !== 'sito' || p.tipo !== 'prenotazione' || p.stato !== 'confermata') return Response.json({ saltata: true });

  const nome = p.nidi?.nome ?? p.nido_id, sotto = p.nidi?.sottotitolo;
  const nido = sotto && sotto !== nome ? `${nome} · ${sotto}` : nome;
  const coccole = (p.extra as { nome?: string; prezzo?: number }[] ?? []).map((x) => `${esc(x.nome)} (${euro(x.prezzo)})`).join('<br>') || 'Nessuna';
  const notti = Math.round((Date.parse(p.partenza) - Date.parse(p.arrivo)) / 864e5), persone = p.persone ?? 2;
  const pagato = Number(p.pagato ?? 0), resta = Math.max(Number(p.totale ?? 0) - pagato, 0), tassa = TASSA * persone * notti;
  const righe: [string, string][] = [['Codice', `<b>${esc(p.codice)}</b>`], ['Nido', esc(nido)], ['Arrivo', `${esc(data(p.arrivo))}<br><span style="color:#637861;font-size:13px">dalle 13:00 alle 19:30</span>`],
    ['Partenza', `${esc(data(p.partenza))}<br><span style="color:#637861;font-size:13px">entro le 11:00</span>`], ['Notti', String(notti)], ['Coccole', coccole], ['Totale', `<b>${euro(p.totale)}</b>`]];
  const conti = pagato
    ? `<b>Già pagato:</b> ${euro(pagato)} con carta (prima notte)<br><b>Al check-in:</b> ${euro(resta)} più la tassa di soggiorno, ${euro(tassa)} (${euro(TASSA)} a persona a notte)`
    : `Per confermare la data si paga la prima notte: Federica ti scrive a breve per il pagamento, con carta o bonifico. Il resto si salda al check-in, più la tassa di soggiorno (${euro(TASSA)} a persona a notte).`;
  // dati per la fattura (chiesti dal sito): indirizzo, CAP, città, provincia, paese, codice fiscale
  const ft = (p.fattura ?? {}) as Record<string, string>;
  const fattura = ft.indirizzo ? [esc(ft.indirizzo), esc([ft.cap, ft.citta].filter(Boolean).join(' ') + (ft.provincia ? ` (${ft.provincia})` : '') + (ft.paese && ft.paese !== 'Italia' ? `, ${ft.paese}` : '')),
    ft.codice_fiscale ? `Codice fiscale <b>${esc(ft.codice_fiscale)}</b>` : ''].filter(Boolean).join('<br>') : '';
  const wa = (num: string, testo = '') => `https://wa.me/${num}${testo ? '?text=' + encodeURIComponent(testo) : ''}`;
  const esiti: Record<string, string> = {};
  ANTEPRIMA = anteprima ? [] : null;
  if (p.email) {
    try {
      const nomeOspite = (p.ospite_nome ?? '').trim().split(' ')[0];
      await invia(chiave, prova ? 'delivered@resend.dev' : p.email, `Prenotazione confermata: ${data(p.arrivo)} (${p.codice})`, pagina({
        anteprima: `${nido}, dal ${data(p.arrivo)} al ${data(p.partenza)}. Codice ${p.codice}.`,
        foto: true,
        titolo: nomeOspite ? `${nomeOspite}, il tuo nido ti aspetta` : 'Il tuo nido ti aspetta',
        intro: 'La prenotazione è confermata. Qui sotto trovi tutti i dettagli: tieni questa email, ti servirà il codice.',
        righe, riquadro: conti,
        bottoni: [{ testo: 'Apri in Google Maps', link: MAPPA, pieno: true }, { testo: 'Scrivi a Federica su WhatsApp', link: wa('393515987323', `Ciao Federica, sono ${p.ospite_nome ?? ''}, prenotazione ${p.codice}`) }],
        testo: `<p style="margin:0 0 12px">Siamo in Via Zimone 43, frazione Rolle, Viverone (BI). Per il navigatore usa <b>Via Pozzo Rolle 43</b>, che porta proprio all’ingresso.</p>
          <p style="margin:0 0 12px">Ti chiediamo di comunicare l’orario di arrivo il giorno prima. Per qualsiasi cosa rispondi a questa email o scrivi a Federica al 351 598 7323.</p>
          <p style="margin:0 0 8px;color:#637861;font-size:13px">Cancellazione gratuita fino alle 13:00 del quinto giorno prima del check-in.</p>`,
      }), FEDERICA);
      esiti.ospite = 'inviata';
    } catch (e) { esiti.ospite = String((e as Error).message ?? e); }
  }
  if (!(prova && !ANTEPRIMA)) {
    try {
      const tel = String(p.telefono ?? '').replace(/[^0-9]/g, ''), telWa = tel.length === 10 && tel.startsWith('3') ? '39' + tel : tel;
      await invia(chiave, FEDERICA, `Nuova prenotazione dal sito: ${nido}, ${data(p.arrivo)}${pagato ? ', pagata' : ''}`, pagina({
        anteprima: `${p.ospite_nome ?? 'Un ospite'} · ${nido} · ${data(p.arrivo)} · ${euro(p.totale)}`,
        titolo: pagato ? 'Nuova prenotazione, prima notte pagata' : 'Nuova prenotazione dal sito',
        intro: `<b>${esc(p.ospite_nome)}</b> ha prenotato ${esc(nido)} per ${notti === 1 ? '1 notte' : notti + ' notti'}. Le date sono già chiuse sul sito; Smoobu e Airbnb si aggiornano da soli.`,
        righe: [['Ospite', esc(p.ospite_nome)], ['Email', p.email ? `<a href="mailto:${esc(p.email)}" style="color:#3E5C3B">${esc(p.email)}</a>` : '-'], ['Telefono', esc(p.telefono ?? '-')], ...(fattura ? [['Dati fattura', fattura]] as [string, string][] : []), ...righe, ...(p.note ? [['Note', esc(p.note)]] as [string, string][] : [])],
        riquadro: conti,
        bottoni: [{ testo: 'Apri il gestionale', link: SITO + 'gestionale/', pieno: true }, ...(telWa ? [{ testo: 'Scrivi all’ospite su WhatsApp', link: wa(telWa, `Ciao ${(p.ospite_nome ?? '').split(' ')[0]}, sono Federica del Nido tra gli Ulivi`) }] : [])],
        testo: '<p style="margin:0 0 8px;color:#637861;font-size:13px">Se rispondi a questa email, la risposta arriva direttamente all’ospite.</p>',
      }), p.email || undefined);
      esiti.federica = 'inviata';
    } catch (e) { esiti.federica = String((e as Error).message ?? e); }
  }
  if (ANTEPRIMA) return Response.json({ anteprima: ANTEPRIMA });
  return Response.json(esiti);
});
