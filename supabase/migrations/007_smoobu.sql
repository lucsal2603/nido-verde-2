-- Collegamento con Smoobu (channel manager): PREPARATO, NON ANCORA ATTIVO.
-- Si può applicare in qualsiasi momento: finché nella tabella "segreti" non c'è la chiave 'smoobu'
-- non succede nulla (nessuna coda, nessuna chiamata). Istruzioni complete in supabase/SMOOBU.md.
--
-- Come funziona, una volta attivo:
--  · sito e gestionale → Smoobu: ogni prenotazione/chiusura/annullamento nostro finisce in una coda
--    (smoobu_coda); la funzione "smoobu" la svuota e la manda a Smoobu (che la passa ad Airbnb ecc.).
--  · Smoobu → sito: la funzione "smoobu" legge le prenotazioni di Smoobu (Airbnb, Booking…) e le scrive
--    in prenotazioni con smoobu_importata = true. Quelle righe non tornano MAI in coda (niente giri a vuoto).
--  · La regola "niente doppie prenotazioni" (vincolo di esclusione) resta la verità del sito:
--    se Smoobu porta notti già prese qui, non si sovrascrive nulla, si segnala in "conflitti".

-- ── prenotazioni: il numero della prenotazione su Smoobu e da dove arriva ──
alter table public.prenotazioni add column if not exists smoobu_id bigint;
-- true = arrivata da Smoobu (Airbnb, Booking, date chiuse su Smoobu…): non si rimanda mai a Smoobu
alter table public.prenotazioni add column if not exists smoobu_importata boolean not null default false;
-- cosa abbiamo mandato a Smoobu l'ultima volta ({"appartamento": 123, "arrivo": "...", "partenza": "..."}):
-- serve a capire se le date sono cambiate (su Smoobu le date non si modificano: si annulla e si ricrea)
alter table public.prenotazioni add column if not exists smoobu_inviata jsonb;
create unique index if not exists prenotazioni_smoobu_id on public.prenotazioni (smoobu_id) where smoobu_id is not null;

-- nuovi canali possibili per le prenotazioni arrivate da Smoobu
alter table public.prenotazioni drop constraint if exists prenotazioni_canale_check;
alter table public.prenotazioni add constraint prenotazioni_canale_check
  check (canale in ('sito', 'telefono', 'whatsapp', 'email', 'di persona', 'airbnb', 'booking', 'gestionale', 'vrbo', 'smoobu'));

-- ── quale appartamento di Smoobu corrisponde a quale Nido (da compilare all'attivazione) ──
-- Gli id si leggono con POST /functions/v1/smoobu/appartamenti (vedi SMOOBU.md).
create table if not exists public.smoobu_appartamenti (
  nido_id        text primary key references public.nidi(id),
  appartamento   bigint not null unique,           -- id dell'appartamento su Smoobu
  nome_smoobu    text,                             -- solo promemoria: "Skyroom", "Starsbox"
  ultima_lettura timestamptz,
  ultimo_esito   text
);

-- ── coda verso Smoobu: una riga per prenotazione da allineare (le modifiche ravvicinate si accorpano) ──
create table if not exists public.smoobu_coda (
  id                 bigint generated always as identity primary key,
  prenotazione_id    uuid not null,                -- niente riferimento: la riga può essere stata cancellata (chiusure tolte)
  smoobu_id          bigint,                       -- solo per le righe cancellate: cosa annullare su Smoobu
  creata_il          timestamptz not null default now(),
  modifiche          int not null default 0,       -- sale a ogni nuova modifica: la funzione chiude la riga solo se nel frattempo non è cambiato nulla
  tentativi          int not null default 0,
  prossimo_tentativo timestamptz not null default now(),
  ultimo_errore      text,
  fatta_il           timestamptz
);
create unique index if not exists smoobu_coda_aperta on public.smoobu_coda (prenotazione_id) where fatta_il is null;
create index if not exists smoobu_coda_da_fare on public.smoobu_coda (prossimo_tentativo) where fatta_il is null;

-- ── il "grilletto": ogni modifica nostra a prenotazioni finisce in coda ──
-- Non fa nulla se: Smoobu non è attivo (manca la chiave), la modifica arriva da Smoobu stesso,
-- la riga è importata da Smoobu o dai vecchi calendari .ics, il Nido non è collegato a Smoobu.
create or replace function public.smoobu_metti_in_coda() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('smoobu.da_smoobu', true), '') = '1' then return null; end if;
  if not exists (select 1 from public.segreti where chiave = 'smoobu' and valore <> '') then return null; end if;
  if tg_op = 'DELETE' then
    -- riga cancellata (es. una notte chiusa riaperta dal gestionale): se era su Smoobu va annullata là.
    -- Delle righe importate si rimandano solo le chiusure (riaprire una data chiusa su Smoobu).
    if old.smoobu_id is null or old.stato = 'annullata' or (old.smoobu_importata and old.tipo <> 'chiusura') then return null; end if;
    insert into public.smoobu_coda (prenotazione_id, smoobu_id) values (old.id, old.smoobu_id)
      on conflict (prenotazione_id) where fatta_il is null
      do update set smoobu_id = excluded.smoobu_id, modifiche = smoobu_coda.modifiche + 1, tentativi = 0, prossimo_tentativo = now();
    return null;
  end if;
  if new.smoobu_importata or new.uid_esterno is not null or new.tipo = 'esterna' then return null; end if;
  if not exists (select 1 from public.smoobu_appartamenti where nido_id = new.nido_id) then return null; end if;
  -- cambi che non interessano Smoobu (es. solo smoobu_id o la data di modifica): nessuna coda
  if tg_op = 'UPDATE' and (new.nido_id, new.arrivo, new.partenza, new.stato, new.tipo, new.ospite_nome, new.email, new.telefono, new.persone, new.totale, new.note)
     is not distinct from (old.nido_id, old.arrivo, old.partenza, old.stato, old.tipo, old.ospite_nome, old.email, old.telefono, old.persone, old.totale, old.note) then
    return null;
  end if;
  insert into public.smoobu_coda (prenotazione_id) values (new.id)
    on conflict (prenotazione_id) where fatta_il is null
    do update set modifiche = smoobu_coda.modifiche + 1, tentativi = 0, prossimo_tentativo = now();
  return null;
