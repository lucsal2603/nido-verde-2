// Funzione Supabase "smoobu" — PREPARATA, NON ANCORA PUBBLICATA (istruzioni in supabase/SMOOBU.md)
//  · POST /smoobu/sincronizza   (chiave del timer) → legge da Smoobu le prenotazioni dei prossimi 2 anni e le scrive nel sito
//  · POST /smoobu/invia         (chiave del timer) → svuota la coda: manda a Smoobu prenotazioni, chiusure e annullamenti del sito
//  · POST /smoobu/prezzi        (chiave del timer) → facoltativo: manda a Smoobu il prezzo di ogni notte in stagione
//  · POST /smoobu/appartamenti  (chiave del timer) → elenca gli appartamenti di Smoobu (per collegarli ai Nidi), non cambia nulla
//  · POST /smoobu/webhook?k=…   (chiamata da Smoobu) → una prenotazione è cambiata su Smoobu: la si rilegge e la si aggiorna qui
// Chiavi (tabella privata "segreti", mai nel codice):
//  'smoobu' = API key · 'smoobu_segreto' = API secret (firma HMAC) · 'smoobu_webhook' = parola segreta nel link del webhook
//  · facoltative: 'smoobu_canale_sito' (canale per le nostre prenotazioni, di serie 70 "Homepage"),
//    'smoobu_canale_chiusure' (canale per le date chiuse, di serie 11 "Blocked channel")
// Senza chiave 'smoobu' la funzione risponde { attivo: false } e non fa nulla.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const BASE = 'https://login.smoobu.com';
const EMAIL_NIDO = 'federica@ilnidotragliulivi.com';
/* la nota per Smoobu: codice, canale, note dell'ospite e i dati per la fattura chiesti dal sito */
function notaSmoobu(p: any) {
  const f = p.fattura ?? {};
  const fattura = f.indirizzo ? `Fattura: ${[f.indirizzo, [f.cap, f.citta].filter(Boolean).join(' ') + (f.provincia ? ` (${f.provincia})` : ''), f.paese, f.codice_fiscale ? 'CF ' + f.codice_fiscale : ''].filter(Boolean).join(', ')}` : '';
  return `[NV:${p.id}] ` + [`${p.codice ?? ''} · canale ${p.canale}`, p.note, fattura].filter(Boolean).join(' · ');
}
const GIORNI = 730;                  // quanto avanti si legge: 2 anni
const MAX_TENTATIVI = 8;             // poi la riga resta in coda con l'errore, da guardare a mano

// le chiavi si rileggono a ogni richiesta: così, tolta la chiave, il collegamento si spegne subito
async function chiavi() {
  const { data, error } = await db.from('segreti').select('chiave, valore')
    .in('chiave', ['timer', 'smoobu', 'smoobu_segreto', 'smoobu_webhook', 'smoobu_canale_sito', 'smoobu_canale_chiusure']);
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r) => [r.chiave, r.valore])) as Record<string, string>;
}
const messaggio = (e: unknown) => (e as { message?: string })?.message ?? String(e);
const oggi = () => new Date().toISOString().slice(0, 10);
const piuGiorni = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// ── chiamate a Smoobu con firma HMAC (la vecchia intestazione "Api-Key" non funziona più dal 31/10/2026) ──
// Firma = Base64(HMAC-SHA256(segreto, METODO \n percorso \n query ordinata \n ora \n nonce \n sha256(corpo) \n API key))
class ErroreSmoobu extends Error { constructor(public stato: number, public corpo: unknown) { super(`Smoobu ${stato}: ${JSON.stringify(corpo)}`); } }
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const esadecimale = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const base64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const aspetta = (ms: number) => new Promise((r) => setTimeout(r, ms));

