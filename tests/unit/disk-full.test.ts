import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { createNotesStore, type NotesStore } from '../../electron/notes-store';
import { parsePopupView } from '../../electron/meeting-popup';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { AudioDB } from '../../src/data/audio-db';
import { stopNoteFiles, useNoteFiles } from '../../src/data/notes-store';
import { blankNote } from '../../src/data/query';
import { installSaveFlush, save } from '../../src/data/save';
import { fresh } from '../../src/data/store';
import { anyUnsaved, dropHeld, noteUnsaved, RETRY_MS, setLowSpace, setNotesUnsaved, setPartsUnsaved, unsaved } from '../../src/data/unsaved';
import { det, detectCheck, meet, ongoingCalNote, onMicApps, popupAction } from '../../src/detect';
import { setMeetChoice } from '../../src/config/detect';
import { setLocale, t } from '../../src/i18n';
import { comp, setFront } from '../../src/detect/companion';
import { notifyDone } from '../../src/desktop/notify';
import { onClick, wipeAll } from '../../src/events/click';
import { deleteNote, purgeTrash } from '../../src/events/trash';
import { trashed } from '../../src/data/trash';
import { checkRecovery, recoverSave, recovery } from '../../src/recording/recovery';
import { closeModal } from '../../src/overlays/modal';
import type { PopupAction, PopupView } from '../../src/platform/bridge';
import { popupHtml } from '../../src/popup/main';
import { LOW_BYTES, media, recStart, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { go, render } from '../../src/router';

/* #405: ổ đĩa đầy trong lúc ghi và sau khi dừng. `full` làm hỏng cả hai kho: ghi chú (kho file thật của tiến trình chính, trên thư mục tạm)
   và âm thanh (kho giả trong bộ nhớ). Cửa sổ nổi đọc qua bộ lọc của tiến trình chính rồi vẽ bằng trang popup thật. */
const h = vi.hoisted(() => ({ db: new Map<string, any>() }));
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), on: vi.fn() }, app: { getAppPath: () => '/x', on: vi.fn() }, BrowserWindow: class {}, screen: {}, Notification: class {} }));
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(h.db) }));
vi.mock('../../src/transcript/whisper', async orig => ({ ...(await orig<any>()), whisperTranscribe: vi.fn(async () => {}) }));

const enospc = () => Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
let ud = ''; let store: NotesStore; let full = false; let free: number | null = 100e9; let hang: (() => void)[] | null = null;
let view: PopupView | null = null; let act: (a: PopupAction) => void = () => {}; const notify = vi.fn(async (_: any) => true); const told: boolean[] = [];
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const tick = (ms = 20) => vi.advanceTimersByTimeAsync(ms);
const popup = () => { const v = parsePopupView(view); if (!v) return ''; const d = document.createElement('div'); d.innerHTML = popupHtml(v as PopupView); return d.textContent || ''; };
const pane = () => document.querySelector('[data-disk-warn]')?.getAttribute('data-disk-warn') ?? '';
const onDisk = (id: string) => { const r = store.load(); return r.kind === 'ok' ? r.notes.find((n: any) => n.id === id) as any : undefined; };
/** Đóng trang: true khi trang xin hỏi trước */
const asks = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };

async function start(front: 'front' | 'hidden' = 'hidden') {
  const n: any = blankNote('Họp thử'); state.notes.unshift(n); save(); await tick();
  await startCapture(n, (await getMic()) as unknown as FakeStream); n.tsource = 'real'; go('note/' + n.id); render(); setFront(front); await tick(); return n;
}
async function stop() { recStop('user', { silentReview: true }); await tick(50); }

