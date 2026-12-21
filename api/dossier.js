import { serverDb } from '../lib/db.js';
import { originAllowed } from '../lib/ai-key.js';
import { ownerKeyFrom, hashKey, stripProtected, publicRow, accessFor } from '../lib/owner.js';

// Cases (dossiers).
//   GET    ?share_id=...   view. Anyone with the link, unless sharing is off.
//                          The owner (owner key header) can always view.
//   POST/PUT {share_id,...} save. Owner key required.
//   DELETE {share_id}       delete. Owner key required.
//
// 'legacy' access means the database does not have the owner_key_hash
// column yet (the SQL has not been run). Saves then work as before, so
// nothing breaks during the switch-over.
const NOT_FOUND = { error: 'This case is not available. The link may have been switched off.' };

export default async function handler(req, res) {
  // Goliathon's own pages are on the same site and need no CORS headers.
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && !originAllowed(req)) {
    return res.status(403).json({ error: 'Not allowed' });
  }

  const supabase = serverDb();
  if (!supabase) return res.status(500).json({ error: 'Missing Supabase environment variables' });
  const key = ownerKeyFrom(req);

  const loadRow = async (share_id) => {
    const { data, error } = await supabase.from('dossiers').select('*').eq('share_id', share_id).maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  };

  try {
    if (req.method === 'GET') {
      const { share_id } = req.query;
      if (!share_id) return res.status(400).json({ error: 'share_id required' });
      const row = await loadRow(share_id);
      if (!row) return res.status(404).json(NOT_FOUND);
      const access = accessFor(row, key);
      const isOwner = access === 'owner';
      if (!isOwner && row.share_enabled === false) return res.status(404).json(NOT_FOUND);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ ...publicRow(row), is_owner: isOwner, has_owner: Boolean(row.owner_key_hash) });
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const { burden_of_proof_letter, is_owner, has_owner, ...body } = req.body || {};
      const fields = stripProtected(body);
      const share_id = fields.share_id;
      if (!share_id || typeof share_id !== 'string') return res.status(400).json({ error: 'share_id required' });

      const row = await loadRow(share_id);
      const toSave = { ...fields, updated_at: new Date().toISOString() };

      if (row) {
        const access = accessFor(row, key);
        if (access === 'none') return res.status(403).json({ error: 'Only the person who holds this case can change it.', code: 'not_owner' });
        if (access === 'claim') toSave.owner_key_hash = hashKey(key);
      } else {
        if (!key) return res.status(400).json({ error: 'Owner key required', code: 'owner_key_missing' });
        toSave.owner_key_hash = hashKey(key);
      }

      let result = await supabase.from('dossiers').upsert(toSave, { onConflict: 'share_id' }).select().single();
      // Before the owner-key SQL is run, the column does not exist yet.
      if (result.error && /owner_key_hash|share_enabled/.test(result.error.message || '')) {
        const { owner_key_hash, share_enabled, ...older } = toSave;
        result = await supabase.from('dossiers').upsert(older, { onConflict: 'share_id' }).select().single();
      }
      if (result.error) return res.status(500).json({ error: result.error.message });
      return res.status(200).json({ ...publicRow(result.data), is_owner: true });
    }

    if (req.method === 'DELETE') {
      const { share_id } = req.body || {};
      if (!share_id) return res.status(400).json({ error: 'share_id required' });
      const row = await loadRow(share_id);
      if (!row) return res.status(200).json({ deleted: true });
      const access = accessFor(row, key);
      if (access !== 'owner' && access !== 'claim' && access !== 'legacy') {
        return res.status(403).json({ error: 'Only the person who holds this case can delete it.', code: 'not_owner' });
      }
      // Remove the case's chat messages and any stored files too.
      await supabase.from('case_chat_messages').delete().eq('case_id', share_id);
      try {
        const { data: files } = await supabase.storage.from('evidence-uploads').list(share_id, { limit: 1000 });
        if (files && files.length) await supabase.storage.from('evidence-uploads').remove(files.map(f => `${share_id}/${f.name}`));
      } catch (_) {}
      const { error } = await supabase.from('dossiers').delete().eq('share_id', share_id);
      if (error) return res.status(500).json({ error: error.message });
      return res.status(200).json({ deleted: true });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message || 'Server error' });
  }

  return res.status(405).end();
}