function smoobu(k: Record<string, string>) {
  const chiave = k.smoobu, segreto = k.smoobu_segreto;
  return async function chiama(metodo: string, percorso: string, query: Record<string, string | number | boolean> = {}, corpo?: unknown, giro = 0): Promise<any> {
    const qs = Object.entries(query).map(([a, b]) => [rfc3986(a), rfc3986(String(b))]).sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : 1)
      .map(([a, b]) => `${a}=${b}`).join('&');
    const testo = corpo === undefined ? '' : JSON.stringify(corpo);
    const ora = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const nonce = crypto.randomUUID();
    const hash = esadecimale(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(testo)));
    const firma = [metodo, percorso, qs, ora, nonce, hash, chiave].join('\n');
    const cifra = await crypto.subtle.importKey('raw', new TextEncoder().encode(segreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const r = await fetch(BASE + percorso + (qs ? '?' + qs : ''), {
      method: metodo,
      headers: {
        'X-API-Key': chiave, 'X-Timestamp': ora, 'X-Nonce': nonce,
        'X-Signature': base64(await crypto.subtle.sign('HMAC', cifra, new TextEncoder().encode(firma))),
        'Accept': 'application/json', ...(testo ? { 'Content-Type': 'application/json' } : {}),
      },
      body: testo || undefined,
    });
    // troppe richieste (limite: 700 al minuto): si aspetta la fine della finestra, una volta sola e al massimo 20 secondi
    if (r.status === 429 && giro === 0) {
      const fino = Number(r.headers.get('X-RateLimit-Retry-After') ?? 0) * 1000;
      await aspetta(Math.min(Math.max(fino - Date.now(), 1000), 20000));
      return chiama(metodo, percorso, query, corpo, 1);
    }
    const risposta = await r.text();
    let json: unknown = risposta;
    try { json = risposta ? JSON.parse(risposta) : {}; } catch { /* resta testo */ }
    if (!r.ok) throw new ErroreSmoobu(r.status, json);
    return json;
  };
}

// ── da prenotazione Smoobu a riga per smoobu_importa (vedi 007_smoobu.sql) ──
function canaleDa(nome: string) {
  const n = nome.toLowerCase();
  if (n.includes('airbnb')) return 'airbnb';
  if (n.includes('booking.com')) return 'booking';
  if (n.includes('vrbo') || n.includes('homeaway')) return 'vrbo';
  return 'smoobu';
}
function traduci(b: any) {
  const canaleNome = String(b?.channel?.name ?? '');
  const nota = String(b?.notice ?? '');
  const nostra = nota.match(/\[NV:([0-9a-f-]{36})\]/i);
  const persone = Number(b?.adults ?? 0) + Number(b?.children ?? 0);
  return {
    smoobu_id: b?.id, appartamento: b?.apartment?.id, arrivo: b?.arrival, partenza: b?.departure,
    annullata: b?.type === 'cancellation',
    bloccata: b?.['is-blocked-booking'] === true || /blocked/i.test(canaleNome),
    canale: canaleDa(canaleNome), canale_nome: canaleNome,
    // senza l'opzione "Guest Data (PII)" sulla chiave, Smoobu manda nome/email/telefono vuoti
    ospite: (b?.['guest-name'] || [b?.firstname, b?.lastname].filter(Boolean).join(' ') || '').trim() || null,
    email: b?.email || null, telefono: b?.phone || null, persone: persone || null,
    totale: typeof b?.price === 'number' ? b.price : null, riferimento: b?.['reference-id'] || null,
    nostra: nostra ? nostra[1].toLowerCase() : null,
  };
}

// ── Smoobu → sito: lettura completa dei prossimi 2 anni ──
async function sincronizza(chiama: ReturnType<typeof smoobu>) {
  const dal = oggi(), al = piuGiorni(dal, GIORNI);
  const eventi: unknown[] = [];
  let pagina = 1, pagine = 1;
  do {
    const r = await chiama('GET', '/api/reservations', { from: dal, to: al, showCancellation: true, page: pagina, pageSize: 100 });
    for (const b of r?.bookings ?? []) eventi.push(traduci(b));
    pagine = Number(r?.page_count ?? 1);
    pagina++;
  } while (pagina <= pagine && pagina <= 50);
  const completa = pagina > pagine;   // solo se si sono lette tutte le pagine si annullano le "sparite"
  const { data, error } = await db.rpc('smoobu_importa', { p_eventi: eventi, p_completa: completa, p_dal: dal, p_al: al });
  if (error) throw error;
  return { lette: eventi.length, completa, ...data };
}

