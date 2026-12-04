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
const SITO = 'https://lucsal2603.github.io/nido-verde-2/';   // da cambiare con il dominio quando il sito si sposta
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

function pagina(titolo: string, righe: [string, string][], testo: string) {
  return `<!doctype html><html lang="it"><body style="margin:0;background:#EEF0E8;font-family:Helvetica,Arial,sans-serif;color:#1F2A1F">
  <div style="max-width:560px;margin:0 auto;padding:32px 24px">
    <p style="font-family:Georgia,serif;font-style:italic;color:#637861;margin:0 0 8px">Il Nido tra gli Ulivi</p>
    <h1 style="font-family:Georgia,serif;font-weight:400;font-size:28px;margin:0 0 20px">${esc(titolo)}</h1>
    <table style="width:100%;border-collapse:collapse;background:#fff;border-radius:12px">${righe.map(([k, v]) => `<tr><td style="padding:10px 14px;color:#637861;font-size:14px;border-bottom:1px solid #EEF0E8">${esc(k)}</td><td style="padding:10px 14px;font-size:15px;border-bottom:1px solid #EEF0E8">${v}</td></tr>`).join('')}</table>
    <div style="font-size:15px;line-height:1.55;margin-top:20px">${testo}</div>
  </div></body></html>`;
}

async function invia(chiave: string, a: string, oggetto: string, html: string, rispondiA?: string) {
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
  const { id, prova } = await req.json().catch(() => ({}));   // prova: manda solo all'indirizzo di prova di Resend, niente a Federica
  const { data: p, error } = await db.from('prenotazioni').select('*, nidi(nome, sottotitolo)').eq('id', id).maybeSingle();
  if (error || !p) return Response.json({ errore: 'prenotazione non trovata' }, { status: 404 });
  if (p.canale !== 'sito' || p.tipo !== 'prenotazione' || p.stato !== 'confermata') return Response.json({ saltata: true });

  const nido = `${p.nidi?.nome ?? p.nido_id}${p.nidi?.sottotitolo ? ' · ' + p.nidi.sottotitolo : ''}`;
  const coccole = (p.extra as { nome?: string; prezzo?: number }[] ?? []).map((x) => `${esc(x.nome)} (${euro(x.prezzo)})`).join('<br>') || 'Nessuna';
  const notti = Math.round((Date.parse(p.partenza) - Date.parse(p.arrivo)) / 864e5), persone = p.persone ?? 2;
  const pagato = Number(p.pagato ?? 0), resta = Math.max(Number(p.totale ?? 0) - pagato, 0), tassa = TASSA * persone * notti;
  const righe: [string, string][] = [['Codice', `<b>${esc(p.codice)}</b>`], ['Nido', esc(nido)], ['Arrivo', esc(data(p.arrivo))], ['Partenza', esc(data(p.partenza))], ['Coccole', coccole], ['Totale', `<b>${euro(p.totale)}</b>`],
    ...(pagato ? [['Già pagato', `${euro(pagato)} con carta (prima notte)`], ['Al check-in', `${euro(resta)} + tassa di soggiorno ${euro(tassa)}`]] as [string, string][] : [])];
  const pagamento = pagato
    ? `<p>Hai già pagato la prima notte. Al check-in si salda il resto, ${euro(resta)}, più la tassa di soggiorno (${euro(TASSA)} a persona a notte, ${euro(tassa)} in tutto).</p>`
    : `<p>Per confermare la data si paga la prima notte: Federica ti scrive a breve per il pagamento, con carta o bonifico. Il resto si salda al check-in, più la tassa di soggiorno (${euro(TASSA)} a persona a notte).</p>`;
  const esiti: Record<string, string> = {};
  if (p.email) {
    try {
      await invia(chiave, prova ? 'delivered@resend.dev' : p.email, `Prenotazione confermata: ${data(p.arrivo)} (${p.codice})`, pagina(`Ciao ${(p.ospite_nome ?? '').split(' ')[0]}, il tuo nido ti aspetta`, righe,
        `${pagamento}
         <p>Check-in dalle 13:00 alle 19:30, check-out entro le 11:00. Ti chiediamo di comunicare l’orario di arrivo il giorno prima.</p>
         <p>Siamo in Via Zimone 43, frazione Rolle, Viverone (BI). Per il navigatore usa <b>Via Pozzo Rolle 43</b>, che porta proprio all’ingresso: <a href="${MAPPA}" style="color:#3E5C3B">apri in Google Maps</a>.</p>
         <p>Per qualsiasi cosa rispondi a questa email o scrivi a Federica su WhatsApp al 351 598 7323.</p>
         <p style="color:#637861;font-size:13px">Cancellazione gratuita fino alle 13:00 del quinto giorno prima del check-in. <a href="${SITO}condizioni.html" style="color:#637861">Condizioni di prenotazione</a></p>`), FEDERICA);
      esiti.ospite = 'inviata';
    } catch (e) { esiti.ospite = String((e as Error).message ?? e); }
  }
  if (prova) return Response.json(esiti);
  try {
    await invia(chiave, FEDERICA, `Nuova prenotazione dal sito: ${nido}, ${data(p.arrivo)}${pagato ? ', pagata' : ''}`, pagina(pagato ? 'Nuova prenotazione, prima notte pagata' : 'Nuova prenotazione dal sito', [...righe,
      ['Ospite', esc(p.ospite_nome)], ['Email', esc(p.email)], ['Telefono', esc(p.telefono)], ['Note', esc(p.note ?? '')]],
      '<p>La trovi nel gestionale, in Calendario e prenotazioni.</p>'), p.email || undefined);
    esiti.federica = 'inviata';
  } catch (e) { esiti.federica = String((e as Error).message ?? e); }
  return Response.json(esiti);
});
