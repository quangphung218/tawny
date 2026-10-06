/* ---------- Mốc thời gian cho từng ý tóm tắt ---------- */
export const TIME_KEYS = ['points', 'decisions', 'actions', 'questions'];
export function parseTimePrefix(str) {
  const m = String(str || '').match(/^\s*\[\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*\]\s*[-–:]?\s*/);
  if (!m) return { t: null, text: String(str || '') };
  const t = m[3] !== undefined ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
  return { t, text: String(str).slice(m[0].length) };
}
function tokens(str) { return String(str || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 3); }
function guessTime(n, text) {
  if (!n.transcript.length) return null;
  const want = tokens(text); if (want.length < 2) return null; const set = new Set(want);
  let best = null, bestScore = 0;
  n.transcript.forEach((l, i) => { const have = tokens(l[1]); if (!have.length) return; let hit = 0; have.forEach(w => { if (set.has(w)) hit++; }); const score = hit / Math.max(want.length, 3); if (hit >= 2 && score > bestScore) { bestScore = score; best = lineTime(l, i); } });
  return bestScore >= 0.34 ? best : null;
}
export function attachTimes(n, e) {
  if (!e) return e; e.times = e.times || {};
  TIME_KEYS.forEach(key => {
    const arr = e[key] || []; const out = [];
    arr.forEach((item, i) => {
      const isObj = typeof item === 'object' && item; const raw = isObj ? item.text : item;
      const p = parseTimePrefix(raw); if (p.t !== null) { if (isObj) item.text = p.text; else arr[i] = p.text; }
      out[i] = p.t !== null ? p.t : guessTime(n, p.text);
    });
    e.times[key] = out;
  });
  return e;
}
export function lineTime(line, i) { return typeof line[2] === 'number' ? line[2] : i * 24 + 6; }
