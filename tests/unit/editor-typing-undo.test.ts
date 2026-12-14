import { freezeTime, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setText } from '../../src/core/dom';
import { replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { onInput } from '../../src/events/forms';
import { onShortcutKey } from '../../src/events/keys';
import { render } from '../../src/router';
import { refreshRestTools } from '../../src/screens/editor';

/* #233: trong Chromium, gỡ bất kỳ node nào khỏi trang lúc đang gõ cắt nhóm hoàn tác (⌘Z chỉ xoá phần gõ sau lần gỡ, để lại chữ đầu).
   Đo trên Chromium (Playwright): đổi thuộc tính, chèn node, sửa Text.data không cắt; textContent, outerHTML, remove() thì cắt.
   jsdom không có hoàn tác, nên test này kiểm đúng điều kiện đó: không có node nào bị gỡ (MutationObserver removedNodes rỗng).
   Hành vi ⌘Z thật: tests/e2e/electron/note-editing.spec.ts. */

function open(hash: string) { history.replaceState(null, '', hash); render(); }
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as T | null;
const area = () => $<HTMLTextAreaElement>('#notes-area')!;
const bar = () => $('.note-crumb > .toolbar')!;
const shown = (sel: string) => { const el = bar().querySelector(sel) as HTMLElement | null; return !!el && !el.closest('[hidden]'); };
const recPrimary = () => bar().querySelector('[data-action="rec-start"]')!.classList.contains('btn-primary');

/** Gõ chữ v (cả ô) như sự kiện input của trình duyệt; trả số node bị gỡ khỏi trang trong lúc đó */
async function typeAndCountRemovals(v: string) {
  let removed = 0;
  const mo = new MutationObserver(recs => { for (const r of recs) removed += r.removedNodes.length; });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  area().value = v; onInput({ target: area() });
  await Promise.resolve(); mo.takeRecords().forEach(r => { removed += r.removedNodes.length; }); mo.disconnect();
  return removed;
}

function openNote(setup: (n: any) => void = () => {}) {
  const n: any = blankNote('Họp'); n.raw = ''; setup(n); state.notes.unshift(n);
  open('#/note/' + n.id); area().focus();
  return n;
}

beforeEach(() => { freezeTime(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; });
afterEach(() => { (document.activeElement as HTMLElement | null)?.blur?.(); });

describe('#233 thanh công cụ đổi theo chữ gõ mà không gỡ node', () => {
  it('ghi chú trống: gõ chữ đầu thì Ghi âm thôi là nút chính, Tóm tắt hiện; không node nào bị gỡ', async () => {
    openNote();
    expect(recPrimary()).toBe(true); expect(shown('[data-action="enhance"]')).toBe(false);
    expect(await typeAndCountRemovals('h')).toBe(0);
    expect(recPrimary()).toBe(false); expect(shown('[data-action="enhance"]')).toBe(true);
    expect(bar().querySelector('[data-action="enhance"]')!.classList.contains('btn-primary')).toBe(true);
    expect(await typeAndCountRemovals('hello world')).toBe(0);
  });

  it('xoá hết chữ: Ghi âm là nút chính ngay lúc đó, Tóm tắt ẩn (không gỡ); rời ô rồi vẽ lại thì gỡ hẳn', async () => {
    openNote();
    await typeAndCountRemovals('hello');
    expect(await typeAndCountRemovals('')).toBe(0);
    expect(recPrimary()).toBe(true); expect(shown('[data-action="enhance"]')).toBe(false);
    expect(document.querySelectorAll('[data-action="enhance"]:not([hidden])')).toHaveLength(0);
    // Gõ lại: nút Tóm tắt mới được chèn, nút ẩn không hiện lại hai lần
    expect(await typeAndCountRemovals('x')).toBe(0);
    expect(document.querySelectorAll('[data-action="enhance"]:not([hidden])')).toHaveLength(1);
    area().blur(); render();
    expect(document.querySelectorAll('[data-action="enhance"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-patch-hidden]')).toHaveLength(0);
  });

  it('ghi chú có khung mục của mẫu: gõ nội dung dưới mục thì Tóm tắt hiện, không gỡ node', async () => {
    const tpl = state.templates[0];
    const n = openNote(x => { x.template = tpl.id; x.raw = tpl.sections.map(s => `${s}\n- `).join('\n'); });
    expect(recPrimary()).toBe(true);
    expect(await typeAndCountRemovals(n.raw + 'Chốt ngày ra mắt')).toBe(0);
    expect(recPrimary()).toBe(false); expect(shown('[data-action="enhance"]')).toBe(true);
  });

  it('ghi chú chỉ có file ghi âm: Tóm tắt mờ có câu đọc màn hình; gõ chữ đầu thì Tóm tắt bật, câu đó ẩn chứ không gỡ', async () => {
    openNote(x => { x.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: 6 }; });
    const sum = () => bar().querySelector('[data-action="enhance"]')!;
    expect(sum().getAttribute('aria-disabled')).toBe('true');
    expect(sum().querySelector('.sr-only')).not.toBeNull();
    expect(await typeAndCountRemovals('h')).toBe(0);
    expect(sum().hasAttribute('aria-disabled')).toBe(false); expect(sum().classList.contains('btn-primary')).toBe(true);
    expect(sum().querySelector('.sr-only:not([hidden])')).toBeNull();
  });

  it('ô ghi chú không focus (chèn ảnh, đổi từ chỗ khác): thay cả thanh như trước', () => {
    const n = openNote(); area().blur();
    const old = bar(); n.raw = 'x'; refreshRestTools(n);
    expect(old.isConnected).toBe(false); expect(shown('[data-action="enhance"]')).toBe(true);
  });
});

describe('setText: đổi chữ không gỡ node (đồng hồ ghi, tiến độ, chữ nhận dạng dở)', () => {
  it('một node chữ: giữ node, sửa data; rỗng thì chèn; nhiều con thì thay như textContent', () => {
    const el = document.createElement('span'); el.textContent = '00:01'; const tn = el.firstChild;
    setText(el, '00:02'); expect(el.firstChild).toBe(tn); expect(el.textContent).toBe('00:02');
    setText(el, ''); expect(el.firstChild).toBe(tn); expect(el.textContent).toBe('');
    const empty = document.createElement('span'); setText(empty, 'a'); expect(empty.textContent).toBe('a');
    setText(document.createElement('span'), ''); // không chèn node chữ rỗng
    const mixed = document.createElement('span'); mixed.innerHTML = '<b>x</b>y'; setText(mixed, 'z'); expect(mixed.innerHTML).toBe('z');
  });
});

describe('#236 tiêu đề ghi chú là textarea một dòng', () => {
  const key = (init: KeyboardEventInit) => { const t = $<HTMLTextAreaElement>('#note-title-input')!; t.focus(); const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }); Object.defineProperty(e, 'target', { value: t }); onShortcutKey(e); return { e, t }; };
  it('Enter và Shift+Enter không xuống dòng, rời ô; bộ gõ đang soạn (IME) thì để bộ gõ nhận Enter', () => {
    openNote();
    const t = $<HTMLTextAreaElement>('#note-title-input')!;
    expect(t.tagName).toBe('TEXTAREA'); expect(t.dataset.bind).toBe('title'); expect(t.value).toBe('Họp');
    for (const shiftKey of [false, true]) { const { e } = key({ key: 'Enter', shiftKey }); expect(e.defaultPrevented).toBe(true); expect(document.activeElement).not.toBe(t); }
    const ime = key({ key: 'Enter', isComposing: true }); expect(ime.e.defaultPrevented).toBe(false); expect(document.activeElement).toBe(t);
  });
  it('dán chữ nhiều dòng: thành một dòng, giữ vị trí con trỏ', () => {
    const n = openNote();
    const t = $<HTMLTextAreaElement>('#note-title-input')!; t.focus();
    t.value = 'Họp\nnhóm\nA'; t.setSelectionRange(4, 4); onInput({ target: t });
    expect(t.value).toBe('Họp nhóm A'); expect(t.selectionStart).toBe(4); expect(n.title).toBe('Họp nhóm A');
  });
});
