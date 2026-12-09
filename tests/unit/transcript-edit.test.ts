import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recCfg } from '../../src/config/recording';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { makeNotes } from '../../src/data/sample';
import { fresh, load } from '../../src/data/store';
import { readBackup, makeBackup } from '../../src/data/backup';
import { migrate } from '../../src/data/migrate';
import { noteMatches, searchQuery } from '../../src/data/search';
import { onClick, onDblClick } from '../../src/events/click';
import { onFocusOut, onInput, onSubmit } from '../../src/events/forms';
import { precheckModal } from '../../src/recording/precheck';
import { onFindKey, onShortcutKey, onTranscriptEditKey, onTranscriptKey } from '../../src/events/keys';
import { noteMarkdown } from '../../src/export';
import { packContext, rankNotes } from '../../src/ai/ask';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';
import { transcriptSrt, transcriptTxt } from '../../src/screens/editor';
import { assignSpeakers } from '../../src/transcript/diarize';
import { EDIT_SPK, EDIT_TEXT, replaceIn, summaryStale, transcriptMatches } from '../../src/transcript/edit';
import { markLiveTail, mergeTurns } from '../../src/transcript/live';
import { whisperTranscribe } from '../../src/transcript/whisper';
import { tWindow } from '../../src/transcript/window';
import type { Note, TranscriptLine } from '../../src/data/types';

