-- timer: ogni 10 minuti il database chiama la funzione "calendari", che rilegge Airbnb/Booking
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'leggi-calendari';
select cron.schedule('leggi-calendari', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://eotnswintalpllxmeknt.supabase.co/functions/v1/calendari',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select valore from public.segreti where chiave = 'timer')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
$$);
