import type { Note } from '../data/types';

/* ---------- Mốc thời gian cho từng ý tóm tắt ---------- */
export const TIME_KEYS = ['points', 'decisions', 'actions', 'questions'];
export function parseTimePrefix(str) {
  const m = String(str || '').match(/^\s*\[\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*\]\s*[-–:]?\s*/);
  if (!m) return { t: null, text: String(str || '') };
  const t = m[3] !== undefined ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
  return { t, text: String(str).slice(m[0].length) };
}
function tokens(str) { return String(str || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 3); }
/** toks(): từ của từng dòng lời thoại, tách một lần cho cả lượt attachTimes (#162); chỉ tách khi có ý cần đoán. */
function guessTime(n, text, toks: () => string[][]) {
  if (!n.transcript.length) return null;
  const want = tokens(text); if (want.length < 2) return null; const set = new Set(want);
  const lines = toks(); const div = Math.max(want.length, 3);
  let best = null, bestScore = 0;
  for (let i = 0; i < lines.length; i++) {
    const have = lines[i]; if (!have.length) continue;
    let hit = 0; for (const w of have) if (set.has(w)) hit++;
    const score = hit / div; if (hit >= 2 && score > bestScore) { bestScore = score; best = lineTime(n.transcript[i], i); }
  }
  return bestScore >= 0.34 ? best : null;
}
export function attachTimes(n, e) {
  if (!e) return e; e.times = e.times || {};
  let cache: string[][] | null = null; const toks = () => cache || (cache = n.transcript.map(l => tokens(l[1])));
  TIME_KEYS.forEach(key => {
    const arr = e[key] || []; const out = [];
    arr.forEach((item, i) => {
      const isObj = typeof item === 'object' && item; const raw = isObj ? item.text : item;
      const p = parseTimePrefix(raw); if (p.t !== null) { if (isObj) item.text = p.text; else arr[i] = p.text; }
      out[i] = p.t !== null ? p.t : guessTime(n, p.text, toks);
    });
    e.times[key] = out;
  });
  return e;
}
export function lineTime(line, i) { return typeof line[2] === 'number' ? line[2] : i * 24 + 6; }
/** Giây của từng quyết định trong bản tóm tắt, cùng thứ tự với enhanced.decisions; null là không biết. Bản tóm tắt chưa có mốc thì tính
    như màn ghi chú, không ghi vào ghi chú. */
export function decisionTimes(n: Pick<Note, 'transcript' | 'enhanced'>): (number | null)[] {
  const list = n.enhanced?.decisions || [];
  const times = n.enhanced?.times?.decisions || attachTimes(n, { decisions: [...list] }).times.decisions;
  return list.map((_, i) => (typeof times[i] === 'number' ? times[i] : null));
}