// ── sito → Smoobu: svuota la coda ──
async function invia(chiama: ReturnType<typeof smoobu>, k: Record<string, string>) {
  const canaleSito = Number(k.smoobu_canale_sito || 70), canaleChiusure = Number(k.smoobu_canale_chiusure || 11);
  const { data: mappa, error: e1 } = await db.from('smoobu_appartamenti').select('nido_id, appartamento');
  if (e1) throw e1;
  const appartamento = Object.fromEntries((mappa ?? []).map((m) => [m.nido_id, Number(m.appartamento)]));
  const { data: coda, error: e2 } = await db.from('smoobu_coda').select('*').is('fatta_il', null)
    .lte('prossimo_tentativo', new Date().toISOString()).lt('tentativi', MAX_TENTATIVI).order('id').limit(50);
  if (e2) throw e2;
  const esiti = { mandate: 0, aggiornate: 0, annullate: 0, nulla: 0, errori: 0, conflitti: 0 };

  for (const c of coda ?? []) {
    try {
      const { data: p, error } = await db.from('prenotazioni').select('*').eq('id', c.prenotazione_id).maybeSingle();
      if (error) throw error;
      const idSmoobu: number | null = p ? p.smoobu_id : c.smoobu_id;
      const app = p ? appartamento[p.nido_id] : undefined;
      // va tenuta su Smoobu se: è nostra, valida, non ancora finita, su un Nido collegato
      const serve = !!p && !p.smoobu_importata && !p.uid_esterno && p.tipo !== 'esterna' && !!app
        && ['confermata', 'da_confermare', 'in_attesa_pagamento'].includes(p.stato) && p.partenza >= oggi();
      const inviata = p?.smoobu_inviata as { appartamento?: number; arrivo?: string; partenza?: string } | null;
      const uguale = !!inviata && inviata.appartamento === app && inviata.arrivo === p?.arrivo && inviata.partenza === p?.partenza;

      if (idSmoobu && (!serve || !uguale)) {
        // annullata/cancellata qui, oppure cambiate le date o il Nido (su Smoobu le date non si cambiano): si annulla là
        try { await chiama('DELETE', `/api/reservations/${idSmoobu}`); }
        catch (e) { if (!(e instanceof ErroreSmoobu && e.stato === 404)) throw e; }   // già sparita: va bene così
        if (p) { const { error: e } = await db.rpc('smoobu_segna_inviata', { p_id: p.id, p_smoobu_id: null, p_inviata: null }); if (e) throw e; }
        esiti.annullate++;
      }
      if (serve && (!idSmoobu || !uguale)) {
        const chiusura = p.tipo === 'chiusura';
        const [nome, ...cognome] = String(p.ospite_nome || 'Ospite').trim().split(/\s+/);
        const corpo: Record<string, unknown> = {
          arrivalDate: p.arrivo, departureDate: p.partenza, apartmentId: app,
          channelId: chiusura ? canaleChiusure : canaleSito,
          firstName: chiusura ? 'Chiuso' : nome, lastName: chiusura ? 'Il Nido' : (cognome.join(' ') || '-'),
          // Smoobu vuole sempre un'email: per le chiusure e per chi ha prenotato a voce senza email si mette quella del Nido
          email: (!chiusura && p.email) || EMAIL_NIDO,
          // il segno [NV:id] permette di riconoscere la prenotazione come nostra anche se la risposta andasse persa
          notice: chiusura ? `[NV:${p.id}] Date chiuse dal sito` : notaSmoobu(p),
        };
        if (!chiusura) Object.assign(corpo, {
          phone: p.telefono || undefined, adults: p.persone || undefined,
          price: p.totale == null ? undefined : Number(p.totale), language: 'it',
        });
        try {
          const r = await chiama('POST', '/api/reservations', {}, corpo);
          const { error: e } = await db.rpc('smoobu_segna_inviata', { p_id: p.id, p_smoobu_id: r.id,
            p_inviata: { appartamento: app, arrivo: p.arrivo, partenza: p.partenza } });
          if (e) throw e;
          esiti.mandate++;
        } catch (e) {
          // Smoobu ha già qualcosa in quelle notti (es. Airbnb nello stesso istante): non si riprova, si segnala a Federica
          if (e instanceof ErroreSmoobu && e.stato === 400) {
            await db.from('conflitti').upsert({ nido_id: p.nido_id, arrivo: p.arrivo, partenza: p.partenza, canale: 'smoobu',
              uid_esterno: 'smoobu-invio:' + p.id, dettaglio: `Smoobu non accetta ${p.codice ?? 'la chiusura'}: ${JSON.stringify(e.corpo).slice(0, 300)}` },
              { onConflict: 'nido_id,uid_esterno', ignoreDuplicates: true });
            await db.from('smoobu_coda').update({ fatta_il: new Date().toISOString(), ultimo_errore: e.message.slice(0, 500) }).eq('id', c.id).eq('modifiche', c.modifiche);
            esiti.conflitti++;
            continue;
          }
          throw e;
        }
      } else if (serve && idSmoobu && uguale && p.tipo === 'prenotazione') {
        // stesse date: si aggiornano solo i dati dell'ospite, il prezzo e la nota
        await chiama('PUT', `/api/reservations/${idSmoobu}`, {}, {
          guestName: p.ospite_nome || undefined, guestEmail: p.email || undefined, guestPhone: p.telefono || undefined,
          adults: p.persone || undefined, price: p.totale == null ? undefined : Number(p.totale),
          notice: notaSmoobu(p),
        });
        esiti.aggiornate++;
      } else if (!idSmoobu) esiti.nulla++;
      // si chiude la riga solo se intanto non sono arrivate altre modifiche (altrimenti resta aperta e si rifà al giro dopo)
      await db.from('smoobu_coda').update({ fatta_il: new Date().toISOString(), ultimo_errore: null }).eq('id', c.id).eq('modifiche', c.modifiche);
    } catch (e) {
      // errore passeggero (rete, Smoobu giù…): si riprova più tardi, aspettando sempre di più (2, 4, 8… minuti)
      const t = c.tentativi + 1;
      await db.from('smoobu_coda').update({ tentativi: t, ultimo_errore: messaggio(e).slice(0, 500),
        prossimo_tentativo: new Date(Date.now() + 2 ** t * 60000).toISOString() }).eq('id', c.id);
      esiti.errori++;
    }
  }
  return esiti;
}

