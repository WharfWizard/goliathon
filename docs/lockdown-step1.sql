-- Goliathon: switch off public access to the database and file storage.
-- Run this ONLY after the new server code is live and
-- https://goliathon.app/api/keepalive shows "secret_key": true.
-- Goliathon's server uses the secret key, which is not affected by any of this.

-- 1. Turn on row level security for both tables.
alter table public.dossiers enable row level security;
alter table public.case_chat_messages enable row level security;

-- 2. Remove every existing policy on those tables (these are what let the
--    public key in). With no policies, the public key can see nothing.
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('dossiers','case_chat_messages')
  loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- 3. Belt and braces: take away the public roles' table rights altogether.
revoke all on table public.dossiers from anon, authenticated;
revoke all on table public.case_chat_messages from anon, authenticated;

-- 4. File storage: make the bucket private and remove public policies
--    that mention it or that apply to everyone.
update storage.buckets set public = false where id = 'evidence-uploads';
do $$
declare p record;
begin
  for p in select policyname from pg_policies
           where schemaname = 'storage' and tablename = 'objects'
             and ( coalesce(qual,'') ilike '%evidence-uploads%'
                or coalesce(with_check,'') ilike '%evidence-uploads%'
                or roles && array['anon','public']::name[] )
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

-- 5. Check: this should return no rows.
select schemaname, tablename, policyname, roles
from pg_policies
where (schemaname = 'public' and tablename in ('dossiers','case_chat_messages'))
   or (schemaname = 'storage' and tablename = 'objects'
       and (coalesce(qual,'') ilike '%evidence-uploads%' or coalesce(with_check,'') ilike '%evidence-uploads%'));
