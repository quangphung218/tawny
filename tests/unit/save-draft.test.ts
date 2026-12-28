import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state, ui } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { flushSave, save, SAVE_IDLE_MS } from '../../src/data/save';
import { clearStoreIssue, DRAFT_KEY, fresh, load, STORE_KEY, storeIssue } from '../../src/data/store';
import { onClick, wipeAll } from '../../src/events/click';
import { onInput } from '../../src/events/forms';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';

/* #71: lưu gộp hoãn ghi cả kho tới 400 ms sau phím cuối. Renderer crash trong quãng đó thì JS không chạy để lưu, nên mỗi phím
   ghi khoá nháp DRAFT_KEY (chỉ các ô đang chờ lưu). load() lần sau áp nháp vào ghi chú; save() thành công thì bỏ nháp. */
const A = 'n-standup-0210';
const B = 'n-1on1-minh';
const draft = () => (mem.has(DRAFT_KEY) ? JSON.parse(mem.get(DRAFT_KEY)!) : null);
const note = (s: any, id: string) => s.notes.find((n: any) => n.id === id);
function open(id: string) { history.replaceState(null, '', `#/note/${id}`); render(); ui.noteTab = 'mine'; render(); }
function type(sel: string, text: string) {
  const el = document.querySelector<HTMLInputElement>(sel)!;
  for (const ch of text) { el.value += ch; onInput({ target: el }); }
}

