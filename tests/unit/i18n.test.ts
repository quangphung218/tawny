// @vitest-environment node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { allLocales, getLocale, setLocale, t, tIn } from '../../src/i18n';
import { en } from '../../src/i18n/en';
import { formatMessage } from '../../src/i18n/format';
import { vi } from '../../src/i18n/vi';

/* Hạ tầng i18n: nội suy, số nhiều ICU tối thiểu, không escape, và hai từ điển khớp nhau (key, tham số, thẻ HTML). */

afterEach(() => setLocale('en'));

describe('formatMessage', () => {
  it('nội suy {name}, thiếu tham số thì giữ nguyên chỗ đó', () => {
    expect(formatMessage('Hi {name}, {n} left', { name: 'Ann', n: 3 }, 'en-US')).toBe('Hi Ann, 3 left');
    expect(formatMessage('Hi {name}', {}, 'en-US')).toBe('Hi {name}');
  });
  it('số nhiều tiếng Anh: one / other / =0, # là số đã định dạng', () => {
    const m = '{count, plural, =0 {No notes} one {# note} other {# notes}}';
    expect(formatMessage(m, { count: 0 }, 'en-US')).toBe('No notes');
    expect(formatMessage(m, { count: 1 }, 'en-US')).toBe('1 note');
    expect(formatMessage(m, { count: 2 }, 'en-US')).toBe('2 notes');
    expect(formatMessage(m, { count: 1200 }, 'en-US')).toBe('1,200 notes');
  });
  it('tiếng Việt chỉ có nhánh other', () => {
    expect(formatMessage('{count, plural, other {# ghi chú}}', { count: 1 }, 'vi-VN')).toBe('1 ghi chú');
  });
  it('nhánh số nhiều chứa tham số khác', () => {
    expect(formatMessage('{count, plural, one {# file in {folder}} other {# files in {folder}}}', { count: 2, folder: 'Work' }, 'en-US')).toBe('2 files in Work');
  });
  it('khối {…} không đúng cú pháp (JSON trong prompt) giữ nguyên văn', () => {
    const json = '{"summary":"3 sentences","items":["..."]}';
    expect(formatMessage(`Reply with ${json} only. {name}`, { name: 'x' }, 'en-US')).toBe(`Reply with ${json} only. x`);
  });
  it('không escape tham số: chỗ dựng HTML tự bọc esc()', () => {
    expect(formatMessage('Saved “{name}”', { name: '<b>&' }, 'en-US')).toBe('Saved “<b>&”');
  });
});

describe('t / tIn / setLocale', () => {
  it('mặc định English, đổi sang tiếng Việt áp ngay, giá trị lạ về English', () => {
    expect(getLocale()).toBe('en');
    expect(t('common.close')).toBe('Close');
    setLocale('vi'); expect(t('common.close')).toBe('Đóng');
    setLocale('fr'); expect(getLocale()).toBe('en');
  });
  it('số nhiều qua t()', () => {
    expect(t('common.notes', { count: 1 })).toBe('1 note');
    expect(t('common.notes', { count: 3 })).toBe('3 notes');
    expect(tIn('vi', 'common.notes', { count: 3 })).toBe('3 ghi chú');
  });
  it('allLocales trả mọi bản dịch của một key', () => {
    expect(allLocales('common.untitledNote')).toEqual(['Untitled note', 'Ghi chú không tên']);
  });
});

/* ---------- Hai từ điển khớp nhau ---------- */
/** Tên tham số của một chuỗi: {name} và biến của {x, plural, …}, kể cả trong nhánh */
export function paramsOf(msg: string): string[] {
  const out = new Set<string>();
  for (const m of msg.matchAll(/\{\s*([A-Za-z_]\w*)\s*(?:,\s*plural\s*,|\})/g)) out.add(m[1]);
  return [...out].sort();
}
/** Thẻ HTML trong chuỗi, theo thứ tự tên (không tính thuộc tính) */
export function tagsOf(msg: string): string[] { return [...msg.matchAll(/<\/?([a-z][\w-]*)/gi)].map(m => m[0].toLowerCase().replace(/\s.*/, '')).sort(); }

function compare(a: Record<string, Record<string, string>>, b: Record<string, Record<string, string>>) {
  const bad: string[] = [];
  for (const area of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[area] || {}; const y = b[area] || {};
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const id = `${area}.${k}`;
      if (!(k in x)) { bad.push(`${id}: thiếu ở en`); continue; }
      if (!(k in y)) { bad.push(`${id}: thiếu ở vi`); continue; }
      if (typeof y[k] !== 'string' || !y[k].trim()) bad.push(`${id}: vi rỗng`);
      if (paramsOf(x[k]).join() !== paramsOf(y[k]).join()) bad.push(`${id}: tham số en [${paramsOf(x[k])}] ≠ vi [${paramsOf(y[k])}]`);
      if (tagsOf(x[k]).join() !== tagsOf(y[k]).join()) bad.push(`${id}: thẻ HTML en [${tagsOf(x[k])}] ≠ vi [${tagsOf(y[k])}]`);
    }
  }
  return bad;
}

describe('từ điển en và vi', () => {
  it('cùng key, cùng tham số, cùng thẻ HTML ở mọi vùng', () => {
    expect(compare(en as any, vi as any)).toEqual([]);
  });
  it('bộ so khớp bắt được key thiếu, tham số lệch, thẻ lệch', () => {
    expect(compare({ a: { x: 'X {n}', y: 'Y', z: '<b>Z</b>' } }, { a: { x: 'X {m}', z: 'Z' } })).toEqual([
      'a.x: tham số en [n] ≠ vi [m]', 'a.y: thiếu ở vi', 'a.z: thẻ HTML en [</b,<b] ≠ vi []',
    ]);
    expect(paramsOf('{count, plural, one {# in {folder}} other {# in {folder}}}')).toEqual(['count', 'folder']);
  });
  it('từ điển của tiến trình chính (electron/i18n) cũng khớp', async () => {
    const dir = path.resolve(import.meta.dirname, '../../electron/i18n');
    expect(existsSync(path.join(dir, 'en.ts')), 'electron/i18n/en.ts').toBe(true);
    const e = await import('../../electron/i18n/en');
    const v = await import('../../electron/i18n/vi');
    expect(compare({ main: e.en as any }, { main: v.vi as any })).toEqual([]);
  });
});
