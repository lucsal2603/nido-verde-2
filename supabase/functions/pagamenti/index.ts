// Funzione Supabase "pagamenti": il pagamento con carta (Stripe) della prima notte.
//  · POST /pagamenti/checkout  { codice, email } (dal sito) → crea la pagina di pagamento di Stripe e ne dà l'indirizzo
//  · POST /pagamenti/annulla   { codice, email } (dal sito) → l'ospite è tornato indietro senza pagare: le notti si liberano
//  · POST /pagamenti/webhook   (chiamata da Stripe, firmata) → pagamento riuscito: la prenotazione diventa confermata
// Chiavi (tabella privata "segreti", mai nel codice): 'stripe' = chiave segreta/limitata, 'stripe_webhook' = segreto del webhook (whsec_…)
// Si paga solo se in impostazioni.regole c'è "pagamento_carta": true; altrimenti la funzione risponde { attivo: false }.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const SITO = 'https://lucsal2603.github.io/nido-verde-2/';
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const risposta = (d: unknown, status = 200) => Response.json(d, { status, headers: CORS });

async function chiavi() {
  const { data, error } = await db.from('segreti').select('chiave, valore').in('chiave', ['stripe', 'stripe_webhook']);
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r) => [r.chiave, r.valore])) as Record<string, string>;
}
async function acceso() {
  const { data } = await db.from('impostazioni').select('valore').eq('chiave', 'regole').maybeSingle();
  return data?.valore?.pagamento_carta === true;
}
/* Stripe vuole i dati come in un modulo: a[b][c]=… */
function modulo(o: Record<string, unknown>, pre = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined || v === null) continue;
    const nome = pre ? `${pre}[${k}]` : k;
    if (typeof v === 'object') modulo(v as Record<string, unknown>, nome, out); else out.append(nome, String(v));
  }
  return out;
}
async function stripe(chiave: string, metodo: string, percorso: string, corpo?: Record<string, unknown>) {
  const r = await fetch('https://api.stripe.com/v1' + percorso, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + chiave, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: corpo ? modulo(corpo) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error('Stripe: ' + (d?.error?.message ?? r.status));
  return d;
}
/* la prenotazione del sito che sta aspettando il pagamento, ritrovata con codice ed email (così nessuno tocca quelle degli altri) */
async function trova(codice: unknown, email: unknown) {
  if (typeof codice !== 'string' || typeof email !== 'string') return null;
  const { data } = await db.from('prenotazioni').select('*').eq('codice', codice.trim()).eq('email', email.trim().toLowerCase()).eq('canale', 'sito').maybeSingle();
  return data;
}
const dataBella = (d: string) => { const [a, m, g] = d.split('-').map(Number); return `${g} ${MESI[m - 1]} ${a}`; };

async function checkout(k: Record<string, string>, corpo: Record<string, unknown>) {
  const p = await trova(corpo.codice, corpo.email);
  if (!p) return risposta({ errore: 'NON_TROVATA' }, 404);
  if (p.stato === 'confermata' && p.pagato) return risposta({ gia_pagata: true });
  if (p.stato !== 'in_attesa_pagamento' || !p.scade_il || Date.parse(p.scade_il) < Date.now() + 60_000) return risposta({ errore: 'SCADUTA' }, 409);
  const { data: prezzo, error } = await db.rpc('prezzo_notte', { d: p.arrivo });
  if (error || !(Number(prezzo) > 0)) return risposta({ errore: 'PREZZO' }, 500);
  const { data: nido } = await db.from('nidi').select('nome').eq('id', p.nido_id).maybeSingle();
  // la pagina di Stripe scade prima delle notti tenute (almeno 30 minuti, regola di Stripe)
  const scade = Math.max(Math.floor(Date.parse(p.scade_il) / 1000) - 120, Math.floor(Date.now() / 1000) + 30 * 60 + 5);
  const s = await stripe(k.stripe, 'POST', '/checkout/sessions', {
    mode: 'payment', locale: 'it', customer_email: p.email, client_reference_id: p.id,
    payment_method_types: { 0: 'card' },
    line_items: { 0: { quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(Number(prezzo) * 100),
      product_data: { name: `Prima notte · ${nido?.nome ?? 'Il Nido'} · ${dataBella(p.arrivo)}`, description: `Prenotazione ${p.codice}. Il resto si salda al check-in.` } } } },
    metadata: { prenotazione: p.id, codice: p.codice },
    payment_intent_data: { description: `Il Nido tra gli Ulivi · ${p.codice} · prima notte`, metadata: { prenotazione: p.id, codice: p.codice } },
    expires_at: scade,
    success_url: `${SITO}?pagato=${encodeURIComponent(p.codice)}#prenota`,
    cancel_url: `${SITO}?pagamento=annullato&codice=${encodeURIComponent(p.codice)}#prenota`,
  });
  await db.from('prenotazioni').update({ stripe_sessione: s.id }).eq('id', p.id);
  return risposta({ url: s.url });
}

