import { serverDb } from '../lib/db.js';
import { originAllowed } from '../lib/ai-key.js';

export default async function handler(req, res) {
  // No cross-site access: Goliathon's own pages are on the same site, so they
  // need no CORS headers. Changes and deletions are accepted only from
  // Goliathon's own pages.
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && !originAllowed(req)) {
    return res.status(403).json({ error: 'Not allowed' });
  }

  const supabase = serverDb();
  if (!supabase) return res.status(500).json({ error: 'Missing Supabase environment variables' });

  if (req.method === 'GET') {
    const { share_id } = req.query;
    if (!share_id) return res.status(400).json({ error: 'share_id required' });
    const { data, error } = await supabase.from('dossiers').select('*').eq('share_id', share_id).single();
    if (error) return res.status(404).json({ error: error.message });
    return res.status(200).json(data);
  }

  if (req.method === 'POST') {
    const { burden_of_proof_letter, ...fields } = req.body;
    const { data, error } = await supabase.from('dossiers').upsert(
      { ...fields, updated_at: new Date().toISOString() },
      { onConflict: 'share_id' }
    ).select().single();
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json(data);
  }

  if (req.method === 'PUT') {
    const { share_id, ...updates } = req.body;
    if (!share_id) return res.status(400).json({ error: 'share_id required' });
    const { data, error } = await supabase.from('dossiers').upsert(
      { share_id, ...updates, updated_at: new Date().toISOString() },
      { onConflict: 'share_id' }
    ).select().single();
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json(data);
  }

  if (req.method === 'DELETE') {
    const { share_id } = req.body;
    if (!share_id) return res.status(400).json({ error: 'share_id required' });
    const { error } = await supabase.from('dossiers').delete().eq('share_id', share_id);
    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ deleted: true });
  }

  return res.status(405).end();
}