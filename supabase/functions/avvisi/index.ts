// Funzione Supabase "avvisi": quando qualcuno prenota dal sito manda due email
//  · all'ospite: il riepilogo (codice, nido, date, coccole, totale, orari, come arrivare)
//  · a Federica: "nuova prenotazione dal sito", con i recapiti dell'ospite
// La chiama il database (trigger in 008_avvisi.sql) con la chiave del timer. Le email partono con Resend
// (https://resend.com) dall'indirizzo del dominio: la chiave sta nella tabella privata "segreti" (chiave 'resend').
// Finché la chiave non c'è, la funzione risponde { attivo: false } e non fa niente.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const MITTENTE = 'Il Nido tra gli Ulivi <prenotazioni@ilnidotragliulivi.com>';
const FEDERICA = 'federica@ilnidotragliulivi.com';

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
  const { id } = await req.json().catch(() => ({}));
  const { data: p, error } = await db.from('prenotazioni').select('*, nidi(nome, sottotitolo)').eq('id', id).maybeSingle();
  if (error || !p) return Response.json({ errore: 'prenotazione non trovata' }, { status: 404 });
  if (p.canale !== 'sito' || p.tipo !== 'prenotazione') return Response.json({ saltata: true });

  const nido = `${p.nidi?.nome ?? p.nido_id}${p.nidi?.sottotitolo ? ' · ' + p.nidi.sottotitolo : ''}`;
  const coccole = (p.extra as { nome?: string; prezzo?: number }[] ?? []).map((x) => `${esc(x.nome)} (${euro(x.prezzo)})`).join('<br>') || 'Nessuna';
  const righe: [string, string][] = [['Codice', `<b>${esc(p.codice)}</b>`], ['Nido', esc(nido)], ['Arrivo', esc(data(p.arrivo))], ['Partenza', esc(data(p.partenza))], ['Coccole', coccole], ['Totale', `<b>${euro(p.totale)}</b>`]];
  const esiti: Record<string, string> = {};
  if (p.email) {
    try {
      await invia(chiave, p.email, `La tua notte al Nido: ${data(p.arrivo)} (${p.codice})`, pagina(`Ciao ${p.ospite_nome ?? ''}, ti aspettiamo!`, righe,
        `<p>Check-in dalle 13:00 alle 19:30, check-out entro le 11:00. Ti chiediamo di comunicare l’orario di arrivo il giorno prima.</p>
         <p>Per il navigatore usa <b>Via Pozzo Rolle 43, Viverone (BI)</b>, che porta proprio all’ingresso.</p>
         <p>Per qualsiasi cosa rispondi a questa email o scrivi a Federica su WhatsApp al 351 598 7323.</p>
         <p style="color:#637861;font-size:13px">Le condizioni di prenotazione sono su ilnidotragliulivi.com/condizioni.html</p>`), FEDERICA);
      esiti.ospite = 'inviata';
    } catch (e) { esiti.ospite = String((e as Error).message ?? e); }
  }
  try {
    await invia(chiave, FEDERICA, `Nuova prenotazione dal sito: ${nido}, ${data(p.arrivo)}`, pagina('Nuova prenotazione dal sito', [...righe,
      ['Ospite', esc(p.ospite_nome)], ['Email', esc(p.email)], ['Telefono', esc(p.telefono)], ['Note', esc(p.note ?? '')]],
      '<p>La trovi nel gestionale, in Calendario e prenotazioni.</p>'), p.email || undefined);
    esiti.federica = 'inviata';
  } catch (e) { esiti.federica = String((e as Error).message ?? e); }
  return Response.json(esiti);
});
