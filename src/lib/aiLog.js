// A record of how AI was used on each case, kept in this browser only.
//
// The judiciary's guidance for people without a lawyer recommends keeping a
// record of AI use: the date, the system or model, the task, and what you
// checked. Every AI call Goliathon makes on a case is logged here
// automatically; the person adds what they checked. Nothing is sent to the
// server. If a court asks whether AI was used, this record helps answer
// truthfully.

const KEY = "goliathon_ai_log_v1";
const MAX_PER_CASE = 1000;
let currentCase = null;

export function setAiLogCase(caseId) { currentCase = caseId || null; }

function loadAll() {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; }
}
function saveAll(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or blocked: the record is best-effort */ }
  try { window.dispatchEvent(new Event("goliathon-ai-log")); } catch { /* not in a browser */ }
}

// task: plain words for what the AI was asked to do.
// model: the model the server reports; never guessed.
export function logAiUse(task, model) {
  if (!currentCase) return;
  const all = loadAll();
  const list = all[currentCase] || [];
  list.push({ at: new Date().toISOString(), task: String(task || "AI task").slice(0, 200), model: model ? String(model) : "not reported", checks: "" });
  all[currentCase] = list.slice(-MAX_PER_CASE);
  saveAll(all);
}

export function getAiLog(caseId) { return loadAll()[caseId] || []; }

export function setAiLogChecks(caseId, index, checks) {
  const all = loadAll();
  const list = all[caseId] || [];
  if (!list[index]) return;
  list[index].checks = String(checks || "").slice(0, 500);
  all[caseId] = list;
  saveAll(all);
}

export function aiLogCsv(caseId) {
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = getAiLog(caseId).map(e => [new Date(e.at).toLocaleString("en-GB"), e.model, e.task, e.checks].map(q).join(","));
  return ["Date and time,System or model,Task,Checks undertaken", ...rows].join("\r\n");
}
