-- Il Nido tra gli Ulivi: prenotazioni, disponibilità e collegamento con Airbnb.
-- Regola principale: la stessa notte dello stesso nido non può mai essere presa due volte.
-- La regola è nel database (vincolo di esclusione), quindi vale per sito, gestionale e Airbnb,
-- anche se due persone prenotano nello stesso istante.

create extension if not exists btree_gist;

-- ── nidi ──
create table public.nidi (
  id          text primary key,                 -- 'skyroom', 'starsbox', 'nido3'
  nome        text not null,
  sottotitolo text not null,                    -- 'Nido 1'
  ordine      int  not null default 0,
  visibile    boolean not null default true,    -- il Nido 3 resta segreto finché Federica non lo rivela
  foto        text
);

-- ── impostazioni (prezzi, stagione, regole) ──
create table public.impostazioni (
  chiave text primary key,
  valore jsonb not null
);

-- ── coccole ──
create table public.extra (
  id      text primary key,
  nome    text not null,
  prezzo  numeric(8,2) not null check (prezzo >= 0),
  ordine  int not null default 0,
  attivo  boolean not null default true
);

-- ── prenotazioni e date chiuse ──
-- tipo: 'prenotazione' (sito, telefono…), 'chiusura' (date chiuse da Federica), 'esterna' (arrivata da Airbnb/Booking)
create table public.prenotazioni (
  id           uuid primary key default gen_random_uuid(),
  codice       text unique,
  nido_id      text not null references public.nidi(id),
  arrivo       date not null,
  partenza     date not null,
  notti        daterange generated always as (daterange(arrivo, partenza, '[)')) stored,
  tipo         text not null default 'prenotazione' check (tipo in ('prenotazione', 'chiusura', 'esterna')),
  canale       text not null default 'sito' check (canale in ('sito', 'telefono', 'whatsapp', 'email', 'di persona', 'airbnb', 'booking', 'gestionale')),
  stato        text not null default 'confermata' check (stato in ('in_attesa_pagamento', 'da_confermare', 'confermata', 'annullata')),
  scade_il     timestamptz,                     -- solo per 'in_attesa_pagamento': la notte resta tenuta pochi minuti
  ospite_nome  text,
  email        text,
  telefono     text,
  persone      int check (persone between 1 and 4),
  extra        jsonb not null default '[]',
  totale       numeric(10,2),
  note         text,
  uid_esterno  text,                            -- UID dell'evento nel calendario Airbnb/Booking
  creata_il    timestamptz not null default now(),
  modificata_il timestamptz not null default now(),
  check (partenza > arrivo),
  check (partenza - arrivo <= 30),
  -- LA REGOLA: nessuna sovrapposizione di notti sullo stesso nido (le annullate non contano)
  constraint niente_doppie_prenotazioni
    exclude using gist (nido_id with =, notti with &&) where (stato <> 'annullata')
);
create index on public.prenotazioni (nido_id, arrivo);
create unique index prenotazioni_uid_esterno on public.prenotazioni (nido_id, uid_esterno) where uid_esterno is not null;

-- ── calendari esterni (i link .ics di Airbnb/Booking: privati, mai visibili dal sito) ──
create table public.calendari_esterni (
  id        bigint generated always as identity primary key,
  nido_id   text not null references public.nidi(id),
  canale    text not null check (canale in ('airbnb', 'booking')),
  url       text not null,
  ultima_lettura timestamptz,
  ultimo_esito   text,
  unique (nido_id, canale)
);

-- ── conflitti: se Airbnb porta una prenotazione sopra notti già prese, non si perde nulla: si segnala a Federica ──
create table public.conflitti (
  id         bigint generated always as identity primary key,
  nido_id    text not null references public.nidi(id),
  arrivo     date not null,
  partenza   date not null,
  canale     text not null,
  uid_esterno text,
  dettaglio  text,
  creato_il  timestamptz not null default now(),
  risolto    boolean not null default false,
  unique (nido_id, uid_esterno)
);

-- ── chi può usare il gestionale ──
create table public.amministratori (
  user_id uuid primary key,
  nome    text
);

create or replace function public.e_amministratore() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.amministratori where user_id = auth.uid())
$$;

-- ── date aggiornate in automatico ──
create or replace function public.tocca_modifica() returns trigger language plpgsql as $$
begin new.modificata_il := now(); return new; end $$;
create trigger prenotazioni_modifica before update on public.prenotazioni for each row execute function public.tocca_modifica();

