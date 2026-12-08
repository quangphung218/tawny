import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh } from '../../src/data/store';
import { setLocale } from '../../src/i18n';
import { attachTimes, lineTime, parseTimePrefix, TIME_KEYS } from '../../src/transcript/times';

/* #162: attachTimes tách từ cả lời thoại một lần cho mỗi lượt, không phải một lần cho mỗi ý tóm tắt. Kết quả phải giống hệt
   cài cũ (chép nguyên văn bên dưới) trên dữ liệu mẫu và lời thoại dài 900 / 1.800 / 3.600 dòng. */

/* ---------- Cài cũ (src/transcript/times.ts trước #162) ---------- */
function tokens(str: any) { return String(str || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length >= 3); }
function oldGuessTime(n: any, text: string) {
  if (!n.transcript.length) return null;
  const want = tokens(text); if (want.length < 2) return null; const set = new Set(want);
  let best: number | null = null, bestScore = 0;
  n.transcript.forEach((l: any, i: number) => { const have = tokens(l[1]); if (!have.length) return; let hit = 0; have.forEach(w => { if (set.has(w)) hit++; }); const score = hit / Math.max(want.length, 3); if (hit >= 2 && score > bestScore) { bestScore = score; best = lineTime(l, i); } });
  return bestScore >= 0.34 ? best : null;
}
function oldAttachTimes(n: any, e: any) {
  if (!e) return e; e.times = e.times || {};
  TIME_KEYS.forEach(key => {
    const arr = e[key] || []; const out: any[] = [];
    arr.forEach((item: any, i: number) => {
      const isObj = typeof item === 'object' && item; const raw = isObj ? item.text : item;
      const p = parseTimePrefix(raw); if (p.t !== null) { if (isObj) item.text = p.text; else arr[i] = p.text; }
      out[i] = p.t !== null ? p.t : oldGuessTime(n, p.text);
    });
    e.times[key] = out;
  });
  return e;
}

/* Lời thoại dài tiếng Việt, có dòng không mốc giờ (lineTime đoán theo chỉ số), dòng rỗng, dòng chỉ có dấu câu */
const WORDS = 'ngân sách quý tới hợp đồng pháp chế khách hàng thiết kế đồng bộ lịch họp phỏng vấn ứng viên frontend báo cáo doanh thu tuần sau chạy thử bản phát hành phụ lục bảng giá nhóm'.split(' ');
function rand(seed: number) { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; }
function longNote(lines: number, seed = 1) {
  const r = rand(seed);
  const say = () => Array.from({ length: 8 + Math.floor(r() * 14) }, () => WORDS[Math.floor(r() * WORDS.length)]).join(' ');
  const transcript = Array.from({ length: lines }, (_, i) => i % 97 === 5 ? ['me', ''] : i % 89 === 7 ? ['me', '… !!'] : i % 13 === 0 ? ['me', say()] : ['minh', say(), i * 4]);
  return { id: 'n-long', transcript };
}
/** 12 ý tóm tắt: lấy từ khoá trong lời thoại (có ý khớp, có ý không), vài ý đã có [mm:ss], vài ý quá ngắn để đoán */
function summary(n: any, seed = 2) {
  const r = rand(seed); const pick = () => { const l = n.transcript[Math.floor(r() * n.transcript.length)][1] || 'không có gì'; return l.split(' ').slice(0, 6).join(' '); };
  return { summary: 'Tóm tắt', points: [pick(), pick(), '[12:30] Đã có mốc giờ', 'ok', pick()], decisions: [pick(), 'Một quyết định không liên quan gì cả'],
    actions: [{ text: pick(), owner: 'me', done: false }, { text: '[01:02:03] - việc có mốc', owner: 'me', done: false }, { text: pick(), owner: 'minh', done: false }],
    questions: [pick(), 'xyz abc'] };
}
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

beforeEach(() => { freezeTime(); mem.clear(); mountApp(); setLocale('vi'); replaceState(fresh()); });
afterEach(() => { setLocale('en'); vi.clearAllTimers(); vi.useRealTimers(); });

