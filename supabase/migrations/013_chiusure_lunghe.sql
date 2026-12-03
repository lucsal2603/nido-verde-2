-- Le chiusure (es. la chiusura invernale che arriva da Smoobu) possono durare più di 30 notti.
-- Il limite di 30 notti resta per le prenotazioni vere.
alter table public.prenotazioni drop constraint if exists prenotazioni_check1;
alter table public.prenotazioni add constraint prenotazioni_check1 check (tipo = 'chiusura' or (partenza - arrivo) <= 30);