-- ── numero di prenotazione leggibile: ST-270311-438 ──
create or replace function public.nuovo_codice(p_nido text, p_arrivo date) returns text
language plpgsql as $$
declare c text;
begin
  loop
    c := upper(left((select nome from public.nidi where id = p_nido), 2)) || '-' || to_char(p_arrivo, 'YYMMDD') || '-' || (100 + floor(random() * 900))::int;
    exit when not exists (select 1 from public.prenotazioni where codice = c);
  end loop;
  return c;
end $$;

-- ── prezzi: calcolati sempre dal database, mai fidarsi del prezzo mandato dal browser ──
create or replace function public.festivo(d date) returns boolean
language plpgsql immutable as $$
declare a int := extract(year from d); g int; c int; h int; i int; k int; l int; m int; pasqua date;
begin
  if to_char(d, 'MM-DD') in ('01-01','01-06','04-25','05-01','06-02','08-15','11-01','12-08','12-25','12-26') then return true; end if;
  -- Pasquetta (algoritmo di Gauss/Meeus)
  g := a % 19; c := a / 100; h := (c - c/4 - (8*c + 13)/25 + 19*g + 15) % 30;
  i := h - (h/28) * (1 - (h/28) * (29/(h + 1)) * ((21 - g)/11));
  k := (a + a/4 + i + 2 - c + c/4) % 7; l := i - k;
  m := 3 + (l + 40) / 44;
  pasqua := make_date(a, m, l + 28 - 31 * (m / 4));
  return d = pasqua + 1;
end $$;

create or replace function public.prezzo_notte(d date) returns numeric
language sql stable as $$
  select case
    when extract(isodow from d) in (5, 6, 7) or extract(month from d) in (7, 8) or public.festivo(d) or public.festivo(d + 1)
      then (select (valore->>'weekend')::numeric from public.impostazioni where chiave = 'prezzi')
    else (select (valore->>'feriale')::numeric from public.impostazioni where chiave = 'prezzi')
  end
$$;

create or replace function public.in_stagione(d date) returns boolean
language sql stable as $$
  select to_char(d, 'MM-DD') between (select valore->>'apertura' from public.impostazioni where chiave = 'stagione')
                                 and (select valore->>'chiusura' from public.impostazioni where chiave = 'stagione')
$$;

-- ── disponibilità per il calendario del sito: solo le notti occupate, nessun dato degli ospiti ──
create or replace function public.notti_occupate(p_nido text, p_dal date, p_al date)
returns table (notte date)
language sql stable security definer set search_path = public as $$
  select g::date
  from public.prenotazioni p, generate_series(greatest(p.arrivo, p_dal), least(p.partenza, p_al) - 1, interval '1 day') g
  where p.nido_id = p_nido and p.stato <> 'annullata'
    and (p.stato <> 'in_attesa_pagamento' or p.scade_il > now())
    and p.notti && daterange(p_dal, p_al, '[)')
    and exists (select 1 from public.nidi n where n.id = p_nido and n.visibile)
  order by 1
$$;

-- ── prenotare dal sito ──
-- Ricalcola prezzo e coccole, controlla stagione e regole; il vincolo del database fa il resto.
create or replace function public.prenota(
  p_nido text, p_arrivo date, p_partenza date, p_nome text, p_email text, p_telefono text,
  p_persone int default 2, p_extra text[] default '{}', p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := (select valore from public.impostazioni where chiave = 'regole');
  v_notti int := p_partenza - p_arrivo;
  v_tot numeric := 0; v_extra jsonb; v_codice text; v_stato text; d date;
begin
  if not exists (select 1 from public.nidi where id = p_nido and visibile) then raise exception 'NIDO_NON_DISPONIBILE'; end if;
  if p_arrivo < current_date + coalesce((r->>'preavviso_giorni')::int, 0) then raise exception 'TROPPO_TARDI'; end if;
  if p_arrivo > current_date + coalesce((r->>'anticipo_massimo_giorni')::int, 400) then raise exception 'TROPPO_PRESTO'; end if;
  if v_notti < coalesce((r->>'notti_minime')::int, 1) then raise exception 'NOTTI_MINIME'; end if;
  if v_notti > 30 then raise exception 'TROPPE_NOTTI'; end if;
  if coalesce(trim(p_nome), '') = '' or coalesce(trim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'DATI_MANCANTI'; end if;
  for d in select generate_series(p_arrivo, p_partenza - 1, interval '1 day')::date loop
    if not public.in_stagione(d) then raise exception 'FUORI_STAGIONE'; end if;
    v_tot := v_tot + public.prezzo_notte(d);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'prezzo', prezzo) order by ordine), '[]'), coalesce(sum(prezzo), 0) + v_tot
    into v_extra, v_tot from public.extra where attivo and id = any(p_extra);
  -- le prenotazioni in attesa di pagamento scadute liberano subito le notti
  update public.prenotazioni set stato = 'annullata', note = coalesce(note || ' · ', '') || 'pagamento non completato'
   where nido_id = p_nido and stato = 'in_attesa_pagamento' and scade_il < now();
  v_stato := coalesce(r->>'stato_iniziale', 'confermata');
  v_codice := public.nuovo_codice(p_nido, p_arrivo);
  begin
    insert into public.prenotazioni (codice, nido_id, arrivo, partenza, tipo, canale, stato, scade_il, ospite_nome, email, telefono, persone, extra, totale, note)
    values (v_codice, p_nido, p_arrivo, p_partenza, 'prenotazione', 'sito', v_stato,
            case when v_stato = 'in_attesa_pagamento' then now() + interval '20 minutes' end,
            trim(p_nome), lower(trim(p_email)), p_telefono, p_persone, v_extra, v_tot, p_note);
  exception when exclusion_violation then
    raise exception 'DATE_OCCUPATE';
  end;
  return jsonb_build_object('codice', v_codice, 'totale', v_tot, 'notti', v_notti, 'stato', v_stato, 'extra', v_extra);