end $$;

drop trigger if exists prenotazioni_smoobu on public.prenotazioni;
create trigger prenotazioni_smoobu after insert or update or delete on public.prenotazioni
  for each row execute function public.smoobu_metti_in_coda();

-- ── primo invio, all'attivazione: mette in coda tutte le nostre prenotazioni e chiusure future già esistenti ──
-- (il grilletto vede solo le modifiche successive). Da lanciare una volta sola, dopo aver collegato gli appartamenti.
create or replace function public.smoobu_accoda_esistenti() returns int
language sql security definer set search_path = public as $$
  with nuove as (
    insert into public.smoobu_coda (prenotazione_id)
    select p.id from public.prenotazioni p
     where p.partenza >= current_date and p.stato in ('confermata', 'da_confermare', 'in_attesa_pagamento') and p.smoobu_id is null
       and not p.smoobu_importata and p.uid_esterno is null and p.tipo <> 'esterna'
       and p.nido_id in (select nido_id from public.smoobu_appartamenti)
    on conflict (prenotazione_id) where fatta_il is null do nothing
    returning 1)
  select count(*)::int from nuove
$$;

-- ── la funzione "smoobu" segna cosa ha mandato, senza rimettere la riga in coda ──
create or replace function public.smoobu_segna_inviata(p_id uuid, p_smoobu_id bigint, p_inviata jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('smoobu.da_smoobu', '1', true);
  update public.prenotazioni set smoobu_id = p_smoobu_id, smoobu_inviata = p_inviata where id = p_id;
end $$;

-- ── import da Smoobu: riceve le prenotazioni già lette e tradotte dalla funzione "smoobu" ──
-- eventi: [{ "smoobu_id": 291, "appartamento": 50017, "arrivo": "2027-05-10", "partenza": "2027-05-12",
--            "annullata": false, "bloccata": false, "canale": "airbnb", "canale_nome": "Airbnb",
--            "ospite": "Mario Rossi", "email": "...", "telefono": "...", "persone": 2, "totale": 220,
--            "riferimento": "HMABC123", "nostra": "uuid della nostra riga se la nota contiene [NV:uuid]" }, ...]
-- p_completa = true solo se la lettura ha preso TUTTE le pagine del periodo p_dal..p_al:
-- allora le importate che su Smoobu non ci sono più vengono annullate anche qui.
create or replace function public.smoobu_importa(p_eventi jsonb, p_completa boolean default false, p_dal date default null, p_al date default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e jsonb; r public.prenotazioni%rowtype; v_id bigint; v_nido text; v_in date; v_fi date; v_annullata boolean; v_blocco boolean;
  v_canale text; v_nota text; v_persone int; v_trovata boolean;
  n_nuove int := 0; n_agg int := 0; n_tolte int := 0; n_conf int := 0; n_collegate int := 0; visti bigint[] := '{}';
begin
  perform set_config('smoobu.da_smoobu', '1', true);   -- niente di quello che succede qui torna in coda
  for e in select * from jsonb_array_elements(p_eventi) loop
    v_id := (e->>'smoobu_id')::bigint;
    continue when v_id is null;
    visti := visti || v_id;
    v_annullata := coalesce((e->>'annullata')::boolean, false);
    v_blocco := coalesce((e->>'bloccata')::boolean, false);
    v_in := (e->>'arrivo')::date; v_fi := (e->>'partenza')::date;
    v_nido := (select nido_id from public.smoobu_appartamenti where appartamento = (e->>'appartamento')::bigint);
    v_canale := coalesce(e->>'canale', 'smoobu');
    v_persone := case when (e->>'persone')::int between 1 and 4 then (e->>'persone')::int end;
    v_nota := case when v_blocco then 'Date chiuse su Smoobu'
                   else 'Prenotazione ' || coalesce(nullif(e->>'canale_nome', ''), 'Smoobu') || coalesce(' · rif. ' || nullif(e->>'riferimento', ''), '') end
              || ' · Smoobu n. ' || v_id;

    select * into r from public.prenotazioni where smoobu_id = v_id;
    v_trovata := found;
    -- una nostra prenotazione mandata a Smoobu ma di cui non avevamo salvato il numero: la si ricollega
    if not v_trovata and nullif(e->>'nostra', '') is not null then
      select * into r from public.prenotazioni where id = (e->>'nostra')::uuid and not smoobu_importata;
      if found then
        update public.prenotazioni set smoobu_id = v_id,
               smoobu_inviata = jsonb_build_object('appartamento', (e->>'appartamento')::bigint, 'arrivo', e->>'arrivo', 'partenza', e->>'partenza')
         where id = r.id and smoobu_id is null;
        if found then n_collegate := n_collegate + 1; end if;
        continue;
      end if;
    end if;

    if v_trovata and not r.smoobu_importata then
      -- riga NOSTRA (sito/gestionale): comanda il sito. Se su Smoobu risulta annullata, lo si segnala a Federica.
      if v_annullata and r.stato <> 'annullata' then
        insert into public.conflitti (nido_id, arrivo, partenza, canale, uid_esterno, dettaglio)
        values (r.nido_id, r.arrivo, r.partenza, 'smoobu', 'smoobu:' || v_id,
                'Annullata su Smoobu ma ancora attiva sul sito (' || coalesce(r.codice, 'senza codice') || '): controllare')
        on conflict (nido_id, uid_esterno) do nothing;
        n_conf := n_conf + 1;
      end if;
      continue;
    end if;

    if v_annullata then
      if v_trovata and r.stato <> 'annullata' then
        update public.prenotazioni set stato = 'annullata', note = coalesce(note || ' · ', '') || 'annullata su Smoobu' where id = r.id;
        n_tolte := n_tolte + 1;
      end if;
      continue;
    end if;
    continue when v_nido is null or v_in is null or v_fi is null or v_fi <= v_in or v_fi < current_date;

    begin
      if v_trovata then
        update public.prenotazioni
           set nido_id = v_nido, arrivo = v_in, partenza = v_fi, stato = 'confermata',
               tipo = case when v_blocco then 'chiusura' else 'esterna' end, canale = v_canale,
               ospite_nome = coalesce(nullif(e->>'ospite', ''), ospite_nome), email = coalesce(nullif(e->>'email', ''), email),
               telefono = coalesce(nullif(e->>'telefono', ''), telefono), persone = coalesce(v_persone, persone),
               totale = coalesce((e->>'totale')::numeric, totale), note = v_nota
         where id = r.id
           and (nido_id, arrivo, partenza, stato, ospite_nome, email, telefono, persone, totale, note)
               is distinct from (v_nido, v_in, v_fi, 'confermata', coalesce(nullif(e->>'ospite', ''), ospite_nome), coalesce(nullif(e->>'email', ''), email),
                                 coalesce(nullif(e->>'telefono', ''), telefono), coalesce(v_persone, persone), coalesce((e->>'totale')::numeric, totale), v_nota);
        if found then n_agg := n_agg + 1; end if;
      else
        insert into public.prenotazioni (codice, nido_id, arrivo, partenza, tipo, canale, stato, ospite_nome, email, telefono, persone, totale, note, smoobu_id, smoobu_importata)
        values (public.nuovo_codice(v_nido, v_in), v_nido, v_in, v_fi, case when v_blocco then 'chiusura' else 'esterna' end, v_canale, 'confermata',
                nullif(e->>'ospite', ''), nullif(e->>'email', ''), nullif(e->>'telefono', ''), v_persone, (e->>'totale')::numeric, v_nota, v_id, true);
        n_nuove := n_nuove + 1;
      end if;
    exception when exclusion_violation or check_violation then
      -- passaggio dai vecchi calendari .ics: la stessa prenotazione Airbnb già letta dal .ics viene "adottata"
      update public.prenotazioni
         set smoobu_id = v_id, smoobu_importata = true, canale = v_canale,
             ospite_nome = coalesce(nullif(e->>'ospite', ''), ospite_nome), email = coalesce(nullif(e->>'email', ''), email),
             telefono = coalesce(nullif(e->>'telefono', ''), telefono), persone = coalesce(v_persone, persone),
             totale = coalesce((e->>'totale')::numeric, totale), note = v_nota
       where not v_trovata and nido_id = v_nido and arrivo = v_in and partenza = v_fi
         and uid_esterno is not null and smoobu_id is null and stato <> 'annullata';
      if found then
        n_collegate := n_collegate + 1;
      else
        insert into public.conflitti (nido_id, arrivo, partenza, canale, uid_esterno, dettaglio)
        values (v_nido, v_in, v_fi, v_canale, 'smoobu:' || v_id,
                'Smoobu (' || coalesce(nullif(e->>'canale_nome', ''), 'Smoobu') || coalesce(', ' || nullif(e->>'ospite', ''), '') || ') ha queste notti, ma sul sito risultano già occupate o non ammesse')
        on conflict (nido_id, uid_esterno) do nothing;
        n_conf := n_conf + 1;
      end if;
    end;
  end loop;

  -- lettura completa: le importate da Smoobu che là non esistono più vengono annullate anche qui
  if p_completa and p_dal is not null and p_al is not null then
    with tolte as (
      update public.prenotazioni set stato = 'annullata', note = coalesce(note || ' · ', '') || 'non più presente su Smoobu'
       where smoobu_importata and stato <> 'annullata' and partenza >= greatest(p_dal, current_date) and arrivo < p_al
         and nido_id in (select nido_id from public.smoobu_appartamenti)
         and not (smoobu_id = any(visti))
      returning 1)
    select n_tolte + count(*) into n_tolte from tolte;
    update public.smoobu_appartamenti set ultima_lettura = now(),
      ultimo_esito = format('%s nuove, %s aggiornate, %s annullate, %s collegate, %s conflitti', n_nuove, n_agg, n_tolte, n_collegate, n_conf)
     where true;
  end if;
  return jsonb_build_object('nuove', n_nuove, 'aggiornate', n_agg, 'annullate', n_tolte, 'collegate', n_collegate, 'conflitti', n_conf);
end $$;

-- ── listino per Smoobu (facoltativo): il prezzo di ogni notte in stagione, calcolato come fa il sito ──
create or replace function public.smoobu_listino(p_giorni int default 365)
returns table (giorno date, prezzo numeric)
language sql stable security definer set search_path = public as $$
  select d::date, public.prezzo_notte(d::date)
  from generate_series(current_date, current_date + least(greatest(p_giorni, 1), 730) - 1, interval '1 day') d
  where public.in_stagione(d::date)
  order by 1
$$;

-- ── sicurezza (stesso stile di 003_permessi.sql) ──
alter table public.smoobu_appartamenti enable row level security;
alter table public.smoobu_coda enable row level security;
-- il gestionale può solo guardare (collegamenti, esito dell'ultima lettura, coda); scrive solo il server
drop policy if exists "gestionale: smoobu appartamenti" on public.smoobu_appartamenti;
create policy "gestionale: smoobu appartamenti" on public.smoobu_appartamenti for select using (public.e_amministratore());
drop policy if exists "gestionale: smoobu coda" on public.smoobu_coda;
create policy "gestionale: smoobu coda" on public.smoobu_coda for select using (public.e_amministratore());
revoke all on public.smoobu_appartamenti, public.smoobu_coda from anon, authenticated;
grant select on public.smoobu_appartamenti, public.smoobu_coda to authenticated;
grant select, insert, update, delete on public.smoobu_appartamenti, public.smoobu_coda to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke execute on function public.smoobu_metti_in_coda() from public, anon, authenticated;
revoke execute on function public.smoobu_segna_inviata(uuid, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.smoobu_importa(jsonb, boolean, date, date) from public, anon, authenticated;
revoke execute on function public.smoobu_listino(int) from public, anon, authenticated;
revoke execute on function public.smoobu_accoda_esistenti() from public, anon, authenticated;
grant execute on function public.smoobu_segna_inviata(uuid, bigint, jsonb) to service_role;
grant execute on function public.smoobu_importa(jsonb, boolean, date, date) to service_role;
grant execute on function public.smoobu_listino(int) to service_role;
grant execute on function public.smoobu_accoda_esistenti() to service_role;

-- NB: qui NON si programma nessun timer. I timer (svuota coda, lettura periodica) si attivano
-- solo al momento dell'attivazione, con le istruzioni di SMOOBU.md.