/* #153: sửa dòng lời thoại, đổi người nói từng dòng, tìm và thay, học từ vựng. jsdom không có layout: chỉ kiểm dữ liệu, DOM, focus. */
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const $$ = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s));
const ID = 'n-edit';
const note = () => state.notes.find(n => n.id === ID)!;
function mk(lines: TranscriptLine[], over: Partial<Note> = {}): Note {
  return { id: ID, title: 'Họp sửa', date: '2026-10-02', start: '09:00', end: '', calendar: false, attendees: ['me'], folder: '', tags: [], template: 'general', duration: 0, raw: '', transcript: lines, enhanced: null, ...over } as Note;
}
const base = (): TranscriptLine[] => [['me', 'Chào cả nhà, hôm nay nói về Tawni', 0, 3], ['spk2', 'Tawni chạy trên máy', 3, 6], ['spk2', 'Mình thử Tawni rồi', 6, 9], ['me', 'Ổn đó', 9, 10]];
function click(el: Element | null) { expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); }
function line(i: number) { return $(`#transcript-list .t-line[data-i="${i}"]`)!; }
function lineKey(i: number, key: string) { const el = line(i); el.focus(); onTranscriptKey({ key, target: el, preventDefault() {}, stopImmediatePropagation() {} }); }
const field = () => $('#transcript-list [data-tedit]');
function type(text: string) { field()!.textContent = text; }
/** Gửi phím vào ô sửa theo đúng thứ tự bộ lắng nghe của app (events/index.ts): ô sửa trước, phím tắt chung sau */
function editKey(key: string, extra: Record<string, unknown> = {}) {
  let stopped = false; const e = { key, target: field(), preventDefault() {}, stopImmediatePropagation() { stopped = true; }, shiftKey: false, ...extra };
  onTranscriptEditKey(e); if (!stopped) onShortcutKey(e);
}
function focusOut() { const el = field()!; onFocusOut({ target: el }); }
const undoBtn = () => Array.from(document.querySelectorAll<HTMLButtonElement>('#toast-root .toast [data-toast-undo]')).pop()!;
function open() { history.replaceState(null, '', '#/note/' + ID); render(); }

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {};
// jsdom chưa có isContentEditable: core/morph.ts dựa vào nó để giữ ô đang gõ khi vẽ lại (trình duyệt thật có sẵn)
if (!('isContentEditable' in HTMLElement.prototype) || document.createElement('span').isContentEditable === undefined) {
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get() { const v = this.getAttribute('contenteditable'); return v === '' || v === 'true' || v === 'plaintext-only'; } });
}

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.notes = [mk(base()), ...makeNotes()];
  Object.assign(rec, { active: false, noteId: null, fromCard: false });
  Object.assign(ui, { current: null, scroll: {}, chatOpen: false, editorPane: 'side', noteTab: 'mine', tEdit: null, tBar: null, tFind: null });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  open();
});
afterEach(() => { closeModal(true); document.getElementById('toast-root')!.innerHTML = ''; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Sửa một dòng bằng bàn phím', () => {
  it('Enter mở ô sửa (textbox có nhãn), Enter lưu, giữ mốc, đặt cờ, lưu bền; ⌘Z hoàn tác', () => {
    lineKey(1, 'Enter');
    const f = field()!;
    expect(f.getAttribute('role')).toBe('textbox'); expect(f.getAttribute('aria-label')).toMatch(/2/); expect(document.activeElement).toBe(f);
    type('  Tawny chạy\n trên máy  '); editKey('Enter');
    const l = note().transcript[1];
    expect(l).toEqual(['spk2', 'Tawny chạy trên máy', 3, 6, EDIT_TEXT]);
    expect(field()).toBeNull(); expect(document.activeElement).toBe(line(1));
    expect(line(1).textContent).toContain('Tawny chạy trên máy');
    // Lưu bền: kho trên đĩa có chữ mới và cờ
    expect(load().notes.find((n: Note) => n.id === ID)!.transcript[1]).toEqual(['spk2', 'Tawny chạy trên máy', 3, 6, EDIT_TEXT]);
    // ⌘Z (ngoài ô gõ) bấm Hoàn tác của thông báo
    onShortcutKey({ key: 'z', metaKey: true, ctrlKey: true, shiftKey: false, altKey: false, target: document.body, preventDefault() {} });
    expect(note().transcript[1]).toEqual(['spk2', 'Tawni chạy trên máy', 3, 6]);
  });
  it('Esc huỷ dù đang có thông báo Hoàn tác (thông báo không bị đóng), không ghi gì', () => {
    lineKey(0, 'Enter'); type('Một'); editKey('Enter');
    expect(toasts().length).toBe(1);
    lineKey(1, 'Enter'); type('Không lưu'); editKey('Escape');
    expect(field()).toBeNull();
    expect(note().transcript[1][1]).toBe('Tawni chạy trên máy');
    expect($$('#toast-root .toast[data-undo]').filter(t => !t.classList.contains('is-leaving')).length).toBe(1);
    // Lần rời ô sau (dòng khác) vẫn lưu bình thường
    lineKey(2, 'Enter'); type('Lưu khi rời ô'); focusOut();
    expect(note().transcript[2][1]).toBe('Lưu khi rời ô');
  });
  it('Enter lúc đang gõ dấu (IME) không lưu', () => {
    lineKey(0, 'Enter'); type('Chào cả nhà mới');
    editKey('Enter', { isComposing: true });
    expect(field()).not.toBeNull(); expect(note().transcript[0][1]).toBe('Chào cả nhà, hôm nay nói về Tawni');
  });
  it('Space vẫn bấm nút nghe lại của dòng, S bấm nút người nói', () => {
    note().audio = { id: 'a1', mime: 'audio/webm', size: 10, duration: 10, createdAt: 0 }; render();
    const clicked: string[] = []; vi.spyOn(HTMLElement.prototype, 'click').mockImplementation(function (this: HTMLElement) { clicked.push(this.dataset.action!); });
    lineKey(2, ' '); lineKey(2, 's');
    expect(clicked).toEqual(['seek', 't-speaker']); expect(field()).toBeNull();
  });
  it('nhấp đúp vào chữ mở ô sửa', () => {
    onDblClick({ target: line(3).querySelector('.t-text'), preventDefault() {} });
    expect(field()).not.toBeNull(); expect(field()!.dataset.tedit).toBe('3');
  });
});

