-- email di conferma (NON ancora applicato): a ogni prenotazione fatta dal sito il database chiama la funzione "avvisi".
-- Va applicato solo dopo: 1) dominio collegato a Resend (record DNS su Aruba), 2) chiave Resend salvata in segreti ('resend'),
-- 3) funzione "avvisi" pubblicata. Senza la chiave la funzione non manda niente.
create or replace function public.avvisa_prenotazione() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.canale = 'sito' and new.tipo = 'prenotazione' then
    perform net.http_post(
      url := 'https://eotnswintalpllxmeknt.supabase.co/functions/v1/avvisi',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select valore from public.segreti where chiave = 'timer')),
      body := jsonb_build_object('id', new.id),
      timeout_milliseconds := 20000
    );
  end if;
  return new;
end $$;
drop trigger if exists avvisa_prenotazione on public.prenotazioni;
create trigger avvisa_prenotazione after insert on public.prenotazioni for each row execute function public.avvisa_prenotazione();