// ── facoltativo: prezzi del sito → Smoobu (che li passa ai canali con la sincronizzazione prezzi attiva) ──
async function prezzi(chiama: ReturnType<typeof smoobu>) {
  const { data: mappa, error: e1 } = await db.from('smoobu_appartamenti').select('appartamento');
  if (e1) throw e1;
  if (!mappa?.length) return { mandati: 0, motivo: 'nessun Nido collegato' };
  const { data: listino, error: e2 } = await db.rpc('smoobu_listino', { p_giorni: 365 });
  if (e2) throw e2;
  // notti consecutive con lo stesso prezzo diventano un intervallo "dal:al"
  const perPrezzo = new Map<number, string[]>();
  let inizio = '', fine = '', prezzo = NaN;
  const chiudi = () => { if (inizio) (perPrezzo.get(prezzo) ?? perPrezzo.set(prezzo, []).get(prezzo)!).push(inizio === fine ? inizio : `${inizio}:${fine}`); };
  for (const r of listino ?? []) {
    const p = Number(r.prezzo);
    if (inizio && p === prezzo && r.giorno === piuGiorni(fine, 1)) { fine = r.giorno; continue; }
    chiudi(); inizio = fine = r.giorno; prezzo = p;
  }
  chiudi();
  const operations = [...perPrezzo].filter(([p]) => p > 0).map(([p, dates]) => ({ dates, daily_price: p }));
  if (!operations.length) return { mandati: 0, motivo: 'listino vuoto' };
  await chiama('POST', '/api/rates', {}, { apartments: mappa.map((m) => Number(m.appartamento)), operations });
  return { mandati: listino?.length ?? 0, intervalli: operations.reduce((n, o) => n + o.dates.length, 0) };
}

