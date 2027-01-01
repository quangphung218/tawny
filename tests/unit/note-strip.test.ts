import { sourcesAt } from './helpers/sources';
import { freezeTime, mountApp } from './helpers/env';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { state, ui } from '../../src/core/state';
import { onChange } from '../../src/events/forms';
import { setLocale } from '../../src/i18n';
import { rawDueTail } from '../../src/ai/due';
import { minutesHtml } from '../../src/export/minutes-page';
import { setDue } from '../../src/reminders/link';
import { render } from '../../src/router';
import { proc } from '../../src/processing';
import { patchSumState } from '../../src/screens/editor';
import { drawStrip, hasTimes, isMeeting, numbered, onlyBar, shortName, stripStats, voiceName, voices } from '../../src/screens/note-strip';

/* #351: phần tính toán của dải trên ghi chú, và các chỗ sửa dữ liệu từ tờ biên bản. Hành vi trên trang: tests/e2e/strip/. */
const note = (over: Record<string, any> = {}): any => ({ id: 'n1', title: 'Họp', date: '2026-12-24', start: '15:00', end: '15:45', calendar: false, attendees: ['me', 'spk2'], folder: '', tags: [], template: 'general', duration: 45, raw: 'Ý của tôi', speakers: { spk2: 'Trần Quốc Dũng' },
  transcript: [['spk2', 'Chào mọi người', 0, 5], ['me', 'Chốt thứ Sáu nhé', 10, 14], ['spk3', 'Vâng', 20, 22]], enhanced: { summary: 'Tóm tắt', points: [], decisions: ['Phát hành thứ Sáu'], actions: [{ text: 'Gửi báo giá', owner: 'spk2', done: false }], questions: [], times: { decisions: [10] } }, ...over });
