// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { en } from '../../src/i18n/en';
import { vi } from '../../src/i18n/vi';
import { en as mainEn } from '../../electron/i18n/en';
import { vi as mainVi } from '../../electron/i18n/vi';
import ALLOWED from './fixtures/copy-local-allowed.json';

/* #246 (#222): chỉ chỗ chọn AI và cảnh báo gửi lên mạng được nói "local" / "trên máy" (#275 bỏ công tắc Chỉ trên máy).
   Thêm khoá mới có từ này thì ghi khoá kèm lý do vào tests/unit/fixtures/copy-local-allowed.json.
   Khoá của electron/i18n có tiền tố `main:`. Dữ liệu mẫu (khoá có "sample.") không tính. */

const EN_WORD = /(?<!\{)\blocal(ly)?\b|\bon[- ]device\b|\bon (this|your|the) (computer|mac|device|machine)\b/iu; // (?<!\{) bỏ tham số ICU {local, …}
const VI_WORD = /trên máy|tren may|cục bộ|cuc bo/iu; // có dấu, hoặc không dấu hoàn toàn: "trên mây" (cloud) không khớp
/** Có từ cần giữ hiếm không. Quét cả hai mẫu cho cả hai ngôn ngữ: câu vi đôi khi để nguyên "local". */
const saysLocal = (text: string) => { const t = text.normalize('NFC'); return EN_WORD.test(t) || VI_WORD.test(t); };

const SAMPLE_ARG = '{x}';
/** Mọi chuỗi trong từ điển theo khoá phẳng. Giá trị là hàm thì gọi với tham số mẫu rồi quét kết quả. */
const flat = (o: unknown, p = ''): [string, string][] => {
  if (typeof o === 'string') return [[p.replace(/\.$/, ''), o]];
  if (typeof o === 'function') {
    let r: unknown;
    try { r = (o as (...a: unknown[]) => unknown)(...Array(Math.max(o.length, 1)).fill(SAMPLE_ARG)); } catch { return []; }
    return flat(r, p);
  }
  if (o && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => flat(v, `${p}${k}.`));
  return [];
};

const dicts = { en: [en, mainEn], vi: [vi, mainVi] } as const;
const entries = (lang: keyof typeof dicts) =>
  dicts[lang].flatMap((d, i) => flat(d).map(([k, v]) => [(i ? 'main:' : '') + k, v] as const))
    .filter(([k]) => !/^(main:)?sample\./.test(k)); // chỉ namespace dữ liệu mẫu ở gốc (src/i18n/en/index.ts:40)
const hits = (lang: keyof typeof dicts) => entries(lang).filter(([, v]) => saysLocal(v)).map(([k]) => k);

describe('copy-local-guard: khớp từ', () => {
  it.each([
    'Local only', 'Choose a local model.', 'recognize speech locally', 'On-device recognition', 'On device or Google',
    'on this computer', 'on your Mac', 'LOCAL', 'Chỉ trên máy', 'Trên máy hoặc Google', 'TRÊN MÁY', 'chạy tren may',
    'lưu cục bộ', 'Trên máy', // dạng NFD
  ])('khớp: %s', s => expect(saysLocal(s)).toBe(true));
  it.each([
    'location', 'locale', 'Localization', 'localhost:11434', '{local, plural, one {# model} other {# models}}', '{local}',
    'lưu trên mây', 'máy chủ trên mạng', 'on the server',
  ])('không khớp: %s', s => expect(saysLocal(s)).toBe(false));
  it('giá trị là hàm: gọi với tham số mẫu và quét kết quả', () => {
    expect(flat({ a: { b: (n: string) => `Runs locally ${n}`, c: () => ['x', 'trên máy'] } })).toEqual([
      ['a.b', 'Runs locally {x}'], ['a.c.0', 'x'], ['a.c.1', 'trên máy'],
    ]);
  });
});

describe('copy-local-guard: từ điển', () => {
  for (const lang of ['en', 'vi'] as const) {
    it(`${lang}: "local" / "trên máy" chỉ có ở khoá được phép (#222)`, () => {
      const extra = hits(lang).filter(k => !(k in ALLOWED));
      expect(extra, 'Khoá mới nói "local"/"trên máy": bỏ từ đó, hoặc thêm khoá kèm lý do vào tests/unit/fixtures/copy-local-allowed.json').toEqual([]);
    });
  }
  it('mỗi khoá được phép còn tồn tại, còn chứa từ, và có lý do', () => {
    const all = new Set([...entries('en'), ...entries('vi')].map(([k]) => k));
    const used = new Set([...hits('en'), ...hits('vi')]);
    const stale = Object.entries(ALLOWED as Record<string, string>)
      .filter(([k, why]) => !all.has(k) || !used.has(k) || !String(why).trim()).map(([k]) => k);
    expect(stale, 'Xoá khoá này khỏi copy-local-allowed.json (khoá đã mất, hết chứa từ, hoặc thiếu lý do)').toEqual([]);
  });
});