end $$;

-- ── import da Airbnb/Booking: riceve gli eventi già letti dal file .ics ──
-- eventi: [{ "uid": "...", "inizio": "2027-03-06", "fine": "2027-03-07", "titolo": "Reserved" }, ...]
create or replace function public.sincronizza_calendario(p_nido text, p_canale text, p_eventi jsonb, p_importa_blocchi boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; v_uid text; v_in date; v_fi date; v_blocco boolean; n_nuove int := 0; n_tolte int := 0; n_conf int := 0; visti text[] := '{}';
begin
  for e in select * from jsonb_array_elements(p_eventi) loop
    v_uid := e->>'uid'; v_in := (e->>'inizio')::date; v_fi := (e->>'fine')::date;
    v_blocco := coalesce(e->>'titolo', '') ilike '%not available%' or coalesce(e->>'titolo', '') ilike '%closed%';
    continue when v_fi <= v_in or v_fi < current_date or (v_blocco and not p_importa_blocchi);
    visti := visti || v_uid;
    if exists (select 1 from public.prenotazioni where nido_id = p_nido and uid_esterno = v_uid) then
      update public.prenotazioni set arrivo = v_in, partenza = v_fi, stato = 'confermata'
       where nido_id = p_nido and uid_esterno = v_uid and (arrivo, partenza, stato) is distinct from (v_in, v_fi, 'confermata');
    else
      begin
        insert into public.prenotazioni (codice, nido_id, arrivo, partenza, tipo, canale, stato, uid_esterno, note)
        values (public.nuovo_codice(p_nido, v_in), p_nido, v_in, v_fi, case when v_blocco then 'chiusura' else 'esterna' end, p_canale, 'confermata', v_uid,
                case when v_blocco then 'Date chiuse su ' || p_canale else 'Prenotazione ' || p_canale || coalesce(' · ' || nullif(e->>'dettaglio', ''), '') end);
        n_nuove := n_nuove + 1;
      exception when exclusion_violation then
        insert into public.conflitti (nido_id, arrivo, partenza, canale, uid_esterno, dettaglio)
        values (p_nido, v_in, v_fi, p_canale, v_uid, 'Le notti risultano già occupate sul sito')
        on conflict (nido_id, uid_esterno) do nothing;
        n_conf := n_conf + 1;
      end;
    end if;
  end loop;
  -- le prenotazioni esterne che non compaiono più nel calendario (annullate su Airbnb) vengono annullate anche qui
  with tolte as (
    update public.prenotazioni set stato = 'annullata', note = coalesce(note || ' · ', '') || 'tolta dal calendario ' || p_canale
     where nido_id = p_nido and canale = p_canale and uid_esterno is not null and stato <> 'annullata'
       and partenza >= current_date and not (uid_esterno = any(visti))
    returning 1)
  select count(*) into n_tolte from tolte;
  update public.calendari_esterni set ultima_lettura = now(), ultimo_esito = format('%s nuove, %s annullate, %s conflitti', n_nuove, n_tolte, n_conf)
   where nido_id = p_nido and canale = p_canale;
  return jsonb_build_object('nuove', n_nuove, 'annullate', n_tolte, 'conflitti', n_conf);
end $$;

-- ── il nostro calendario da dare ad Airbnb (notti prese dal sito e chiuse da Federica) ──
create or replace function public.calendario_ics(p_nido text) returns text
language sql stable security definer set search_path = public as $$
  select 'BEGIN:VCALENDAR' || E'\r\n' || 'VERSION:2.0' || E'\r\n' || 'PRODID:-//Il Nido tra gli Ulivi//Calendario//IT' || E'\r\n' || 'CALSCALE:GREGORIAN' || E'\r\n'
    || coalesce(string_agg(
         'BEGIN:VEVENT' || E'\r\n'
      || 'UID:' || p.id || '@ilnidotragliulivi.com' || E'\r\n'
      || 'DTSTAMP:' || to_char(now() at time zone 'utc', 'YYYYMMDD"T"HH24MISS"Z"') || E'\r\n'
      || 'DTSTART;VALUE=DATE:' || to_char(p.arrivo, 'YYYYMMDD') || E'\r\n'
      || 'DTEND;VALUE=DATE:' || to_char(p.partenza, 'YYYYMMDD') || E'\r\n'
      || 'SUMMARY:' || case when p.tipo = 'chiusura' then 'Chiuso' else 'Prenotato - Il Nido' end || E'\r\n'
      || 'END:VEVENT' || E'\r\n', '' order by p.arrivo), '')
    || 'END:VCALENDAR' || E'\r\n'
  from public.prenotazioni p
  where p.nido_id = p_nido and p.stato <> 'annullata' and p.canale not in ('airbnb', 'booking')
    and (p.stato <> 'in_attesa_pagamento' or p.scade_il > now()) and p.partenza >= current_date
$$;

-- ── sicurezza: il sito vede solo quello che serve, il gestionale vede tutto ──
alter table public.nidi enable row level security;
alter table public.impostazioni enable row level security;
alter table public.extra enable row level security;
alter table public.prenotazioni enable row level security;
alter table public.calendari_esterni enable row level security;
alter table public.conflitti enable row level security;
alter table public.amministratori enable row level security;

create policy "nidi visibili a tutti" on public.nidi for select using (visibile or public.e_amministratore());
create policy "impostazioni pubbliche" on public.impostazioni for select using (chiave in ('prezzi', 'stagione', 'regole') or public.e_amministratore());
create policy "coccole visibili a tutti" on public.extra for select using (attivo or public.e_amministratore());
create policy "gestionale: nidi" on public.nidi for all using (public.e_amministratore()) with check (public.e_amministratore());
create policy "gestionale: impostazioni" on public.impostazioni for all using (public.e_amministratore()) with check (public.e_amministratore());
create policy "gestionale: coccole" on public.extra for all using (public.e_amministratore()) with check (public.e_amministratore());
create policy "gestionale: prenotazioni" on public.prenotazioni for all using (public.e_amministratore()) with check (public.e_amministratore());
create policy "gestionale: calendari" on public.calendari_esterni for all using (public.e_amministratore()) with check (public.e_amministratore());
create policy "gestionale: conflitti" on public.conflitti for all using (public.e_amministratore()) with check (public.e_amministratore());
create policy "gestionale: amministratori" on public.amministratori for select using (public.e_amministratore());

-- il sito (utente anonimo) può solo: leggere disponibilità, prezzi, coccole e prenotare
revoke all on public.prenotazioni, public.calendari_esterni, public.conflitti, public.amministratori from anon;
revoke execute on function public.sincronizza_calendario(text, text, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.calendario_ics(text) from public, anon, authenticated;
grant execute on function public.notti_occupate(text, date, date) to anon, authenticated;
grant execute on function public.prenota(text, date, date, text, text, text, int, text[], text) to anon, authenticated;

-- ── dati iniziali ──
insert into public.nidi (id, nome, sottotitolo, ordine, visibile, foto) values
  ('skyroom',  'Skyroom',  'Nido 1', 1, true,  'img/skyroom-fronte.webp'),
  ('starsbox', 'Starsbox', 'Nido 2', 2, true,  'img/starsbox-aperta.webp'),
  ('nido3',    'Nido 3',   'Nido 3', 3, false, null);
insert into public.impostazioni (chiave, valore) values
  ('prezzi',   '{"feriale": 110, "weekend": 130}'),
  ('stagione', '{"apertura": "03-01", "chiusura": "10-31"}'),
  ('regole',   '{"notti_minime": 1, "preavviso_giorni": 0, "anticipo_massimo_giorni": 400, "stato_iniziale": "confermata"}');
insert into public.extra (id, nome, prezzo, ordine) values
  ('vasca', 'Vasca idromassaggio', 40, 1),
  ('brindisi', 'Aperitivo Brindisi', 20, 2),
  ('contadino', 'Aperitivo del Contadino', 40, 3),
  ('torta', 'Torta di compleanno', 15, 4);
