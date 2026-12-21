import { serverDb, usingSecretKey } from '../lib/db.js';

// Lightweight keep-alive endpoint, triggered daily by Vercel Cron (see vercel.json).
// Supabase free-tier projects pause automatically after ~7 days with no activity.
// This endpoint performs a trivial read so the project always shows recent activity
// and never silently goes offline between user sessions.
export default async function handler(req, res) {
  const supabase = serverDb();
  if (!supabase) {
    return res.status(500).json({ ok: false, error: 'Missing Supabase environment variables' });
  }

  try {
    // Cheapest possible real query — just count rows, don't fetch data.
    const { error } = await supabase
      .from('dossiers')
      .select('share_id', { count: 'exact', head: true });

    if (error) {
      return res.status(500).json({ ok: false, error: error.message, time: new Date().toISOString() });
    }

    // Reports only whether the server is using its secret key, so the
    // switch-over can be checked. No counts or case details.
    return res.status(200).json({ ok: true, secret_key: usingSecretKey(), time: new Date().toISOString() });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message, time: new Date().toISOString() });
  }
}
