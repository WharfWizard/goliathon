// The owner key for the case on screen. It is created on this device, kept
// with the case in this browser and in the saved case file, and sent with
// every change, delete and chat request. Goliathon's server keeps only a
// fingerprint of it, so a share link alone can never change a case.
let current = null;

export function setOwnerKey(k) { current = k || null; }

export function ownerHeaders(h = {}) {
  return current ? { ...h, 'x-goliathon-owner-key': current } : h;
}

export function newOwnerKey() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}
