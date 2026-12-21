import crypto from 'crypto';

// Owner keys. The person who creates a case gets a long random key that is
// kept only on their device (and in their saved case file). The server keeps
// only a fingerprint (SHA-256) of it, in dossiers.owner_key_hash.
//
// - Viewing through a share link needs no key, unless sharing is switched off.
// - Changing, deleting, chatting with or switching sharing for a case needs
//   the owner key.
// - Cases saved before owner keys existed have no fingerprint. The first
//   save from the device that holds the case records its key (a one-time
//   claim). After that, only that key works.
export const OWNER_HEADER = 'x-goliathon-owner-key';
const KEY_PATTERN = /^[a-f0-9]{64}$/;

export function ownerKeyFrom(req) {
  const raw = req.headers[OWNER_HEADER];
  const k = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return KEY_PATTERN.test(k) ? k : null;
}

export function hashKey(k) {
  return crypto.createHash('sha256').update(k).digest('hex');
}

function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// Fields a browser must never set directly.
export function stripProtected(fields) {
  const { owner_key_hash, ...rest } = fields || {};
  return rest;
}

// Remove server-only fields before sending a case to a browser.
export function publicRow(row) {
  if (!row) return row;
  const { owner_key_hash, ...rest } = row;
  return rest;
}

// Decide what this request may do with an existing case row.
// Returns 'owner' | 'claim' | 'none'.
export function accessFor(row, key) {
  if (!row || !('owner_key_hash' in row)) return key ? 'legacy' : 'none';
  if (!row.owner_key_hash) return key ? 'claim' : 'none';
  if (key && sameHash(row.owner_key_hash, hashKey(key))) return 'owner';
  return 'none';
}