describe('Rời ô sửa và chữ rỗng', () => {
  it('đổi app (cửa sổ mất focus) giữa lúc sửa: giữ ô sửa, không lưu, không xoá', () => {
    lineKey(1, 'Enter'); type('');
    (document.hasFocus as any).mockReturnValue(false);
    focusOut();
    expect(field()).not.toBeNull(); expect(note().transcript.length).toBe(4);
  });
  it('bấm chỗ khác với chữ rỗng: huỷ, dòng còn', () => {
    lineKey(1, 'Enter'); type('   '); focusOut();
    expect(field()).toBeNull(); expect(note().transcript.length).toBe(4); expect(note().transcript[1][1]).toBe('Tawni chạy trên máy');
  });
  it('bấm chỗ khác với chữ mới: lưu', () => {
    lineKey(1, 'Enter'); type('Đã đổi'); focusOut();
    expect(note().transcript[1][1]).toBe('Đã đổi');
  });
  it('Enter với chữ rỗng: xoá dòng; Hoàn tác chèn lại đúng chỗ', () => {
    const ref = note().transcript[2];
    lineKey(2, 'Enter'); type(''); editKey('Enter');
    expect(note().transcript.length).toBe(3); expect(note().transcript.includes(ref)).toBe(false);
    undoBtn().click();
    expect(note().transcript[2]).toBe(ref); expect(note().transcript.length).toBe(4);
  });
});

describe('Sửa khi đang live và khi lời thoại bị dựng lại', () => {
  it('dòng mới nối thêm trong lúc sửa: lưu đúng dòng đang sửa', () => {
    lineKey(0, 'Enter'); type('Chào cả nhà');
    note().transcript.push(['spk2', 'Dòng mới tới', 11, 12]); render();
    expect(field()).not.toBeNull();
    editKey('Enter');
    expect(note().transcript[0][1]).toBe('Chào cả nhà'); expect(note().transcript[4][1]).toBe('Dòng mới tới');
  });
  it('dừng ghi gộp dòng trong lúc sửa: thay đúng phần chữ cũ trong dòng gộp', () => {
    lineKey(2, 'Enter'); type('Mình dùng thử Tawny rồi');
    note().transcript = mergeTurns(note().transcript); // spk2 dòng 1, 2 gộp
    editKey('Enter');
    expect(note().transcript[1][1]).toBe('Tawni chạy trên máy Mình dùng thử Tawny rồi');
    expect(note().transcript[1][4]).toBe(EDIT_TEXT);
  });
  it('lời thoại bị thay hẳn trong lúc sửa: không ghi, báo lỗi kèm chữ đã gõ', () => {
    lineKey(2, 'Enter'); type('Chữ của tôi');
    note().transcript = [['me', 'Hoàn toàn khác', 0, 2]];
    editKey('Enter');
    expect(note().transcript).toEqual([['me', 'Hoàn toàn khác', 0, 2]]);
    expect(toasts().pop()).toContain('Chữ của tôi');
  });
  it('Hoàn tác sau khi dừng ghi gộp dòng: báo lỗi, không chèn sai chỗ', () => {
    lineKey(1, 'Enter'); type('Sửa rồi'); editKey('Enter');
    note().transcript = mergeTurns(note().transcript);
    const snap = JSON.stringify(note().transcript);
    undoBtn().click();
    expect(JSON.stringify(note().transcript)).toBe(snap);
    expect(toasts().pop()).toMatch(/hoàn tác|undo/i);
  });
  it('đang chép phần cuối của lời thoại trực tiếp: chưa cho sửa', () => {
    markLiveTail(ID, true);
    try { lineKey(1, 'Enter'); expect(field()).toBeNull(); expect(toasts().pop()).toBeTruthy(); }
    finally { markLiveTail(ID, false); }
  });
  it('gộp dòng giữ cờ sửa tay', () => {
    const out = mergeTurns([['me', 'a', 0, 1, EDIT_TEXT], ['me', 'b', 1.2, 2]]);
    expect(out).toEqual([['me', 'a b', 0, 2, EDIT_TEXT]]);
    expect(mergeTurns([['me', 'a', 0, 1], ['me', 'b', 1.2, 2]])).toEqual([['me', 'a b', 0, 2]]);
  });
  it('cửa sổ lời thoại dài giữ dòng có ô sửa đang focus', () => {
    note().transcript = Array.from({ length: 450 }, (_, i): TranscriptLine => ['me', `Đoạn ${i}`, i]); render();
    const first = +$('#transcript-list')!.dataset.start!;
    lineKey(first, 'Enter'); expect(document.activeElement).toBe(field());
    note().transcript.push(['me', 'thêm', 999]);
    const w = tWindow(note() as any);
    expect(first).toBeGreaterThanOrEqual(w.start); expect(first).toBeLessThan(w.end);
  });
});

