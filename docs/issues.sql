-- Goliathon: lets a shared case show its Issues. Safe to run at any time.
alter table public.dossiers add column if not exists issues jsonb;
