// Funzione Supabase "calendari"
//  · GET  /calendari?nido=skyroom&k=CHIAVE  → il calendario .ics del Nido, da incollare su Airbnb (passaggio 2)
//  · POST /calendari  (con la chiave di servizio) → legge i calendari di Airbnb/Booking e aggiorna le prenotazioni
// Le chiavi e i link di Airbnb stanno nel database e nei segreti di Supabase, mai nel codice.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { leggiIcs } from './ics.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CHIAVE_ICS = Deno.env.get('CHIAVE_CALENDARIO') ?? '';   // parte segreta del link da dare ad Airbnb

async function sincronizza() {
  const { data: calendari, error } = await db.from('calendari_esterni').select('nido_id, canale, url');
  if (error) throw error;
  const esiti: Record<string, unknown> = {};
  for (const c of calendari ?? []) {
    const chiave = `${c.nido_id}/${c.canale}`;
    try {
      const r = await fetch(c.url, { headers: { 'User-Agent': 'IlNidoTraGliUlivi-Calendario/1.0' } });
      if (!r.ok) throw new Error(`risposta ${r.status}`);
      const eventi = leggiIcs(await r.text());
      const { data, error: e } = await db.rpc('sincronizza_calendario', { p_nido: c.nido_id, p_canale: c.canale, p_eventi: eventi });
      if (e) throw e;
      esiti[chiave] = data;
    } catch (e) {
      // se Airbnb non risponde, le prenotazioni già lette restano: si riprova al giro dopo
      esiti[chiave] = { errore: String(e) };
      await db.from('calendari_esterni').update({ ultimo_esito: `errore: ${String(e)}` }).eq('nido_id', c.nido_id).eq('canale', c.canale);
    }
  }
  return esiti;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === 'GET') {
    const nido = url.searchParams.get('nido') ?? '';
    if (!CHIAVE_ICS || url.searchParams.get('k') !== CHIAVE_ICS || !/^[a-z0-9]+$/.test(nido)) return new Response('Non trovato', { status: 404 });
    const { data, error } = await db.rpc('calendario_ics', { p_nido: nido });
    if (error) return new Response('Errore', { status: 500 });
    return new Response(data, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  if (req.method === 'POST') {
    // solo il timer interno di Supabase (o il gestionale) con la chiave di servizio può far partire la lettura
    const auth = req.headers.get('Authorization') ?? '';
    if (auth !== `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`) return new Response('Non autorizzato', { status: 401 });
    return Response.json(await sincronizza());
  }
  return new Response('Metodo non ammesso', { status: 405 });
});
