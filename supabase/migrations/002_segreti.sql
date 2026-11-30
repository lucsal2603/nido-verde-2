-- chiavi private del sito (link del calendario per Airbnb, chiave del timer): solo il server le legge
create table if not exists public.segreti (
  chiave text primary key,
  valore text not null
);
alter table public.segreti enable row level security;   -- nessuna regola: né il sito né il gestionale possono leggerle
revoke all on public.segreti from anon, authenticated;
