import { originAllowed } from '../lib/ai-key.js';
import { serverDb, EVIDENCE_BUCKET } from '../lib/db.js';

// Gives the browser a one-time address to upload ONE large PDF to file
// storage. The browser can no longer write to storage with the public key,
// so this is the only way in. The server chooses the file's path, the
// address works once, and the file is deleted again as soon as it has been
// read (see api/process-large-file.js).
const MAX_BYTES = 20 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!originAllowed(req)) return res.status(403).json({ error: 'Not allowed' });

  const { caseId, filename, size } = req.body || {};
  if (!caseId || typeof caseId !== 'string' || !/^[A-Za-z0-9_-]{4,80}$/.test(caseId)) {
    return res.status(400).json({ error: 'caseId required' });
  }
  if (typeof size === 'number' && size > MAX_BYTES) {
    return res.status(413).json({ error: 'File is larger than 20MB. Please split it into smaller parts.' });
  }

  const supabase = serverDb();
  if (!supabase) return res.status(500).json({ error: 'Missing Supabase environment variables' });

  const safeName = String(filename || 'document.pdf').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);
  const path = `${caseId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;

  const { data, error } = await supabase.storage.from(EVIDENCE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return res.status(500).json({ error: error?.message || 'Could not prepare upload' });
  return res.status(200).json({ path: data.path || path, token: data.token });
}