installSaveFlush();
beforeEach(async () => {
  freezeTime(true); mem.clear(); h.db.clear(); mountApp(); ud = mkdtempSync(path.join(tmpdir(), 'tawny-disk-')); store = createNotesStore(ud);
  full = false; free = 100e9; hang = null; view = null; notify.mockClear(); told.length = 0;
  replaceState(fresh()); state.notes = []; state.settings.onboarded = true; state.settings.autoEnhance = false; privCfg().persistAsked = true;
  Object.assign(recCfg(), { countdown: false, precheck: false, consentAsk: false, source: 'mic' }); ui.reviewing = null;
  Object.assign(rec, { active: false, starting: false, paused: false, noteId: null, seconds: 0, mode: null, other: '', otherWarn: false, micWarn: '', micGone: '' });
  Object.assign(media, { stream: null, display: null, sys: null, recorder: null, chunks: [], ctx: null, analyser: null, stopping: null, live: null });
  if (comp.timer) clearInterval(comp.timer); if (comp.blur) clearTimeout(comp.blur);
  Object.assign(comp, { front: true, hidden: '', disk: '', stopped: '', on: false, app: { id: '', name: '' }, after: null, last: null, view: '', timer: null, blur: null });
  Object.assign(det, { card: null, next: null, endTimer: null, popup: false, notice: false, hold: false, forced: false, end: '', seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), skip: new Map() }); Object.assign(meet, { status: 'watching', apps: new Set(), left: new Map() });
  installMedia({ default: 0.05 }); await listMics();
  for (const k of ['put', 'putDurable', 'putAll'] as const) { const real = (AudioDB as any)[k]; vi.spyOn(AudioDB as any, k).mockImplementation(async (...a: any[]) => { if (full) throw enospc(); return real(...a); }); }
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const write = (b: unknown) => { if (full) throw enospc(); store.write(clone(b)); return true; };
  (window as any).tawny = {
    platform: 'darwin', diskFree: async () => free, unsaved: (on: boolean) => told.push(on), notify: { show: notify, onOpen() {} },
    notes: { load: () => clone(store.load()), write: async (b: unknown) => { if (hang) await new Promise<void>(r => hang!.push(r)); return write(b); }, writeSync: (b: unknown) => { try { return write(b); } catch { return false; } } },
    popup: { show: (v: PopupView) => { view = v; }, hide: () => { view = null; }, live() {}, lines() {}, notify() {}, openMain() {}, onAction: (cb: typeof act) => { act = cb; } },
  };
  store.importAll([], '', []); useNoteFiles(state.notes); told.length = 0;
});
afterEach(async () => {
  full = false; hang?.forEach(r => r()); hang = null;
  if (rec.active) recStop('user', { silentReview: true }); closeModal(true); await tick(3000);
  dropHeld(); unsaved.slots.clear(); setNotesUnsaved(false); setPartsUnsaved(false); setLowSpace(false);
  stopNoteFiles(); delete (window as any).tawny; rmSync(ud, { recursive: true, force: true }); vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('đang ghi mà đĩa đầy', () => {
  it('màn đang ghi và cửa sổ nổi cảnh báo trong 15 giây, và cảnh báo ở lại', async () => {
    await start(); expect(pane()).toBe(''); expect(popup()).not.toContain('Not saved');
    full = true; let sec = 0; while (sec < 60 && !(pane() === 'fail' && popup().includes('Not saved'))) { await tick(1000); sec++; }
    expect(sec).toBeLessThan(15);
    for (let i = 0; i < 12; i++) { await tick(10_000); expect(pane()).toBe('fail'); expect(popup()).toContain('Not saved'); }
  });
  it('lưu lại được thì hết cảnh báo và không mất mẩu nào', async () => {
    await start(); await tick(5000); full = true; await tick(12_000); expect(pane()).toBe('fail');
    full = false; await tick(6000); expect(pane()).toBe(''); expect(popup()).not.toContain('Not saved'); expect(anyUnsaved()).toBe(false);
    const kept = [...h.db.entries()].filter(([k]) => /^pending-\d/.test(k)).reduce((k, [, b]) => k + b.size, 0); expect(kept).toBeGreaterThanOrEqual(20 * 1024);
  });
  it('ở màn khác: cảnh báo nằm trên thanh ghi, cùng lúc với cảnh báo micro', async () => {
    await start('front'); go('home'); render(); full = true; await tick(6000); rec.micWarn = 'zero'; render();
    expect(document.querySelector('.rec-warns [data-disk-warn="fail"]')).not.toBeNull(); expect(document.querySelector('.rec-warns [data-mic-warn]')).not.toBeNull();
  });
  it('người dùng đã ẩn cửa sổ nổi: hiện lại khi đĩa đầy; ẩn tiếp thì thôi', async () => {
    await start(); act('hide'); expect(view).toBeNull();
    full = true; await tick(6000); expect(popup()).toContain('Not saved');
    act('hide'); expect(view).toBeNull(); await tick(20_000); expect(view).toBeNull();
  });
  it('đang hỏi "kết thúc?": vẫn nói chưa lưu được', async () => { await start(); full = true; await tick(6000); det.end = 'Zoom'; await tick(200); expect(popup()).toContain('Did the meeting end?'); expect(popup()).toContain('Not saved'); });
  it('còn ít chỗ trống: cảnh báo ngay từ đầu, và khi chỗ trống giảm giữa chừng; đủ chỗ thì hết', async () => {
    free = LOW_BYTES - 1; await start(); expect(pane()).toBe('low'); expect(popup()).toContain('almost full');
    free = 100e9; await tick(16_000); expect(pane()).toBe(''); free = 1e6; await tick(16_000); expect(pane()).toBe('low');
    await stop(); expect(unsaved.low).toBe(false);
  });
  it('không đọc được dung lượng: không cảnh báo', async () => { free = null; await start(); expect(pane()).toBe(''); });
});

describe('dừng ghi mà đĩa đầy', () => {
  it('bản desktop không tự tải file về: hộp Save của macOS làm cửa sổ nổi ẩn báo lỗi', async () => {
    const click = vi.mocked(HTMLAnchorElement.prototype.click); await start(); await tick(3000); full = true; await stop(); await tick(3000);
    expect(unsaved.files.size).toBe(1); expect(click).not.toHaveBeenCalled(); expect(popup()).toContain('This meeting is not saved yet');
  });
  it('cửa sổ nổi báo chưa lưu được, không báo biên bản đã sẵn sàng; có chỗ thì tự lưu cả ghi chú lẫn âm thanh trong 30 giây', async () => {
    const n = await start(); await tick(8000); full = true; await tick(8000); n.transcript.push(['me', 'một câu', 0, 2]); n.tsource = 'browser';
    recStop('user', { silentReview: true }); await tick(50);
    n.enhanced = { summary: 'Chốt phương án hai', actions: [], decisions: [] }; save(); await tick(); notifyDone(n, 'summary'); await tick(3000);
    expect(popup()).toContain('This meeting is not saved yet'); expect(popup()).not.toContain('ready');
    await tick(60_000); expect(popup()).toContain('This meeting is not saved yet'); expect(onDisk(n.id)?.audio).toBeFalsy(); expect(document.querySelector<HTMLElement>('#note-unsaved')!.hidden).toBe(false);
    full = false; let sec = 0; while (sec < 60 && (anyUnsaved() || !onDisk(n.id)?.audio)) { await tick(1000); sec++; }
    expect(sec).toBeLessThan(30); const disk = onDisk(n.id); expect(disk.title).toBe('Họp thử'); expect(JSON.parse(disk.transcript)).toHaveLength(1);
    expect(h.db.get(disk.audio.id).size).toBeGreaterThanOrEqual(16 * 1024); expect([...h.db.keys()]).toEqual([disk.audio.id]);
    await tick(600); expect(popup()).toContain('The notes are ready'); expect(document.querySelector<HTMLElement>('#note-unsaved')!.hidden).toBe(true);
  });
  it('bản ghi chờ chép lời: file lưu được thì vào hàng chờ, cùng lần lưu với n.audio', async () => {
    const n = await start(); n.tsource = 'whisper-pending'; await tick(3000); full = true; await stop(); full = false; await tick(RETRY_MS + 100);
    expect(onDisk(n.id)).toMatchObject({ audio: { id: n.audio.id }, whisperQueue: { at: expect.any(Number) } });
  });
  it('âm thanh lưu được mà ghi chú thì không: vẫn báo, giữ các mẩu', async () => {
    const n = await start(); await tick(6000); (window as any).tawny.notes.write = async () => { throw enospc(); };
    await stop(); expect(n.audio).toBeTruthy(); expect(noteUnsaved(n.id)).toBe(true); expect(popup()).toContain('not saved yet'); expect(h.db.has('pending-0')).toBe(true);
  });
  it('đang ghi xuống đĩa, chưa biết kết quả: cửa sổ nổi chưa nói đã sẵn sàng, thông báo macOS chưa gửi', async () => {
    const n = await start(); n.transcript.push(['me', 'một câu', 0, 2]); await stop(); hang = [];
    n.enhanced = { summary: 'Xong', actions: [], decisions: [] }; save(); await tick(); notifyDone(n, 'summary'); await tick(3000); expect(popup()).not.toContain('ready');
    hang.forEach(r => r()); hang = null; await tick(600); expect(popup()).toContain('The notes are ready');
  });
  it('thông báo macOS: báo chưa lưu được, lưu xong mới báo kết quả', async () => {
    const n = await start('front'); full = true; await stop(); comp.after = null; notifyDone(n, 'summary'); await tick();
    expect(notify.mock.calls.map(c => c[0].title)).toEqual(['Not saved yet. Free up disk space']);
    full = false; await tick(RETRY_MS + 100); expect(notify.mock.calls.map(c => c[0].title)).toEqual(['Not saved yet. Free up disk space', 'Summary ready']);
  });
  it('lưu được thì ngừng thử lại', async () => {
    await start(); full = true; await stop(); full = false; await tick(RETRY_MS + 100); expect(anyUnsaved()).toBe(false);
    const put = vi.mocked(AudioDB.putDurable); const k = put.mock.calls.length; await tick(60_000); expect(put.mock.calls.length).toBe(k);
  });
});

describe('ghi tiếp, xoá, thoát khi còn file trong bộ nhớ', () => {
  it('ghi mới lúc file trước chưa lưu được: không hỏi khôi phục; cả hai bản ghi đều được lưu', async () => {
    const a = await start(); await tick(6000); full = true; await stop(); const b: any = blankNote('Họp sau'); state.notes.unshift(b);
    void recStart(b.id, { confirmed: true }); await tick(3000); expect(modalTitle()).toBeNull(); expect(rec).toMatchObject({ active: true, noteId: b.id });
    full = false; await tick(12_000); expect(a.audio).toBeTruthy(); expect(h.db.has('pending1-0')).toBe(true); // mẩu của bản đang ghi
    await stop(); expect(b.audio).toBeTruthy(); expect(h.db.get(a.audio.id)).not.toBe(h.db.get(b.audio.id)); expect(h.db.has('pending1-0')).toBe(false);
  });
  it('ghi lại đúng ghi chú đó: hỏi Ghi đè', async () => { const n = await start(); await tick(2000); full = true; await stop(); void recStart(n.id); await tick(100); expect(modalTitle()).toBe('Replace the old recording?'); });
  /** A dừng lúc đĩa đầy; các mẩu của A đã ở trên đĩa trước đó */
  async function held() { const a = await start(); await tick(11_000); full = true; await stop(); expect(unsaved.files.has(a.id)).toBe(true); full = false; free = 1e6; const parts = [...h.db.keys()]; expect(parts).toContain('pending-1'); return { a, parts }; }
  it.each([['dài hơn 5 giây', 7000], ['dưới 5 giây', 2000]])('đĩa còn ít chỗ, ghi bản sau (%s) rồi dừng: mẩu của A còn nguyên, bản sau tự dọn mẩu của nó', async (_n, ms) => {
    const { a, parts } = await held(); const was = parts.map(k => h.db.get(k)); const b: any = blankNote('B'); state.notes.unshift(b);
    void recStart(b.id, { confirmed: true }); await tick(3000); expect(rec.noteId).toBe(b.id); await tick(ms); expect(parts.map(k => h.db.get(k))).toEqual(was); if (ms > 5000) expect(h.db.has('pending1-0')).toBe(true);
    await stop(); expect(b.audio).toBeTruthy(); expect([...h.db.keys()].sort()).toEqual([...parts, b.audio.id].sort());
    free = 100e9; await tick(RETRY_MS + 100); expect([...h.db.keys()].sort()).toEqual([a.audio.id, b.audio.id].sort());
  });
  it('ghi mẫu: mẩu của A còn nguyên', async () => { const { parts } = await held(); const b: any = blankNote('Mẫu'); state.notes.unshift(b); void recStart(b.id, { confirmed: true, sample: true }); await tick(7000); expect(rec.mode).toBe('sample'); await stop(); expect(parts.every(k => h.db.has(k))).toBe(true); });
  it('ghi mẫu khi còn bản ghi dở của lần trước chưa khôi phục: các mẩu còn nguyên', async () => { const { parts } = await held(); dropHeld(); const b: any = blankNote('Mẫu'); state.notes.unshift(b); void recStart(b.id, { confirmed: true, sample: true }); await tick(7000); await stop(); expect(parts.every(k => h.db.has(k))).toBe(true); });
  it('app tắt khi cả A và B chưa lưu xong: lần mở sau khôi phục được cả hai', async () => {
    const { a } = await held(); const b: any = blankNote('B'); state.notes.unshift(b); void recStart(b.id, { confirmed: true }); await tick(500);
    // Âm thanh giả của hai bản phải khác nhau, không thì hộp khôi phục coi B đã nằm trong file của A
    const on = media.recorder.ondataavailable; media.recorder.ondataavailable = () => on({ data: new Blob(['bản B'.repeat(200)]) });
    await tick(9000); full = true; await stop(); full = false; free = 100e9; dropHeld(); // app mở lại: bộ nhớ trống
    expect(await checkRecovery()).toBe(true); expect(recovery.meta.noteId).toBe(a.id); await recoverSave(); await tick(100); expect(modalTitle()).toBe('Recover the unfinished recording?'); expect(recovery.meta.noteId).toBe(b.id);
    await recoverSave(); await tick(100); expect([...h.db.keys()].sort()).toEqual([a.audio.id, b.audio.id].sort()); expect(modalTitle()).toBeNull();
  });
  it('bấm Ghi đè trên ghi chú đang giữ file: ghi được, mẩu cũ bị bỏ', async () => {
    const { a, parts } = await held(); void recStart(a.id); await tick(100); document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click(); await tick(3000);
    expect(rec).toMatchObject({ active: true, noteId: a.id }); expect(unsaved.files.size).toBe(0); expect(parts.some(k => h.db.has(k))).toBe(false);
  });
  it('xoá hẳn ghi chú trong thùng rác: bỏ cả file lẫn mẩu, lần sau không hỏi khôi phục', async () => {
    const { a } = await held(); deleteNote(a); await tick(); expect(unsaved.files.has(a.id)).toBe(true); Object.assign(trashed()[0]!, { date: '2020-01-01', deletedAt: Date.now() - 31 * 86_400_000 }); purgeTrash(); await tick(50); expect(unsaved.files.size).toBe(0); expect([...h.db.keys()]).toEqual([]); expect(await checkRecovery()).toBe(false);
  });
  it.each(['clear-audio-all', 'reset-data'])('%s: bỏ file trong bộ nhớ, lần thử lại sau không ghi file đã xoá', async action => {
    await held(); const x = document.createElement('button'); x.dataset.action = action; document.querySelector('#view')!.append(x); onClick({ target: x, preventDefault() {} } as any); document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click(); await tick(50);
    free = 100e9; await tick(RETRY_MS * 2); expect(unsaved.files.size).toBe(0); expect([...h.db.keys()]).toEqual([]);
  });
  it('âm thanh lưu được mà ghi chú thì không, rồi ghi bản sau: không hỏi khôi phục, mẩu cũ còn tới khi ghi chú lưu được', async () => {
    const a = await start(); await tick(6000); const real = (window as any).tawny.notes.write; (window as any).tawny.notes.write = async () => { throw enospc(); }; await stop(); expect(a.audio).toBeTruthy();
    const b: any = blankNote('B'); state.notes.unshift(b); void recStart(b.id, { confirmed: true }); await tick(9000); expect(rec.noteId).toBe(b.id); expect(h.db.has('pending-0') && h.db.has('pending1-0')).toBe(true);
    (window as any).tawny.notes.write = real; await tick(RETRY_MS + 100); expect(onDisk(a.id).audio).toBeTruthy(); expect(h.db.has('pending-0')).toBe(false); expect(h.db.has('pending1-0')).toBe(true);
  });
  it('dừng ở cửa sổ chính rồi sang app khác: cửa sổ nổi báo chưa lưu được', async () => { await start('front'); full = true; await stop(); await tick(3000); expect(view).toBeNull(); setFront('hidden'); await tick(600); expect(popup()).toContain('This meeting is not saved yet'); act('later'); await tick(20_000); expect(view).toBeNull(); });
  it('ghi chú nhận file khác trong lúc chờ: không ghi đè, bản ghi này vào ghi chú riêng', async () => {
    const n = await start(); await tick(2000); full = true; await stop(); n.audio = { id: 'a-khac', mime: 'audio/webm', size: 1, duration: 1, createdAt: Date.now() }; full = false; await tick(RETRY_MS + 100);
    expect(n.audio.id).toBe('a-khac'); const own = state.notes.find(x => x.id !== n.id)!; expect(own.title).toBe('Họp thử'); expect(h.db.get(own.audio!.id).size).toBeGreaterThan(0);
  });
  it('xoá hẳn ghi chú, hay xoá toàn bộ dữ liệu: bỏ file, không lưu lại, không hỏi lúc thoát', async () => {
    const n = await start(); await tick(2000); full = true; await stop(); state.notes = state.notes.filter(x => x !== n); full = false; await tick(RETRY_MS + 100);
    expect(anyUnsaved()).toBe(false); expect([...h.db.keys()].filter(k => !k.startsWith('pending'))).toEqual([]);
    // Đĩa vẫn đầy: ghi chú đã mất thì file của nó không còn giữ trạng thái chưa lưu
    const m = await start(); full = true; await stop(); expect(unsaved.files.size).toBe(1); state.notes = state.notes.filter(x => x !== m); await tick(RETRY_MS + 100); expect(unsaved.files.size).toBe(0);
    full = false; await start(); full = true; await stop(); expect(unsaved.files.size).toBe(1); full = false; void wipeAll(); expect(unsaved.files.size).toBe(0);
  });
  it('thoát: hỏi khi còn thứ chưa lưu, không hỏi khi đã lưu; tiến trình chính được báo', async () => {
    const n = await start(); await tick(2000); full = true; await stop(); expect(asks()).toBe(true); expect(told.at(-1)).toBe(true);
    full = false; await tick(RETRY_MS + 100); expect(asks()).toBe(false); expect(told.at(-1)).toBe(false); expect(onDisk(n.id).audio).toBeTruthy();
  });
  it('thoát lúc ghi chú chưa tới đĩa: thử lần cuối trước khi hỏi', async () => {
    const n: any = blankNote('A'); state.notes.unshift(n); full = true; save(); await tick(); expect(asks()).toBe(true);
    full = false; expect(asks()).toBe(false); expect(onDisk(n.id).title).toBe('A');
  });
  it('thoát lúc lô còn đang ghi: ghi lại đồng bộ, hỏng thì hỏi', async () => {
    const n: any = blankNote('B'); state.notes.unshift(n); hang = []; save(); full = true; expect(asks()).toBe(true); full = false; expect(asks()).toBe(false); expect(onDisk(n.id).title).toBe('B');
  });
});

describe('ghi lại cùng cuộc họp trong lịch khi bản trước chưa lưu được', () => {
  /** A: cuộc họp trong lịch đang diễn ra, chưa có dòng lời thoại nào, dừng lúc đĩa đầy */
  async function meetingHeld() {
    state.settings.calendars.macos = true; const n = await start(); Object.assign(n, { calendar: true, date: '2026-10-02', start: '13:40', end: '14:30' });
    await tick(6000); full = true; recStop('user', { silentReview: true }); detectCheck(); await tick(50); detectCheck(); await tick(600); expect(unsaved.files.has(n.id)).toBe(true); return n;
  }
  const owners = (id: string) => state.notes.filter(x => x.audio?.id === id).length;
  /** Mọi file ghi âm trong kho đều có ghi chú trỏ tới */
  const files = () => [...h.db.keys()].filter(k => !k.startsWith('pending'));
  const record = async (n: any) => { det.card = { kind: 'cal', noteId: n.id }; popupAction('rec'); await tick(3000); };
  it('sau khi dừng: cửa sổ nổi báo chưa lưu được, không hỏi ghi lại chính cuộc họp đó', async () => { await meetingHeld(); expect(det.card).toBeNull(); expect(ongoingCalNote()).toBeNull(); expect(popup()).toContain('This meeting is not saved yet'); });
  it('bấm Ghi lại trên thẻ của cuộc họp đó: hỏi Ghi đè, chưa ghi; bản đầu vẫn được lưu', async () => {
    const n = await meetingHeld(); const a = unsaved.files.get(n.id)!.audio.id; await record(n); expect(modalTitle()).toBe('Replace the old recording?'); expect(rec.active).toBe(false);
    closeModal(true); full = false; await tick(RETRY_MS * 2); expect(n.audio?.id).toBe(a); expect(h.db.has(a)).toBe(true);
  });
  it('đĩa có chỗ đúng lúc bắt đầu ghi: bản đầu vừa lưu xong thì hỏi Ghi đè, không thay', async () => {
    const n = await meetingHeld(); const a = unsaved.files.get(n.id)!.audio.id; full = false; void recStart(n.id, { confirmed: true }); await tick(3000);
    expect(n.audio?.id).toBe(a); expect(modalTitle()).toBe('Replace the old recording?'); expect(rec.active).toBe(false);
    document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click(); await tick(3000); expect(rec).toMatchObject({ active: true, noteId: n.id }); expect(modalTitle()).toBeNull();
  });
  it('đường nào đó vẫn ghi vào cùng ghi chú: có chỗ thì bản đầu vào ghi chú riêng, cả hai file đều có ghi chú', async () => {
    const n = await meetingHeld(); const a = unsaved.files.get(n.id)!.audio.id; await startCapture(n, (await getMic()) as unknown as FakeStream); await tick(1000); full = false; await tick(RETRY_MS * 2);
    expect(rec.noteId).toBe(n.id); expect(owners(a)).toBe(1); expect(n.audio).toBeFalsy(); await stop(); expect(n.audio!.id).not.toBe(a); expect(files()).toHaveLength(2); expect(files().every(k => owners(k) === 1)).toBe(true);
  });
  it('bản đầu được lưu đúng lúc file của bản sau còn đang ghi: không bị thay', async () => {
    const n = await meetingHeld(); const a = unsaved.files.get(n.id)!.audio.id; await startCapture(n, (await getMic()) as unknown as FakeStream); await tick(1000); free = 1e6; full = false; await tick(RETRY_MS);
    const real = AudioDB.putDurable; let go = () => {}; (AudioDB as any).putDurable = async (id: string, b: Blob) => { if (id !== a) await new Promise<void>(r => { go = r; }); return real.call(AudioDB, id, b); };
    recStop('user', { silentReview: true }); await tick(50); free = 100e9; await tick(RETRY_MS * 2); expect(h.db.has(a)).toBe(true); go(); await tick(100); AudioDB.putDurable = real;
    expect(files()).toHaveLength(2); expect(files().every(k => owners(k) === 1)).toBe(true);
  });
  it('bản sau cũng không lưu được: giữ cả hai file, có chỗ thì lưu cả hai', async () => {
    const n = await meetingHeld(); const a = unsaved.files.get(n.id)!.audio.id; await startCapture(n, (await getMic()) as unknown as FakeStream); await tick(6000); await stop();
    expect([...unsaved.files.values()].map(f => f.audio.id)).toContain(a); expect(unsaved.files.size).toBe(2); full = false; await tick(RETRY_MS * 2); expect(unsaved.files.size).toBe(0); expect(files()).toHaveLength(2); expect(files().every(k => owners(k) === 1)).toBe(true);
  });
  it('Luôn ghi, app họp nhả rồi lấy lại micro: không ghi đè bản đầu', async () => {
    setMeetChoice('Zoom', 'always'); const n = await meetingHeld(); const a = unsaved.files.get(n.id)!.audio.id; onMicApps(['Zoom']); await tick(3000); onMicApps([]); await tick(1000); onMicApps(['Zoom']); await tick(3000);
    expect(modalTitle()).toBeNull(); expect(rec.active).toBe(true); expect(rec.noteId).not.toBe(n.id); full = false; await tick(RETRY_MS * 2); expect(n.audio?.id).toBe(a); expect(owners(a)).toBe(1);
  });
});
it.each(['en', 'vi'] as const)('%s: câu báo dừng ghi không hứa đã lưu, vì file cuối chưa ghi xong lúc hiện', lang => {
  setLocale(lang); try { for (const k of ['recorderError', 'maxReached', 'micLost.body', 'micLost.bothBody', 'sleepStop'] as const) expect(t(`recording.${k}`, { hours: 2, time: '00:06' })).not.toMatch(/saved|lưu/i); } finally { setLocale('en'); }
});
it('tải file về bị lỗi: báo người dùng', async () => {
  let fail: (name: string) => void = () => {}; (window as any).tawny.onDownloadFailed = (cb: typeof fail) => { fail = cb; };
  const { initDownloads } = await import('../../src/recording/disk-warn'); initDownloads(); fail('<b>hop.webm');
  expect(toasts().join()).toContain('Couldn’t download “<b>hop.webm”');
});