describe('Xuất, tìm, hỏi đáp dùng chữ đã sửa', () => {
  it('MD, SRT, TXT, tìm ghi chú và ngữ cảnh Hỏi đáp có chữ mới', () => {
    lineKey(3, 'Enter'); type('Quyết chốt ngân sách Zebra'); editKey('Enter');
    const n = note();
    for (const out of [noteMarkdown(n), transcriptSrt(n), transcriptTxt(n)]) { expect(out).toContain('Quyết chốt ngân sách Zebra'); expect(out).not.toContain('Ổn đó'); }
    expect(noteMatches(n, searchQuery('ngan sach zebra'))).toBe(true);
    expect(packContext(rankNotes(state.notes, 'Zebra', '2026-10-02'), 'Zebra', 20000).ctx).toContain('Quyết chốt ngân sách Zebra');
  });
  it('sao lưu nhập lại được dòng có cờ sửa (5 phần tử)', () => {
    lineKey(0, 'Enter'); type('Một'); editKey('Enter');
    const b = readBackup(makeBackup());
    expect(b.ok).toBe(true);
  });
});

describe('Người nói từng dòng', () => {
  it('đổi một dòng chỉ đổi dòng đó, đặt cờ người nói', () => {
    click(line(1).querySelector('[data-action="t-speaker"]'));
    click(document.querySelector('[role="menu"] [data-action="t-spk-set"][data-who="me"]'));
    expect(note().transcript.map(l => l[0])).toEqual(['me', 'me', 'spk2', 'me']);
    expect(note().transcript[1][4]).toBe(EDIT_SPK);
  });
  it('áp dụng cho các dòng tiếp theo: đổi dãy liền kề cùng người nói, dừng ở người khác; Hoàn tác trả lại', () => {
    note().transcript.push(['spk2', 'Sau Ổn đó', 11, 12]); render();
    click(line(1).querySelector('[data-action="t-speaker"]'));
    const sub = document.querySelector<HTMLElement>('[role="menu"] [aria-haspopup="menu"]')!; click(sub);
    sub.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const run = Array.from(document.querySelectorAll<HTMLElement>('[data-action="t-spk-run"][data-who="me"]')).pop()!;
    click(run);
    expect(note().transcript.map(l => l[0])).toEqual(['me', 'me', 'me', 'me', 'spk2']);
    undoBtn().click();
    expect(note().transcript.map(l => l[0])).toEqual(['me', 'spk2', 'spk2', 'me', 'spk2']);
  });
  it('người nói mới có id riêng u-…, tách người nói không gán cụm vào id đó và bỏ qua dòng đã đổi tay', () => {
    click(line(2).querySelector('[data-action="t-speaker"]'));
    click(document.querySelector('[role="menu"] [data-action="t-spk-new"]'));
    expect(modalTitle()).toBeTruthy();
    const f = $('#t-spk-form') as HTMLFormElement; (f.elements.namedItem('name') as HTMLInputElement).value = 'An';
    onSubmit({ target: f, preventDefault() {} });
    const id = note().transcript[2][0];
    expect(id).toMatch(/^u-/); expect(note().speakers![id]).toBe('An');
    expect(line(2).textContent).toContain('An');
    // spk2 dòng 1 vẫn là người bên kia; cụm 0 và 1 của diarize: không cụm nào thành u-…, dòng 2 (cờ người nói) giữ nguyên
    const lines = assignSpeakers(note().transcript, [[0, 4, 0], [4, 12, 1]], 12);
    expect(lines[2][0]).toBe(id);
    expect(lines.every(l => !/^u-/.test(l[0]) || l === note().transcript[2])).toBe(true);
    // Dòng 2 nghe như cụm thứ hai (spk3) nhưng người dùng đã đặt người nói tay: giữ nguyên
    const marked: TranscriptLine[] = [['spk2', 'a', 0, 1], ['spk2', 'b', 1, 2, EDIT_SPK], ['spk2', 'c', 2, 3]];
    const out = assignSpeakers(marked, [[0, 1, 5], [1, 3, 6]], 3);
    expect(out.map(l => l[0])).toEqual(['spk2', 'spk2', 'spk3']); expect(out[1]).toBe(marked[1]);
  });
});

