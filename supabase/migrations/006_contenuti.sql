-- testi, foto, domande, recensioni, contatti e nidi del sito: li cambia Federica dal gestionale, il sito li legge all'apertura
create table if not exists public.contenuti (
  chiave     text primary key,
  valore     jsonb not null,
  aggiornato timestamptz not null default now()
);
alter table public.contenuti enable row level security;
drop policy if exists "contenuti pubblici" on public.contenuti;
create policy "contenuti pubblici" on public.contenuti for select using (true);
drop policy if exists "gestionale: contenuti" on public.contenuti;
create policy "gestionale: contenuti" on public.contenuti for all using (public.e_amministratore()) with check (public.e_amministratore());
grant select on public.contenuti to anon, authenticated;
grant insert, update, delete on public.contenuti to authenticated;

-- le foto caricate dal gestionale: cartella pubblica (il sito le mostra), solo gli amministratori caricano o tolgono
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('foto', 'foto', true, 15728640, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true;
drop policy if exists "foto: carica il gestionale" on storage.objects;
create policy "foto: carica il gestionale" on storage.objects for insert to authenticated with check (bucket_id = 'foto' and public.e_amministratore());
drop policy if exists "foto: cambia il gestionale" on storage.objects;
create policy "foto: cambia il gestionale" on storage.objects for update to authenticated using (bucket_id = 'foto' and public.e_amministratore());
drop policy if exists "foto: togli il gestionale" on storage.objects;
create policy "foto: togli il gestionale" on storage.objects for delete to authenticated using (bucket_id = 'foto' and public.e_amministratore());
