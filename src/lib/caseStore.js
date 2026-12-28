// Where cases live: in this browser's own database (IndexedDB), on the
// person's device. It holds far more than the old browser storage
// (localStorage, about 5 MB), so large cases no longer fail to save.
//
// Nothing here goes online. An online copy is made only when the person
// chooses to share a case (see App.jsx).

const DB_NAME = "goliathon";
const STORE = "kv";
const CASES_KEY = "cases";
const LEGACY_LS_KEY = "goliathon_cases_v3";

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("This browser can't store cases on the device."));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Could not open storage on this device."));
    req.onblocked = () => reject(new Error("Storage is blocked. Please close other Goliathon tabs and try again."));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

function run(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    const req = fn(store);
    if (req) req.onsuccess = () => { result = req.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error("Could not save on this device."));
    tx.onabort = () => reject(tx.error || new Error("Saving on this device was stopped (the device may be out of space)."));
  }));
}

// Read the cases. The first time, cases are moved across from the old
// browser storage; the old copy is removed only once the new one is safely
// written.
export async function loadStoredCases() {
  let cases = await run("readonly", (s) => s.get(CASES_KEY));
  if (Array.isArray(cases) && cases.length) return cases;
  let legacy = [];
  try { legacy = JSON.parse(localStorage.getItem(LEGACY_LS_KEY) || "[]"); } catch { legacy = []; }
  if (!Array.isArray(legacy)) legacy = [];
  if (legacy.length) {
    await run("readwrite", (s) => s.put(legacy, CASES_KEY));
    const check = await run("readonly", (s) => s.get(CASES_KEY));
    if (Array.isArray(check) && check.length === legacy.length) {
      try { localStorage.removeItem(LEGACY_LS_KEY); } catch {}
    }
  }
  return legacy;
}

// Save every change. Writes are queued so they land in order. If a write
// fails, a "goliathon-save-failed" event tells the page, so the person is
// told instead of losing work without knowing.
let queue = Promise.resolve();
export function storeCases(cases) {
  queue = queue
    .then(() => run("readwrite", (s) => s.put(cases, CASES_KEY)))
    .then(() => window.dispatchEvent(new CustomEvent("goliathon-save-ok")))
    .catch((e) => window.dispatchEvent(new CustomEvent("goliathon-save-failed", { detail: e?.message || String(e) })));
  return queue;
}

// Ask the browser not to clear Goliathon's storage when space runs low.
// Browsers may say no; that's fine, the backup reminder still applies.
export async function askToKeepStorage() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch {}
  return false;
}
