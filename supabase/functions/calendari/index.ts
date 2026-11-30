// Funzione Supabase "calendari"
//  · GET  /calendari?nido=skyroom&k=CHIAVE  → il calendario .ics del Nido, da incollare su Airbnb (passaggio 2)
//  · POST /calendari  (con la chiave del timer) → legge i calendari di Airbnb/Booking e aggiorna le prenotazioni
// Le chiavi e i link di Airbnb stanno in tabelle private del database, mai nel codice.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { leggiIcs } from './ics.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
// le chiavi stanno nella tabella privata "segreti": la parte segreta del link da dare ad Airbnb e la chiave del timer
let chiavi: Record<string, string> | null = null;
async function chiave(nome: string) {
  if (!chiavi) {
    const { data, error } = await db.from('segreti').select('chiave, valore');
    if (error || !data?.length) return '';   // non si memorizza una lettura fallita: si riprova alla richiesta dopo
    chiavi = Object.fromEntries(data.map((r) => [r.chiave, r.valore]));
  }
  return chiavi[nome] ?? '';
}

async function sincronizza() {
  const { data: calendari, error } = await db.from('calendari_esterni').select('nido_id, canale, url');
  if (error) throw error;
  const esiti: Record<string, unknown> = {};
  for (const c of calendari ?? []) {
    const etichetta = `${c.nido_id}/${c.canale}`;
    try {
      const r = await fetch(c.url, { headers: { 'User-Agent': 'IlNidoTraGliUlivi-Calendario/1.0' } });
      if (!r.ok) throw new Error(`risposta ${r.status}`);
      const eventi = leggiIcs(await r.text());
      const { data, error: e } = await db.rpc('sincronizza_calendario', { p_nido: c.nido_id, p_canale: c.canale, p_eventi: eventi });
      if (e) throw e;
      esiti[etichetta] = data;
    } catch (e) {
      // se Airbnb non risponde, le prenotazioni già lette restano: si riprova al giro dopo
      esiti[etichetta] = { errore: (e as { message?: string })?.message ?? String(e) };
      await db.from('calendari_esterni').update({ ultimo_esito: `errore: ${(e as { message?: string })?.message ?? String(e)}` }).eq('nido_id', c.nido_id).eq('canale', c.canale);
    }
  }
  return esiti;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    const nido = url.searchParams.get('nido') ?? '';
    const k = await chiave('calendario');
    if (!k || url.searchParams.get('k') !== k || !/^[a-z0-9]+$/.test(nido)) return new Response('Non trovato', { status: 404 });
    const { data, error } = await db.rpc('calendario_ics', { p_nido: nido });
    if (error) return new Response('Errore', { status: 500 });
    return new Response(data, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  if (req.method === 'POST') {
    // solo il timer del database, con la sua chiave, può far partire la lettura
    const auth = req.headers.get('Authorization') ?? '';
    const t = await chiave('timer');
    if (!t || auth !== `Bearer ${t}`) return new Response('Non autorizzato', { status: 401 });
    return Response.json(await sincronizza());
  }
  return new Response('Metodo non ammesso', { status: 405 });
});