const open = (n: any) => { state.notes = [n]; state.settings.onboarded = true; ui.viewVer = {}; ui.current = ''; history.replaceState(null, '', `#/note/${n.id}`); render(); };
beforeEach(() => { freezeTime(); mountApp(); setLocale('vi'); proc.noteId = ''; proc.kind = ''; });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('tên và màu người nói', () => {
  it('tên gọi: từ cuối của tên Việt, từ đầu của tên khác; nhãn chung giữ nguyên', () => {
    expect(['Trần Quốc Dũng', 'Minh Thu', 'Việt Hùng', 'Carlos Vega', 'Emma Clark', 'Người bên kia', 'Dũng'].map(shortName)).toEqual(['Dũng', 'Thu', 'Hùng', 'Carlos', 'Emma', 'Người bên kia', 'Dũng']);
  });
  it('bạn một màu, người khác theo thứ tự nói đầu tiên, từ người thứ sáu dùng chung màu', () => {
    const t = ['spk2', 'me', 'spk3', 'spk2', 'spk4', 'spk5', 'spk6', 'spk7', 'spk8'].map(w => [w, 'x', 0, 1]); expect([...voices({ transcript: t } as any)]).toEqual([['me', 'me'], ['spk2', 'them'], ['spk3', '2'], ['spk4', '3'], ['spk5', '4'], ['spk6', '5'], ['spk7', '6'], ['spk8', '6']]);
  });
  it('người dùng là "Bạn", trừ khi micro của ghi chú được đặt tên khác', () => { expect(voiceName(note(), 'me')).toBe('Bạn'); expect(voiceName(note({ speakers: { me: 'Phòng họp 2' } }), 'me')).toBe('Phòng họp 2'); expect(voiceName(note(), 'spk2')).toBe('Trần Quốc Dũng'); });
  it('chỉ xem một người: cột chia đôi chỉ giữ nửa của người đó', () => {
    const b = { height: 1, who: 'spk2', split: { up: 0.6, down: 0.4 } }; expect(onlyBar(b, 'me').split).toEqual({ up: 0, down: 0.4 }); expect(onlyBar(b, 'spk2').split).toEqual({ up: 0.6, down: 0 });
    expect(onlyBar(b, 'spk3')).toEqual({ height: 0, who: '' }); expect(onlyBar({ height: 0.5, who: 'me' }, 'spk2').height).toBe(0); expect(onlyBar(b, '')).toBe(b);
  });
});
describe('ghi chú nào có dải', () => {
  it('có lời thoại, file ghi âm hay biên bản; ghi chú gõ tay và ghi chú trong thùng rác thì không', () => {
    expect([note(), note({ transcript: [], enhanced: null, audio: { id: 'a' } }), note({ transcript: [] }), note({ transcript: [], enhanced: null }), note({ deletedAt: 1 }), null].map(isMeeting)).toEqual([true, true, true, false, false, false]);
  });
  it('file chữ không có giờ: không hiện giờ đoán', () => { expect(hasTimes(note())).toBe(true); expect(hasTimes(note({ transcript: [['me', 'a'], ['me', 'b']] }))).toBe(false); });
});
it('đánh số như trang biên bản: bỏ dòng trống, giữ vị trí gốc; số trên trang và trên file là một', () => {
  const n = note(); n.enhanced.decisions = ['', 'Một', '  ', 'Hai']; n.enhanced.sources = sourcesAt(n.transcript, [0, 10, null, 20]);
  expect(numbered(n, n.enhanced)).toEqual([{ i: 1, text: 'Một', at: 10, n: 1 }, { i: 3, text: 'Hai', at: 20, n: 2 }]); expect(numbered(n, null)).toEqual([]); expect(numbered(n, { ...n.enhanced, by: { provider: 'local' } })).toEqual([]);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200); open(n); const page = document.createElement('div'); const m = minutesHtml(n, { lang: 'vi', t: (k => k) as any, owner: () => '', text: s => s, summary: true, quote: () => null }); page.innerHTML = m.wave + m.band;
  const text = (root: ParentNode, sel: string) => [...root.querySelectorAll(sel)].map(x => x.textContent!.trim());
  expect(text(document, '.strip-flag')).toEqual(text(page, '.wide .num')); expect(text(document, '.dec-text')).toEqual(['Một', 'Hai']); expect(text(document, '.dec-num')).toEqual(['1', '2']);
});
describe('hạn sửa trên tờ biên bản', () => {
  it('ghi như model ghi: cuối chữ của việc, đọc ngày theo cùng luật; rỗng là bỏ hạn', () => {
    const n = note(); const a = n.enhanced.actions[0]; setDue(n, a, '28/12'); expect(a.due).toBe('2026-12-28'); expect(rawDueTail(a.text)).toContain('28/12'); expect(a.text.startsWith('Gửi báo giá')).toBe(true);
    setDue(n, a, '30/12'); expect(a.due).toBe('2026-12-30'); expect(a.text).not.toContain('28/12'); setDue(n, a, 'sau Tết'); expect(a.due || '').toBe(''); expect(rawDueTail(a.text)).toContain('sau Tết');
    setDue(n, a, '  '); expect(a.text).toBe('Gửi báo giá'); expect('due' in a).toBe(false);
  });
});
describe('người làm', () => {
  const pick = (n: any, value: string) => { open(n); const s = document.querySelector<HTMLSelectElement>('#owner-0')!; s.value = value; onChange({ target: s } as any); return n.enhanced.actions[0]; };
  it('chọn người, chọn "Chưa giao", và "=" giữ nguyên tên người ngoài cuộc họp', () => {
    expect(pick(note(), '')).toMatchObject({ noOwner: true }); const n = note(); n.enhanced.actions[0] = { text: 'x', owner: 'me', otherOwner: 'Carlos Vega', done: false };
    expect(pick(n, '=')).toMatchObject({ owner: 'me', otherOwner: 'Carlos Vega' }); const a = pick(n, 'spk2'); expect(a.owner).toBe('spk2'); expect(a.otherOwner).toBeUndefined(); expect(a.noOwner).toBeUndefined();
  });
});
describe('dữ liệu trong dải đều qua esc', () => {
  it('tên, quyết định, dấu và id có thẻ HTML không thành phần tử', () => {
    const x = '"><img src=x onerror=1>'; const n = note({ speakers: { spk2: x }, marks: [{ t: 12, label: x }], shots: [{ id: x, t: 15 }] }); n.enhanced.decisions = [x]; n.enhanced.sources = sourcesAt(n.transcript, [10]); n.enhanced.actions[0].text = x; n.enhanced.actions.push({ text: 'y', owner: 'me', otherOwner: x, done: false });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200); open(n); drawStrip(); expect(document.querySelector('.strip-flag')!.getAttribute('aria-label')).toContain(x); expect(document.querySelectorAll('.is-meet img[src="x"]')).toHaveLength(0);
    expect(document.querySelector('.strip-star')!.getAttribute('aria-label')).toContain(x);
  });
});
it('vẽ lại màn khi dải không đổi: không dựng lại dải', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200); open(note()); const was = stripStats.draws; const box = document.querySelector('#strip-box .strip-in'); render(); render(); expect(stripStats.draws).toBe(was); expect(document.querySelector('#strip-box .strip-in')).toBe(box);
});
describe('khung báo viết biên bản', () => {
  const bare = (o = {}) => note({ enhanced: null, ...o }); const st = () => document.querySelector<HTMLElement>('#sum-state')!;
  it('đang viết, lỗi, và như thường; vá tại chỗ nên ô ghi chú là cùng một node', () => {
    const n = bare(); open(n); const area = document.querySelector('#notes-area'); expect(st().hidden).toBe(true);
    Object.assign(proc, { noteId: n.id, kind: 'sum', t0: Date.now(), detail: 'Ollama · qwen' }); patchSumState(); expect(st().dataset.state).toBe('busy'); expect(st().querySelector('h2')!.textContent).toBe('Đang viết biên bản…'); expect(st().querySelector<HTMLElement>('.sum-acts')!.hidden).toBe(true);
    proc.noteId = ''; n.sumFail = true; patchSumState(); expect(st().dataset.state).toBe('fail'); expect(st().querySelector<HTMLElement>('.sum-acts')!.hidden).toBe(false); expect(st().querySelector<HTMLElement>('[data-action="proc-cancel"]')!.hidden).toBe(true);
    delete n.sumFail; patchSumState(); expect(st().hidden).toBe(true); expect(document.querySelector('#notes-area')).toBe(area);
  });
  it('việc khác đang chạy (chép lời) không hiện "Đang viết biên bản…"', () => { const n = bare(); Object.assign(proc, { noteId: n.id, kind: '', t0: Date.now() }); open(n); expect(st().dataset.state).toBe(''); });
});
it('từ điển vi và en của dải có cùng khoá', () => {
  const keys = (l: string) => [...readFileSync(`src/i18n/${l}/editor.ts`, 'utf8').matchAll(/'(strip\.[\w.]+)'/g)].map(m => m[1]).sort(); expect(keys('vi').length).toBeGreaterThan(10); expect(keys('vi')).toEqual(keys('en'));
});
