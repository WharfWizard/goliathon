-- Goliathon: owner keys and switch-off-able share links.
-- Safe to run at any time: it only adds two columns.
alter table public.dossiers add column if not exists owner_key_hash text;
alter table public.dossiers add column if not exists share_enabled boolean not null default true;
