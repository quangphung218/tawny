import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state, ui } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { flushSave, installSaveFlush, save, SAVE_IDLE_MS, SAVE_MAX_WAIT_MS, savePending } from '../../src/data/save';
import { clearStoreIssue, fresh, STORE_KEY, storeIssue } from '../../src/data/store';
import { wipeAll } from '../../src/events/click';
import { onFocusOut, onInput } from '../../src/events/forms';
import { render } from '../../src/router';

/* #71: ô tiêu đề và ô ghi chú tay không ghi localStorage theo từng phím. Lưu gộp sau 400 ms ngừng gõ (muộn nhất 2 s khi gõ liên tục),
   lưu ngay khi rời ô, cửa sổ mất focus, bị ẩn, trang đóng. Mọi chỗ gọi save() khác vẫn ghi ngay. */
const NOTE = 'n-standup-0210';
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const stored = () => JSON.parse(mem.get(STORE_KEY)!);
const storedNote = () => stored().notes.find((n: any) => n.id === NOTE);
let writes = 0;

/** Gõ từng ký tự như người dùng: mỗi phím đổi value rồi bắn input */
function type(el: HTMLInputElement | HTMLTextAreaElement, text: string, gapMs = 0) {
  for (const ch of text) { el.value += ch; onInput({ target: el }); if (gapMs) vi.advanceTimersByTime(gapMs); }
}
const area = () => $<HTMLTextAreaElement>('#notes-area');
const title = () => $<HTMLInputElement>('#note-title-input');

beforeAll(() => { installSaveFlush(); });
beforeEach(() => {
  freezeTime();
  mem.clear(); mountApp(); clearStoreIssue();
  replaceState(fresh()); state.settings.onboarded = true;
  save();
  history.replaceState(null, '', `#/note/${NOTE}`); state.settings.enhHintSeen = true; render(); ui.noteTab = 'mine'; render(); // ghi chú có biên bản mở ở tab Biên bản (#351)
  writes = 0;
  const set = localStorage.setItem;
  vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => { if (k === STORE_KEY) writes++; set(k, v); });
});
afterEach(() => { flushSave(); delete (window as any).tawny; vi.restoreAllMocks(); vi.useRealTimers(); });

