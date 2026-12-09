-- Dati per la fattura, chiesti a chi prenota dal sito (Federica li vuole subito, insieme alla prenotazione).
-- In "fattura" (jsonb): indirizzo, cap, citta, provincia, paese, codice_fiscale.
-- Chi risiede in Italia: obbligatori indirizzo, CAP (5 cifre), città, provincia (2 lettere) e codice fiscale.
-- Chi risiede all'estero: obbligatori indirizzo, città e paese; CAP e codice fiscale facoltativi.
alter table public.prenotazioni add column if not exists fattura jsonb;

create or replace function public.dati_fattura(f jsonb) returns jsonb
language plpgsql immutable set search_path to 'public' as $$
declare
  t jsonb := coalesce(f, '{}'::jsonb);
  v_paese text := nullif(trim(coalesce(t->>'paese', '')), '');
  v_italia boolean := v_paese is null or lower(v_paese) in ('italia', 'italy', 'it');
  v_ind text := left(trim(coalesce(t->>'indirizzo', '')), 200);
  v_cap text := left(upper(trim(coalesce(t->>'cap', ''))), 12);
  v_citta text := left(trim(coalesce(t->>'citta', '')), 100);
  v_prov text := upper(trim(coalesce(t->>'provincia', '')));
  v_cf text := upper(regexp_replace(coalesce(t->>'codice_fiscale', ''), '\s', '', 'g'));
begin
  if v_ind = '' or v_citta = '' then raise exception 'DATI_FATTURA'; end if;
  if v_italia then
    if v_cap !~ '^[0-9]{5}$' or v_prov !~ '^[A-Z]{2}$' then raise exception 'DATI_FATTURA'; end if;
    if v_cf !~ '^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$' then raise exception 'CODICE_FISCALE'; end if;
  elsif v_cf <> '' and v_cf !~ '^[A-Z0-9]{5,20}$' then raise exception 'CODICE_FISCALE';
  end if;
  return jsonb_strip_nulls(jsonb_build_object('indirizzo', v_ind, 'cap', nullif(v_cap, ''), 'citta', v_citta,
    'provincia', case when v_italia then v_prov end, 'paese', case when v_italia then 'Italia' else left(v_paese, 60) end,
    'codice_fiscale', nullif(v_cf, '')));
end $$;

-- prenota: la stessa di prima, con p_fattura in più
drop function if exists public.prenota(text, date, date, text, text, text, integer, text[], text);
create or replace function public.prenota(p_nido text, p_arrivo date, p_partenza date, p_nome text, p_email text, p_telefono text, p_persone integer DEFAULT 2, p_extra text[] DEFAULT '{}'::text[], p_note text DEFAULT NULL::text, p_fattura jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r jsonb := (select valore from public.impostazioni where chiave = 'regole');
  v_notti int := p_partenza - p_arrivo;
  v_tot numeric := 0; v_extra jsonb; v_codice text; v_stato text; d date;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;   -- il giorno in Italia, non quello del server
  v_fattura jsonb;
begin
  if not exists (select 1 from public.nidi where id = p_nido and visibile) then raise exception 'NIDO_NON_DISPONIBILE'; end if;
  if p_arrivo < v_oggi + coalesce((r->>'preavviso_giorni')::int, 0) then raise exception 'TROPPO_TARDI'; end if;
  -- per la sera stessa si prenota entro l'ora limite (le 12:00, ora italiana)
  if p_arrivo = v_oggi and (now() at time zone 'Europe/Rome')::time >= coalesce(r->>'ora_limite_stesso_giorno', '12:00')::time then raise exception 'TROPPO_TARDI'; end if;
  if p_arrivo > v_oggi + coalesce((r->>'anticipo_massimo_giorni')::int, 400) then raise exception 'TROPPO_PRESTO'; end if;
  if v_notti < coalesce((r->>'notti_minime')::int, 1) then raise exception 'NOTTI_MINIME'; end if;
  if v_notti > 30 then raise exception 'TROPPE_NOTTI'; end if;
  if coalesce(trim(p_nome), '') = '' or coalesce(trim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'DATI_MANCANTI'; end if;
  -- dati per la fattura, obbligatori (vedi dati_fattura)
  v_fattura := public.dati_fattura(p_fattura);
  for d in select generate_series(p_arrivo, p_partenza - 1, interval '1 day')::date loop
    if not public.in_stagione(d) then raise exception 'FUORI_STAGIONE'; end if;
    v_tot := v_tot + public.prezzo_notte(d);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'prezzo', prezzo) order by ordine), '[]'), coalesce(sum(prezzo), 0) + v_tot
    into v_extra, v_tot from public.extra where attivo and id = any(p_extra);
  -- le prenotazioni in attesa di pagamento scadute liberano subito le notti
  update public.prenotazioni set stato = 'annullata', note = coalesce(note || ' · ', '') || 'pagamento non completato'
   where nido_id = p_nido and stato = 'in_attesa_pagamento' and scade_il < now();
  v_stato := coalesce(r->>'stato_iniziale', 'richiesta');
  -- pagamento con carta acceso: le notti restano tenute per chi sta pagando, al massimo 35 minuti
  if coalesce((r->>'pagamento_carta')::boolean, false) then v_stato := 'in_attesa_pagamento'; end if;
  -- una richiesta non blocca le date, ma non si può chiedere una data già presa (confermata, chiusa o approvata in attesa di pagamento)
  if exists (select 1 from public.prenotazioni p where p.nido_id = p_nido and p.stato not in ('annullata', 'richiesta')
             and (p.stato <> 'in_attesa_pagamento' or p.scade_il is null or p.scade_il > now()) and p.notti && daterange(p_arrivo, p_partenza, '[)')) then
    raise exception 'DATE_OCCUPATE';
  end if;
  -- contro gli scherzi: al massimo 3 richieste aperte per la stessa email
  if v_stato = 'richiesta' and (select count(*) from public.prenotazioni where email = lower(trim(p_email)) and stato = 'richiesta' and partenza >= current_date) >= 3 then
    raise exception 'TROPPE_RICHIESTE';
  end if;
  v_codice := public.nuovo_codice(p_nido, p_arrivo);
  begin
    insert into public.prenotazioni (codice, nido_id, arrivo, partenza, tipo, canale, stato, scade_il, ospite_nome, email, telefono, persone, extra, totale, note, fattura)
    values (v_codice, p_nido, p_arrivo, p_partenza, 'prenotazione', 'sito', v_stato,
            case when v_stato = 'in_attesa_pagamento' then now() + interval '35 minutes' end,
            trim(p_nome), lower(trim(p_email)), p_telefono, p_persone, v_extra, v_tot, p_note, v_fattura);
  exception when exclusion_violation then
    raise exception 'DATE_OCCUPATE';
  end;
  return jsonb_build_object('codice', v_codice, 'totale', v_tot, 'notti', v_notti, 'stato', v_stato, 'extra', v_extra,
                            'acconto', case when v_stato = 'in_attesa_pagamento' then public.prezzo_notte(p_arrivo) end);
end $function$;

grant execute on function public.prenota(text, date, date, text, text, text, integer, text[], text, jsonb) to anon, authenticated;
