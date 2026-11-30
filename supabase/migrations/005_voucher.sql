-- il prezzo del voucher regalo: lo decide Federica dal gestionale e il sito lo legge
drop policy if exists "impostazioni pubbliche" on public.impostazioni;
create policy "impostazioni pubbliche" on public.impostazioni for select
  using (chiave in ('prezzi', 'stagione', 'regole', 'voucher') or public.e_amministratore());
insert into public.impostazioni (chiave, valore) values ('voucher', '{"prezzo": 130}') on conflict (chiave) do nothing;
