-- regole di Federica (1/12/2026): si prenota da una notte in su, anche per la sera stessa ma entro le 12:00 (ora italiana)
update public.impostazioni set valore = valore || '{"notti_minime": 1, "preavviso_giorni": 0, "ora_limite_stesso_giorno": "12:00"}'::jsonb where chiave = 'regole';

create or replace function public.prenota(
  p_nido text, p_arrivo date, p_partenza date, p_nome text, p_email text, p_telefono text,
  p_persone int default 2, p_extra text[] default '{}', p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := (select valore from public.impostazioni where chiave = 'regole');
  v_notti int := p_partenza - p_arrivo;
  v_tot numeric := 0; v_extra jsonb; v_codice text; v_stato text; d date;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;   -- il giorno in Italia, non quello del server
begin
  if not exists (select 1 from public.nidi where id = p_nido and visibile) then raise exception 'NIDO_NON_DISPONIBILE'; end if;
  if p_arrivo < v_oggi + coalesce((r->>'preavviso_giorni')::int, 0) then raise exception 'TROPPO_TARDI'; end if;
  -- per la sera stessa si prenota entro l'ora limite (le 12:00, ora italiana)
  if p_arrivo = v_oggi and (now() at time zone 'Europe/Rome')::time >= coalesce(r->>'ora_limite_stesso_giorno', '12:00')::time then raise exception 'TROPPO_TARDI'; end if;
  if p_arrivo > v_oggi + coalesce((r->>'anticipo_massimo_giorni')::int, 400) then raise exception 'TROPPO_PRESTO'; end if;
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