// ── webhook: Smoobu avvisa che una prenotazione è nuova/cambiata/annullata ──
// Smoobu non firma i webhook: si accetta solo il link con la parola segreta, e comunque non ci si fida del contenuto:
// si rilegge la prenotazione direttamente da Smoobu (con la firma HMAC) prima di scrivere qualcosa.
async function webhook(chiama: ReturnType<typeof smoobu>, corpo: any) {
  const azione = String(corpo?.action ?? '');
  if (!['newReservation', 'updateReservation', 'cancelReservation', 'deleteReservation'].includes(azione)) return { ignorato: azione };
  const id = Number(corpo?.data?.id);
  if (!Number.isInteger(id) || id <= 0) return { ignorato: 'id mancante' };
  let evento;
  try { evento = traduci(await chiama('GET', `/api/reservations/${id}`)); }
  catch (e) {
    if (!(e instanceof ErroreSmoobu && e.stato === 404)) throw e;
    evento = { smoobu_id: id, annullata: true };   // non esiste più su Smoobu: annullata
  }
  const { data, error } = await db.rpc('smoobu_importa', { p_eventi: [evento], p_completa: false });
  if (error) throw error;
  return { azione, ...data };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Metodo non ammesso', { status: 405 });
  const url = new URL(req.url);
  const azione = url.pathname.split('/').filter(Boolean).pop() ?? '';
  let k: Record<string, string>;
  try { k = await chiavi(); } catch { return new Response('Errore', { status: 500 }); }

  if (azione === 'webhook') {
    // il webhook non porta la chiave del timer: vale solo la parola segreta nel link
    if (!k.smoobu_webhook || url.searchParams.get('k') !== k.smoobu_webhook) return new Response('Non trovato', { status: 404 });
    if (!k.smoobu || !k.smoobu_segreto) return Response.json({ attivo: false });
    let corpo: unknown = null;
    try { corpo = await req.json(); } catch { return Response.json({ ignorato: 'corpo non valido' }); }
    try { return Response.json(await webhook(smoobu(k), corpo)); }
    catch (e) {
      // si risponde comunque 200: la lettura periodica recupera quello che si è perso
      console.error('webhook smoobu', messaggio(e));
      return Response.json({ errore: messaggio(e) });
    }
  }

  // tutto il resto: solo il timer del database (o chi ha la sua chiave)
  const auth = req.headers.get('Authorization') ?? '';
  if (!k.timer || auth !== `Bearer ${k.timer}`) return new Response('Non autorizzato', { status: 401 });
  if (!k.smoobu) return Response.json({ attivo: false });
  if (!k.smoobu_segreto) return Response.json({ attivo: false, motivo: "manca 'smoobu_segreto' (API secret) in segreti" });
  const chiama = smoobu(k);
  try {
    if (azione === 'sincronizza') return Response.json({ attivo: true, ...(await sincronizza(chiama)) });
    if (azione === 'invia') return Response.json({ attivo: true, ...(await invia(chiama, k)) });
    if (azione === 'prezzi') return Response.json({ attivo: true, ...(await prezzi(chiama)) });
    if (azione === 'appartamenti') return Response.json({ attivo: true, ...(await chiama('GET', '/api/apartments')) });
  } catch (e) {
    return Response.json({ attivo: true, errore: messaggio(e) }, { status: 502 });
  }
  return new Response('Non trovato', { status: 404 });
});