async function annulla(k: Record<string, string>, corpo: Record<string, unknown>) {
  const p = await trova(corpo.codice, corpo.email);
  if (!p || p.stato !== 'in_attesa_pagamento' || !p.scade_il) return risposta({ ok: true });
  // prima si chiude la pagina di Stripe (così non si può più pagare), poi si liberano le notti
  if (p.stripe_sessione) {
    try { await stripe(k.stripe, 'POST', `/checkout/sessions/${p.stripe_sessione}/expire`); }
    catch (e) {
      const s = await stripe(k.stripe, 'GET', `/checkout/sessions/${p.stripe_sessione}`).catch(() => null);
      if (s?.payment_status === 'paid') { await pagata(s); return risposta({ gia_pagata: true }); }
      console.error('annulla', String(e));
    }
  }
  await db.from('prenotazioni').update({ stato: 'annullata', note: [p.note, 'pagamento non completato'].filter(Boolean).join(' · ') })
    .eq('id', p.id).eq('stato', 'in_attesa_pagamento');
  return risposta({ ok: true });
}

/* pagamento riuscito: la prenotazione diventa confermata; se nel frattempo le notti sono state prese, lo si segnala */
async function pagata(s: any) {
  const id = s.metadata?.prenotazione ?? s.client_reference_id; if (!id) return;
  const { data: p } = await db.from('prenotazioni').select('*').eq('id', id).maybeSingle(); if (!p) return;
  if (p.pagato && p.stripe_sessione === s.id) return;   // già fatto (Stripe può mandare lo stesso avviso due volte)
  const euro = (s.amount_total ?? 0) / 100;
  const nota = [p.note?.replace(/ · pagamento non completato$/, ''), `pagata la prima notte con carta: ${euro} €`].filter(Boolean).join(' · ');
  const { error } = await db.from('prenotazioni').update({ stato: 'confermata', scade_il: null, pagato: euro, pagato_il: new Date().toISOString(), stripe_sessione: s.id, note: nota }).eq('id', p.id);
  if (error) {
    // le notti non sono più libere (caso rarissimo): la prenotazione resta annullata e Federica deve rimborsare
    await db.from('conflitti').insert({ nido_id: p.nido_id, arrivo: p.arrivo, partenza: p.partenza, canale: 'sito', uid_esterno: 'stripe:' + s.id,
      dettaglio: `${p.ospite_nome ?? 'Un ospite'} (${p.codice}) ha pagato ${euro} € con carta ma le notti non erano più libere: va rimborsato da Stripe` });
  }
}

async function firmaValida(segreto: string, intestazione: string, testo: string) {
  const t = intestazione.split(',').find((x) => x.startsWith('t='))?.slice(2), firme = intestazione.split(',').filter((x) => x.startsWith('v1=')).map((x) => x.slice(3));
  if (!t || !firme.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(segreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const atteso = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${t}.${testo}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return firme.some((f) => f.length === atteso.length && [...f].every((c, i) => c === atteso[i]));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return new Response('Metodo non ammesso', { status: 405, headers: CORS });
  const azione = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
  let k: Record<string, string>;
  try { k = await chiavi(); } catch { return risposta({ errore: 'CHIAVI' }, 500); }
  if (!k.stripe) return risposta({ attivo: false });

  if (azione === 'webhook') {
    const testo = await req.text();
    if (!k.stripe_webhook || !(await firmaValida(k.stripe_webhook, req.headers.get('Stripe-Signature') ?? '', testo))) return new Response('Firma non valida', { status: 400 });
    try {
      const ev = JSON.parse(testo), s = ev.data?.object;
      if ((ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') && s?.payment_status === 'paid') await pagata(s);
      if (ev.type === 'checkout.session.expired' && s?.metadata?.prenotazione) {
        const { data: p } = await db.from('prenotazioni').select('note').eq('id', s.metadata.prenotazione).maybeSingle();
        await db.from('prenotazioni').update({ stato: 'annullata', note: [p?.note, 'pagamento non completato'].filter(Boolean).join(' · ') })
          .eq('id', s.metadata.prenotazione).eq('stato', 'in_attesa_pagamento').eq('stripe_sessione', s.id);
      }
      return Response.json({ ricevuto: true });
    } catch (e) { console.error('webhook stripe', String(e)); return new Response('Errore', { status: 500 }); }
  }

  if (!(await acceso())) return risposta({ attivo: false });
  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { return risposta({ errore: 'CORPO' }, 400); }
  try {
    if (azione === 'checkout') return await checkout(k, corpo);
    if (azione === 'annulla') return await annulla(k, corpo);
  } catch (e) { console.error(azione, String(e)); return risposta({ errore: 'STRIPE' }, 502); }
  return risposta({ errore: 'NON_TROVATO' }, 404);
});