describe('Hộp Người nói (không cần file ghi âm)', () => {
  it('menu … có Đặt tên người nói khi ghi chú không có audio; lưu tên mới', () => {
    expect(note().audio).toBeUndefined();
    click($('.toolbar [data-action="open-note-menu"]'));
    click(document.querySelector('[role="menu"] [data-action="open-speakers"]'));
    const inp = $('#spk-spk2') as HTMLInputElement; expect(inp).not.toBeNull();
    inp.value = 'Chị Hoa';
    click($('[data-action="speakers-save"]'));
    expect(note().speakers!.spk2).toBe('Chị Hoa');
    expect(line(1).textContent).toContain('Chị Hoa');
  });
});

describe('Tìm và thay', () => {
  function openBar(q: string, rep: string) {
    click($('[data-action="t-find-open"]'));
    const qi = $('#t-find-q') as HTMLInputElement; qi.value = q; onInput({ target: qi });
    const ri = $('#t-find-rep') as HTMLInputElement; ri.value = rep; onInput({ target: ri });
  }
  it('tô chỗ khớp có gấp dấu, đếm, Thay tất cả một lượt, Hoàn tác trả lại; gợi ý thêm từ vựng', () => {
    openBar('tawni', 'Tawny');
    expect($('.t-find-count')!.textContent).toBe('1/3');
    expect($$('#transcript-list mark').length).toBe(3);
    click($('[data-action="t-replace-all"]'));
    expect(note().transcript.map(l => l[1])).toEqual(['Chào cả nhà, hôm nay nói về Tawny', 'Tawny chạy trên máy', 'Mình thử Tawny rồi', 'Ổn đó']);
    expect(note().transcript.slice(0, 3).every(l => l[4] === EDIT_TEXT)).toBe(true);
    expect($('[data-action="t-vocab-add"]')!.textContent).toContain('Tawny');
    undoBtn().click();
    expect(note().transcript.map(l => l[1])[1]).toBe('Tawni chạy trên máy'); expect(note().transcript[1][4]).toBeUndefined();
  });
  it('Thêm vào từ vựng nối vào recording.vocab, Kiểm tra trước khi ghi đếm từ mới; không gợi ý lại từ đã có', () => {
    recCfg().vocab = 'Minuta';
    openBar('Tawni', 'Tawny'); click($('[data-action="t-replace-all"]'));
    click($('[data-action="t-vocab-add"]'));
    expect(recCfg().vocab).toBe('Minuta\nTawny');
    expect($('[data-action="t-vocab-add"]')).toBeNull();
    precheckModal(note(), null);
    expect(document.querySelector('#modal-root')!.textContent).toMatch(/2/);
    closeModal(true);
    note().transcript.push(['me', 'tawni nữa', 20], ['me', 'tawni', 21]); render();
    openBar('tawni', 'tawny'); click($('[data-action="t-replace-all"]'));
    expect($('[data-action="t-vocab-add"]')).toBeNull();
  });
  it('Thay một thay chỗ đang chọn; Thay tất cả chỉ đổi 1 chỗ thì không gợi ý từ vựng', () => {
    openBar('tawni', 'Tawny'); click($('[data-action="t-find-next"]')); click($('[data-action="t-replace-one"]'));
    expect(note().transcript.map(l => l[1]).slice(0, 3)).toEqual(['Chào cả nhà, hôm nay nói về Tawni', 'Tawny chạy trên máy', 'Mình thử Tawni rồi']);
    openBar('Ổn', 'Tốt'); click($('[data-action="t-replace-all"]'));
    expect(note().transcript[3][1]).toBe('Tốt đó'); expect($('[data-action="t-vocab-add"]')).toBeNull();
  });
  it('Esc ở ô tìm đóng thanh, bỏ tô', () => {
    openBar('tawni', '');
    onFindKey({ key: 'Escape', target: $('#t-find-q'), preventDefault() {}, stopImmediatePropagation() {} });
    expect($('#t-find')).toBeNull(); expect($$('#transcript-list mark').length).toBe(0);
  });
  it('⌘F ở màn ghi chú mở thanh tìm', () => {
    onShortcutKey({ key: 'f', metaKey: true, ctrlKey: true, shiftKey: false, altKey: false, target: document.body, preventDefault() {} });
    expect($('#t-find')).not.toBeNull(); expect(document.activeElement).toBe($('#t-find-q'));
  });
  it('Thay tất cả 900 dòng dưới 50 ms', () => {
    const make = () => Array.from({ length: 900 }, (_, i): TranscriptLine => [i % 2 ? 'me' : 'spk2', `Hôm nay nhóm bàn về Tawni và lộ trình quý ${i}, Tawni chạy trên máy nên không gửi dữ liệu ra ngoài.`, i * 4, i * 4 + 3]);
    const q = searchQuery('Tawni')!;
    // Lấy lần nhanh nhất trong 5 lần, mỗi lần một bản dữ liệu mới: một lần đo đơn lẻ tính cả JIT khởi động và
    // lúc máy quá tải (cổng verify 09/12: 78 ms khi load 40). Thuật toán chậm (O(n²)) vẫn vượt 50 ms ở mọi lần.
    let ms = Infinity; let lines = make(); let count = 0;
    for (let k = 0; k < 5; k++) {
      lines = make(); const t0 = performance.now(); count = replaceIn(lines, q, 'Tawny').count; ms = Math.min(ms, performance.now() - t0);
    }
    expect(count).toBe(1800); expect(ms).toBeLessThan(50);
    expect(transcriptMatches(lines, q)).toEqual([]);
  });
});