beforeEach(() => {
  freezeTime();
  mem.clear(); mountApp(); clearStoreIssue();
  replaceState(fresh()); state.settings.onboarded = true; save();
});
afterEach(() => { flushSave(); clearStoreIssue(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('ghi nháp khi gõ', () => {
  it('mỗi phím ghi nháp của đúng ô đang sửa, không ghi khoá chính', () => {
    open(A);
    const setItem = vi.spyOn(localStorage, 'setItem');
    type('#notes-area', ' abc');
    const keys = setItem.mock.calls.map(c => c[0]);
    expect(keys).toEqual([DRAFT_KEY, DRAFT_KEY, DRAFT_KEY, DRAFT_KEY]);
    expect(draft()).toEqual({ edits: [{ id: A, field: 'raw', value: note(state, A).raw }] });
    expect(note(state, A).raw).toMatch(/ abc$/);
  });

  it('nháp gồm mọi ô đang chờ lưu: tiêu đề và ghi chú tay, cả hai ghi chú', () => {
    open(A);
    type('#note-title-input', ' X');
    type('#notes-area', ' Y');
    open(B);
    type('#notes-area', ' Z');
    const edits = draft().edits.map((e: any) => [e.id, e.field, e.value.slice(-2)]);
    expect(edits).toEqual([[A, 'title', ' X'], [A, 'raw', ' Y'], [B, 'raw', ' Z']]);
  });

  it('tiêu đề xoá trắng: nháp giữ đúng giá trị app lưu ("Ghi chú không tên")', () => {
    open(A);
    const t = document.querySelector<HTMLInputElement>('#note-title-input')!;
    t.value = ' '; onInput({ target: t });
    expect(draft().edits[0]).toEqual({ id: A, field: 'title', value: 'Untitled note' });
  });

  it('lưu gộp xong thì bỏ nháp; save() ở chỗ khác cũng bỏ nháp', () => {
    open(A);
    type('#notes-area', ' a');
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    expect(mem.has(DRAFT_KEY)).toBe(false);
    type('#notes-area', ' b');
    expect(mem.has(DRAFT_KEY)).toBe(true);
    save();
    expect(mem.has(DRAFT_KEY)).toBe(false);
    // Nháp mới sau đó chỉ còn ô gõ tiếp, không mang lại ô đã lưu
    type('#note-title-input', ' c');
    expect(draft().edits.map((e: any) => e.field)).toEqual(['title']);
  });

  it('lưu không được (bộ nhớ đầy) thì giữ nháp', () => {
    open(A);
    type('#notes-area', ' đầy');
    vi.spyOn(localStorage, 'setItem').mockImplementation(k => { if (k === STORE_KEY) throw new DOMException('full', 'QuotaExceededError'); });
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    expect(draft().edits[0].value).toMatch(/ đầy$/);
  });

  it('dữ liệu hỏng chưa sao lưu được (blocked): khoá chính giữ nguyên, nháp vẫn ghi', () => {
    open(A);
    const before = mem.get(STORE_KEY);
    storeIssue.kind = 'blocked';
    type('#notes-area', ' x');
    vi.advanceTimersByTime(SAVE_IDLE_MS);
    expect(mem.get(STORE_KEY)).toBe(before);
    expect(mem.has(DRAFT_KEY)).toBe(true);
  });

  it('Xoá toàn bộ ngay sau khi gõ: bỏ nháp, lần mở sau không áp chữ cũ', async () => {
    vi.spyOn(AudioDB, 'clear').mockResolvedValue(undefined);
    open(A);
    type('#notes-area', ' trước khi xoá');
    await wipeAll();
    expect(mem.has(DRAFT_KEY)).toBe(false);
    expect(JSON.stringify(load())).not.toContain('trước khi xoá');
  });
});

describe('Xoá toàn bộ, Đặt lại: bỏ nháp kể cả khi ghi khoá chính lỗi', () => {
  /** Khoá chính ghi lỗi (bộ nhớ đầy): save() trong wipeAll/reset không bỏ nháp hộ, phải bỏ riêng */
  const failMain = () => vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => { if (k === STORE_KEY) throw new DOMException('full', 'QuotaExceededError'); mem.set(k, String(v)); });

  it('Xoá toàn bộ', async () => {
    vi.spyOn(AudioDB, 'clear').mockResolvedValue(undefined);
    open(A); type('#notes-area', ' bí mật');
    failMain();
    await wipeAll();
    expect(mem.has(DRAFT_KEY)).toBe(false);
    vi.restoreAllMocks();
    expect(JSON.stringify(load())).not.toContain('bí mật');
  });

  it('Đặt lại dữ liệu demo', () => {
    vi.spyOn(AudioDB, 'clear').mockResolvedValue(undefined);
    open(A); type('#notes-area', ' bí mật');
    failMain();
    const btn = document.createElement('button'); btn.dataset.action = 'reset-data'; document.body.appendChild(btn);
    onClick({ target: btn, preventDefault() {} }); btn.remove();
    document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click();
    closeModal(true);
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });
});

describe('load() áp nháp còn lại sau renderer crash', () => {
  /** Kho đã lưu như trước crash, cộng nháp chưa vào lần lưu gộp */
  function crashedWith(edits: unknown) {
    mem.set(STORE_KEY, JSON.stringify(fresh()));
    mem.set(DRAFT_KEY, typeof edits === 'string' ? edits : JSON.stringify({ edits }));
  }

  it('áp nháp vào ghi chú, ghi vào khoá chính rồi bỏ nháp', () => {
    crashedWith([{ id: A, field: 'raw', value: 'chữ gõ trước crash' }, { id: A, field: 'title', value: 'Tiêu đề mới' }, { id: B, field: 'raw', value: 'B mới' }]);
    const s = load();
    expect(note(s, A).raw).toBe('chữ gõ trước crash');
    expect(note(s, A).title).toBe('Tiêu đề mới');
    expect(note(s, B).raw).toBe('B mới');
    const saved = JSON.parse(mem.get(STORE_KEY)!);
    expect(note(saved, A).raw).toBe('chữ gõ trước crash');
    expect(note(saved, B).raw).toBe('B mới');
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });

  it('nháp của ghi chú đã xoá thì bỏ, ghi chú khác giữ nguyên', () => {
    crashedWith([{ id: 'n-da-xoa', field: 'raw', value: 'mồ' }]);
    const before = JSON.stringify(fresh().notes.map(n => [n.id, n.title, n.raw]));
    const s = load();
    expect(JSON.stringify(s.notes.map(n => [n.id, n.title, n.raw]))).toBe(before);
    expect(s.notes.some(n => n.id === 'n-da-xoa')).toBe(false);
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });

  it('nháp sai dạng hay ô không cho phép thì bỏ qua, không làm hỏng lần mở', () => {
    for (const bad of ['{hỏng', JSON.stringify({ edits: 'x' }), JSON.stringify(null)]) {
      crashedWith(bad);
      expect(load().notes.length).toBe(9);
      expect(mem.has(DRAFT_KEY)).toBe(false);
    }
    crashedWith([{ id: A, field: 'id', value: 'đổi-id' }, { id: A, field: 'transcript', value: 'x' }, { id: A, field: 'raw', value: 42 }]);
    const s = load();
    expect(note(s, A)).toBeTruthy();
    expect(Array.isArray(note(s, A).transcript)).toBe(true);
    expect(typeof note(s, A).raw).toBe('string');
  });

  it('chưa có kho (lần mở đầu) hay kho hỏng: bỏ nháp', () => {
    mem.set(DRAFT_KEY, JSON.stringify({ edits: [{ id: A, field: 'raw', value: 'x' }] }));
    load();
    expect(mem.has(DRAFT_KEY)).toBe(false);
    mem.set(STORE_KEY, '{hỏng'); mem.set(DRAFT_KEY, JSON.stringify({ edits: [{ id: A, field: 'raw', value: 'x' }] }));
    load();
    expect(mem.has(DRAFT_KEY)).toBe(false);
  });

  it('ghi khoá chính không được (bộ nhớ đầy): giữ nháp cho lần mở sau', () => {
    crashedWith([{ id: A, field: 'raw', value: 'giữ' }]);
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(note(load(), A).raw).toBe('giữ');
    expect(mem.has(DRAFT_KEY)).toBe(true);
  });
});
