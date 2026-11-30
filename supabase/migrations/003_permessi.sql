-- permessi espliciti (i progetti Supabase nuovi non li danno più in automatico)
-- il server (funzioni) può tutto
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
-- il gestionale (utente collegato): le regole RLS decidono cosa può fare, solo gli amministratori passano
grant select, insert, update, delete on public.nidi, public.impostazioni, public.extra, public.prenotazioni, public.calendari_esterni, public.conflitti to authenticated;
grant select on public.amministratori to authenticated;
grant usage, select on all sequences in schema public to authenticated;
-- il sito (visitatore anonimo): solo nidi visibili, prezzi e coccole
grant select on public.nidi, public.impostazioni, public.extra to anon;
-- le chiavi private restano solo al server
revoke all on public.segreti from anon, authenticated;
-- le funzioni riservate al server
grant execute on function public.sincronizza_calendario(text, text, jsonb, boolean) to service_role;
grant execute on function public.calendario_ics(text) to service_role;