describe('Tóm tắt cũ và chép lại', () => {
  it('sửa hơn 2 dòng sau khi có tóm tắt: tab Tóm tắt nhắc tóm tắt lại; bộ nhớ tạm tóm tắt từng phần bị bỏ', () => {
    const n = note(); n.enhanced = { summary: 'Tóm', points: [], decisions: [], actions: [], questions: [] } as any; (n as any).chunkCache = { k: ['x'] };
    lineKey(0, 'Enter'); type('A'); editKey('Enter');
    expect((n as any).chunkCache).toBeUndefined();
    lineKey(1, 'Enter'); type('B'); editKey('Enter');
    expect(summaryStale(n)).toBe(false);
    lineKey(2, 'Enter'); type('C'); editKey('Enter');
    expect(summaryStale(n)).toBe(true);
    ui.noteTab = 'enhanced'; render();
    expect($('[data-action="t-stale-redo"]')).not.toBeNull();
  });
  it('chép lại ghi chú có dòng đã sửa: hỏi trước khi bỏ chỗ sửa', async () => {
    const n = note(); n.audio = { id: 'a1', mime: 'audio/webm', size: 10, duration: 10, createdAt: 0 }; n.tsource = 'whisper-local';
    aiCfg().stt.provider = 'local-stt';
    lineKey(0, 'Enter'); type('Sửa'); editKey('Enter');
    await whisperTranscribe(ID, { confirmed: true });
    expect(modalTitle()).toMatch(/sửa|edit/i);
    expect(note().transcript[0][1]).toBe('Sửa');
  });
});

it('migrate giữ cờ sửa', () => {
  const s = fresh(); s.notes = [mk([['me', 'x', 0, 1, EDIT_TEXT]])];
  expect(migrate(JSON.parse(JSON.stringify(s))).notes[0].transcript[0]).toEqual(['me', 'x', 0, 1, EDIT_TEXT]);
});
