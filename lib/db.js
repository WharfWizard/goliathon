import { createClient } from '@supabase/supabase-js';

// One place for Goliathon's server to reach the database.
//
// The server uses the SECRET key (Vercel: SUPABASE_SERVICE_ROLE_KEY). That
// key never leaves the server, and it is what lets us switch off public
// access to the database (row level security with no public policies).
// Until the secret key is added, the server falls back to the public key so
// nothing breaks during the switch-over. Once the lock-down SQL has been run,
// the fallback no longer works, so the secret key must be in place first.
export function serverDb() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function usingSecretKey() {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export const EVIDENCE_BUCKET = 'evidence-uploads';
