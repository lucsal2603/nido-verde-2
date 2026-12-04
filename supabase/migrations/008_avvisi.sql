-- email di conferma: quando una prenotazione fatta dal sito diventa confermata il database chiama la funzione "avvisi"
-- (subito se nasce confermata, oppure quando Stripe conferma il pagamento della prima notte).
-- Va applicato solo dopo: 1) dominio collegato a Resend (record DNS su Aruba), 2) chiave Resend salvata in segreti ('resend'),
-- 3) funzione "avvisi" pubblicata. Senza la chiave la funzione non manda niente.
create or replace function public.avvisa_prenotazione() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.canale = 'sito' and new.tipo = 'prenotazione' and new.stato = 'confermata'
     and (tg_op = 'INSERT' or old.stato is distinct from 'confermata') then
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
create trigger avvisa_prenotazione after insert or update of stato on public.prenotazioni for each row execute function public.avvisa_prenotazione();
