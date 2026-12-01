-- le chiavi dei servizi (Smoobu, Stripe, Resend) le inserisce Federica dal gestionale:
-- si possono solo scrivere, mai rileggere (né dal sito né dal gestionale). Le usa solo il server.
create or replace function public.salva_chiave(p_chiave text, p_valore text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.e_amministratore() then raise exception 'NON_AUTORIZZATO'; end if;
  if p_chiave not in ('smoobu', 'smoobu_segreto', 'stripe', 'resend') then raise exception 'CHIAVE_NON_AMMESSA'; end if;
  if coalesce(trim(p_valore), '') = '' then raise exception 'CHIAVE_VUOTA'; end if;
  insert into public.segreti (chiave, valore) values (p_chiave, trim(p_valore))
  on conflict (chiave) do update set valore = excluded.valore;
end $$;
-- solo quali chiavi ci sono (per scrivere "collegato"), mai il loro valore
create or replace function public.chiavi_salvate() returns table (chiave text)
language sql stable security definer set search_path = public as $$
  select s.chiave from public.segreti s
  where public.e_amministratore() and s.chiave in ('smoobu', 'smoobu_segreto', 'stripe', 'resend')
$$;
revoke all on function public.salva_chiave(text, text) from public, anon;
revoke all on function public.chiavi_salvate() from public, anon;
grant execute on function public.salva_chiave(text, text) to authenticated;
grant execute on function public.chiavi_salvate() to authenticated;
