import type { TranscriptLine } from '../../../src/data/types';
import { lineTime } from '../../../src/transcript/times';
import type { Source } from '../../../src/transcript/quotes';

/** Câu gốc đã lưu (#394) của từng quyết định: dòng đang nói ở mỗi giây; null là quyết định không có câu gốc */
export function sourcesAt(lines: TranscriptLine[], times: (number | null)[]): Source[] {
  return times.map(t => {
    if (t === null) return { q: null }; let i = 0; lines.forEach((l, k) => { if (lineTime(l, k) <= t) i = k; }); const l = lines[i]!; const at = lineTime(l, i);
    return { q: { t: at, to: at, end: typeof l[3] === 'number' ? l[3] : at + 5, who: String(l[0]), c: 0 } };
  });
}