describe('#162 attachTimes giống hệt cài cũ', () => {
  it('mọi ghi chú mẫu (vi, en): tóm tắt sẵn có và tóm tắt dựng từ lời thoại', () => {
    for (const l of ['vi', 'en'] as const) for (const n of makeNotes(l)) {
      const cases = [n.enhanced, n.transcript.length ? summary(n) : null].filter(Boolean);
      for (const e of cases) {
        const a = clone(e); const b = clone(e);
        expect(attachTimes(n, a), `${l} ${n.id}`).toEqual(oldAttachTimes(n, b));
      }
    }
  });

  for (const lines of [900, 1800, 3600]) {
    it(`lời thoại ${lines} dòng, 12 ý`, () => {
      for (const seed of [1, 2, 3]) {
        const n = longNote(lines, seed); const e = summary(n, seed + 10);
        const a = attachTimes(n, clone(e)); const b = oldAttachTimes(n, clone(e));
        expect(a).toEqual(b);
        // Ca có ý: phần lớn ý lấy từ lời thoại phải được gán mốc giờ, để phép so ở trên có nghĩa
        expect(Object.values(a.times as Record<string, Array<number | null>>).flat().filter(x => x !== null).length).toBeGreaterThanOrEqual(6);
      }
    });
  }

  it('không lời thoại, lời thoại rỗng, mọi ý đã có [mm:ss]: không ném lỗi và không đọc lời thoại', () => {
    const e = () => ({ summary: 's', points: ['[00:10] a b c'], decisions: [], actions: [{ text: '[01:00] làm việc', owner: 'me', done: false }], questions: [] });
    expect(attachTimes({ id: 'x' }, e()).times).toEqual({ points: [10], decisions: [], actions: [60], questions: [] });
    expect(attachTimes({ id: 'x', transcript: [] }, e()).times).toEqual(oldAttachTimes({ id: 'x', transcript: [] }, e()).times);
    // Lời thoại rỗng, ý cần đoán: null như cũ
    const guess = { summary: 's', points: ['ngân sách quý tới'], decisions: [], actions: [], questions: [] };
    expect(attachTimes({ id: 'x', transcript: [] }, clone(guess)).times.points).toEqual([null]);
    expect(attachTimes({ id: 'x', transcript: [] }, null)).toBeNull();
  });

  it('dòng không có mốc giờ: lineTime theo chỉ số gốc của dòng (không phải chỉ số sau khi bỏ dòng rỗng)', () => {
    const n = { id: 'x', transcript: [['me', ''], ['me', '!!'], ['me', 'ngân sách quý tới cần chốt'], ['me', 'hợp đồng pháp chế', 99]] };
    const e = attachTimes(n, { points: ['ngân sách quý tới', 'hợp đồng pháp chế'], decisions: [], actions: [], questions: [] });
    expect(e.times.points).toEqual([lineTime(n.transcript[2], 2), 99]);
  });
});

/* Tiêu chí #162: 1.800 dòng, 12 ý dưới 40 ms. Ngưỡng trong test gấp đôi để máy CI dùng chung không làm test chập chờn;
   tỉ lệ so với cài cũ không phụ thuộc máy. */
describe('#162 thời gian', () => {
  it('1.800 dòng, 12 ý: nhanh hơn cài cũ ≥ 3×, median dưới 80 ms', () => {
    const n = longNote(1800, 7); const e = summary(n, 8);
    attachTimes(n, clone(e)); oldAttachTimes(n, clone(e));
    const time = (f: () => void) => { const t0 = performance.now(); f(); return performance.now() - t0; };
    const now = Array.from({ length: 7 }, () => time(() => attachTimes(n, clone(e))));
    const old = Array.from({ length: 7 }, () => time(() => oldAttachTimes(n, clone(e))));
    console.log('#162 attachTimes 1.800 dòng (ms):', { new: +median(now).toFixed(2), old: +median(old).toFixed(2) });
    expect(median(old) / median(now)).toBeGreaterThanOrEqual(3);
    expect(median(now)).toBeLessThan(80);
  }, 30_000);
});