describe('lưu gộp khi gõ', () => {
  it('gõ 20 phím vào ô ghi chú tay: không ghi theo phím, ghi một lần sau 400 ms ngừng gõ', () => {
    type(area(), ' hai mươi ký tự nhé.', 50);
    expect(state.notes.find(n => n.id === NOTE)!.raw).toMatch(/hai mươi ký tự nhé\.$/);
    expect(writes).toBe(0);
    expect(savePending()).toBe(true);
    vi.advanceTimersByTime(SAVE_IDLE_MS - 51);
    expect(writes).toBe(0);
    vi.advanceTimersByTime(1);
    expect(writes).toBe(1);
    expect(storedNote().raw).toMatch(/hai mươi ký tự nhé\.$/);
    expect(savePending()).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(writes).toBe(1);
  });

  it('ô tiêu đề cũng lưu gộp', () => {
    title().value = '';
    type(title(), 'Họp quý IV');
    expect(writes).toBe(0);
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    expect(writes).toBe(1);
    expect(storedNote().title).toBe('Họp quý IV');
  });

  it('gõ liên tục 8 phím/giây: vẫn lưu muộn nhất 2 s sau phím đầu, rồi 2 s một lần', () => {
    type(area(), 'x'.repeat(16), 125); // 2 s
    expect(writes).toBe(1);
    expect(storedNote().raw.endsWith('x'.repeat(16))).toBe(true);
    type(area(), 'y'.repeat(16), 125);
    expect(writes).toBe(2);
  });

  it('rời ô (focusout) thì lưu ngay', () => {
    type(area(), ' rời ô');
    onFocusOut({ target: area(), relatedTarget: null });
    expect(writes).toBe(1);
    expect(storedNote().raw).toMatch(/ rời ô$/);
    vi.advanceTimersByTime(SAVE_MAX_WAIT_MS);
    expect(writes).toBe(1);
  });

  for (const [name, fire] of [
    ['cửa sổ mất focus (blur)', () => window.dispatchEvent(new Event('blur'))],
    ['pagehide (⌘Q, đóng cửa sổ)', () => window.dispatchEvent(new Event('pagehide'))],
    ['beforeunload (tải lại)', () => window.dispatchEvent(new Event('beforeunload'))],
  ] as [string, () => void][]) {
    it(`${name} thì lưu ngay`, () => {
      type(area(), ' sắp đóng');
      fire();
      expect(writes).toBe(1);
      expect(storedNote().raw).toMatch(/ sắp đóng$/);
    });
  }

  it('visibilitychange: ẩn thì lưu ngay, hiện lại thì không', () => {
    const vis = vi.spyOn(document, 'visibilityState', 'get');
    type(area(), ' ẩn');
    vis.mockReturnValue('visible'); document.dispatchEvent(new Event('visibilitychange'));
    expect(writes).toBe(0);
    vis.mockReturnValue('hidden'); document.dispatchEvent(new Event('visibilitychange'));
    expect(writes).toBe(1);
    expect(storedNote().raw).toMatch(/ ẩn$/);
  });

  it('không có gì chờ lưu thì flush không ghi', () => {
    window.dispatchEvent(new Event('blur'));
    flushSave();
    expect(writes).toBe(0);
  });

  it('save() ở chỗ khác ghi ngay (gồm cả chữ đang chờ) và huỷ hẹn lưu gộp', () => {
    type(area(), ' rồi bấm nút');
    state.notes[0].tags.push('mới'); save();
    expect(writes).toBe(1);
    expect(storedNote().raw).toMatch(/ rồi bấm nút$/);
    expect(savePending()).toBe(false);
    vi.advanceTimersByTime(SAVE_MAX_WAIT_MS);
    expect(writes).toBe(1);
  });

  it('Xoá toàn bộ ngay sau khi gõ: hẹn lưu cũ không ghi lại ghi chú đã xoá', async () => {
    vi.spyOn(AudioDB, 'clear').mockResolvedValue(undefined);
    type(area(), ' chữ trước khi xoá');
    await wipeAll();
    vi.advanceTimersByTime(SAVE_MAX_WAIT_MS * 2);
    window.dispatchEvent(new Event('pagehide'));
    expect(stored().notes).toEqual([]);
    expect(mem.get(STORE_KEY)).not.toContain('chữ trước khi xoá');
  });

  it('bộ nhớ đầy lúc lưu gộp: giữ cờ chờ lưu, lần flush sau thử lại', () => {
    const set = vi.mocked(localStorage.setItem).getMockImplementation()!;
    vi.mocked(localStorage.setItem).mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    type(area(), ' đầy');
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    expect(savePending()).toBe(true);
    vi.mocked(localStorage.setItem).mockImplementation(set);
    window.dispatchEvent(new Event('pagehide'));
    expect(storedNote().raw).toMatch(/ đầy$/);
    expect(savePending()).toBe(false);
  });

  it('dữ liệu hỏng chưa sao lưu được (blocked): lưu gộp không ghi đè bản cũ', () => {
    const before = mem.get(STORE_KEY);
    storeIssue.kind = 'blocked';
    type(area(), ' không được ghi');
    vi.advanceTimersByTime(SAVE_MAX_WAIT_MS);
    window.dispatchEvent(new Event('pagehide'));
    expect(writes).toBe(0);
    expect(mem.get(STORE_KEY)).toBe(before);
  });
});

describe('bản desktop: ghi localStorage xuống đĩa sau lần lưu gộp (QA-001)', () => {
  it('lưu gộp xong thì gọi tawny.flushStorage một lần; save() thường không gọi', () => {
    const flushStorage = vi.fn();
    (window as any).tawny = { platform: 'darwin', flushStorage };
    save();
    expect(flushStorage).not.toHaveBeenCalled();
    type(area(), ' gõ rồi tắt ngang');
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    expect(flushStorage).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('blur'));
    expect(flushStorage).toHaveBeenCalledTimes(1);
  });

  it('lưu không được thì không gọi flushStorage', () => {
    const flushStorage = vi.fn();
    (window as any).tawny = { platform: 'darwin', flushStorage };
    storeIssue.kind = 'blocked';
    type(area(), ' x');
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    expect(flushStorage).not.toHaveBeenCalled();
  });
});
