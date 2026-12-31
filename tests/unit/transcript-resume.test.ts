import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { installMedia } from './helpers/media';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #358: app tắt trước khi chép lời xong thì lần mở sau chép tiếp rồi tóm tắt; bản ghi khôi phục cũng được chép; ghi chú có file ghi âm mà
   chưa có lời thoại không báo "Trống" và không mời ghi âm. restart(): bỏ mọi thứ trong bộ nhớ, đọc lại đúng bản đã lưu (tawny-v1). */
const h = vi.hoisted(() => ({ db: new Map<string, any>(), live: true, lines: [] as any[], tail: null as null | Promise<any> }));
vi.mock('../../src/recording/live-tap', () => ({
  liveOn: () => h.live, stopLiveTap: () => {},
  startLiveTap: async (_c: unknown, _s: unknown, _st: unknown, sink: any) => { if (!h.live) return null; h.lines.forEach(l => sink.onLine(l)); return { session: { abort() {}, pause() {}, resume() {} } }; },
  finishLive: () => h.tail,
}));
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(h.db) }));

import { aiCfg } from '../../src/config/ai';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { makeBackup, readBackup, restoreBackup } from '../../src/data/backup';
import { fresh, load } from '../../src/data/store';
import { save } from '../../src/data/save';
import { models, setList } from '../../src/desktop/model-status';
import { onClick } from '../../src/events/click';
import { deleteNote } from '../../src/events/trash';
import { setLocale, t } from '../../src/i18n';
import { closeModal, openModal } from '../../src/overlays/modal';
import type { WModelsList } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, PENDING_META, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { purgeOldAudio } from '../../src/recording/files';
import { importFiles } from '../../src/recording/drop';
import { checkRecovery, recoverSave } from '../../src/recording/recovery';
import { render } from '../../src/router';
import { statusBadge } from '../../src/shell/widgets';
import { importAudio } from '../../src/transcript/import';
import { markLiveTail } from '../../src/transcript/live';
import { AUTO_TRIES, drainQueue } from '../../src/transcript/queue';
import { textState, waitState } from '../../src/transcript/wait';
import { whisperCancel, whisperRunning, whisperTranscribe } from '../../src/transcript/whisper';

const EP = 'http://127.0.0.1:17821/' + 'a'.repeat(32);
const list = (ready: boolean): WModelsList => ({ models: [{ id: 'small', file: 'ggml-small.bin', sizeMB: 190, quality: 3, speed: 4, recommended: true, state: ready ? 'ready' : 'downloading', have: 1e6, total: 190e6, active: ready }], bundled: null, free: 1e10, dir: '/tmp/m', ready });
const FULL = 'Cả cuộc họp đã chép xong.';
let mode: 'ok' | 'hang' | 'http' | 'silent'; let requests: number; let n: any; let ready: boolean;
const wait = (f: () => unknown) => vi.waitFor(() => { if (!f()) throw new Error('chưa xong'); }, { timeout: 2000, interval: 5 });
const quiet = () => new Promise(r => setTimeout(r, 40));
const onDisk = (id: string) => JSON.parse(mem.get('tawny-v1')!).notes.find((x: any) => x.id === id);
const model = (on: boolean) => { ready = on; models.list = list(on); };
const texts = (x = n) => x.transcript.map((l: any) => l[1]);
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const press = (sel: string) => onClick({ target: $(sel), preventDefault() {} } as any);
const openNote = (x = n) => { location.hash = '#/note/' + x.id; render(); };
let restarts = 0;
/** App tắt ngang rồi mở lại: chỉ còn những gì đã lưu. Id ghi chú và file ghi âm mới, vì module giữ danh sách lượt đã chạy theo id */
async function restart() {
  const old = n.id; const a = onDisk(old).audio.id; const a2 = `a-r${++restarts}`; const id = `${old}-r${restarts}`; const s = JSON.parse(mem.get('tawny-v1')!.replaceAll(`"${a}"`, `"${a2}"`));
  if (h.db.has(a)) { h.db.set(a2, h.db.get(a)); h.db.delete(a); }
  s.notes.find((x: any) => x.id === old).id = id;
  state.notes = []; await whisperCancel(old); markLiveTail(old, false); await wait(() => !whisperRunning(old));
  closeModal(true); mountApp(); Object.assign(proc, { noteId: null, ctrl: null, detail: '' });
  mem.set('tawny-v1', JSON.stringify(s)); replaceState(load()); requests = 0; mode = 'ok';
  n = state.notes.find(x => x.id === id); expect(n).toBeTruthy(); return n;
}
async function record() { await startCapture(n, await getMic() as any); }
async function stop(opts = {}) { recStop('user', opts); await wait(() => !!n.audio && !media.stopping); }
/** Ghi chú có bản ghi, như bản đã lưu của phiên trước */
function kept(o: Record<string, unknown> = {}) {
  Object.assign(n, { audio: { id: 'a-1', mime: 'audio/webm', size: 1, duration: 30, createdAt: 1 }, tsource: 'whisper-pending', raw: '' }, o); h.db.set('a-1', new Blob(['x'])); save(); return n;
}

beforeEach(async () => {
  mem.clear(); mountApp(); h.db.clear(); setLocale('en'); replaceState(fresh()); state.notes = [];
  state.settings.onboarded = true; state.settings.autoEnhance = true; aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = '';
  privCfg().persistAsked = true; Object.assign(recCfg(), { countdown: false, precheck: false, source: 'mic', keepDays: 0 });
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null }); ui.reviewing = null;
  mode = 'ok'; requests = 0; h.live = true; h.lines = [['me', 'phần đầu', 0, 1]]; h.tail = new Promise(() => {});
  installMedia({ default: 0.05 });
  (globalThis as any).AudioContext.prototype.decodeAudioData = async () => ({ sampleRate: 16000, numberOfChannels: 1, length: 16000 * 30, duration: 30, getChannelData: () => new Float32Array(16000 * 30).fill(0.1) });
  vi.stubGlobal('fetch', vi.fn(async (url: string, o: any) => {
    if (!String(url).endsWith('/inference')) return new Response('', { status: 404 });
    requests++;
    if (mode === 'http') return new Response('no', { status: 500 });
    if (mode === 'hang') return new Promise((_r, no) => o.signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));
    return new Response(JSON.stringify({ language: 'vi', segments: mode === 'silent' ? [] : [{ start: 0, end: 5, text: FULL }] }), { status: 200 });
  }));
  (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP, log: '' }, whisperStart: async () => true, whisperModels: { list: async () => list(ready), onProgress: () => {} } };
  model(true); await listMics(); n = blankNote('Họp'); n.raw = ''; state.notes.unshift(n);
});
afterEach(async () => {
  if (rec.active) recStop('user', { silentReview: true, discard: true }); await media.stopping; await whisperCancel(n.id); markLiveTail(n.id, false);
  closeModal(true); delete (window as any).tawny; models.list = null; location.hash = '#/home';
});

describe('app tắt trước khi chép xong', () => {
  it('đang chép nốt đoạn cuối: lần mở sau chép lại cả file rồi tóm tắt', async () => {
    await record(); await stop(); expect(texts()).toEqual(['phần đầu']);
    await restart(); await drainQueue(); await wait(() => n.enhanced);
    expect(texts()).toEqual([FULL]); expect(n.tsource).toBe('whisper-local'); expect(n.whisperQueue).toBeUndefined(); expect(requests).toBe(1);
  });
  it('không bản lưu nào có file ghi âm mà thiếu cờ chờ, cho tới khi lời thoại xong', async () => {
    const bad: unknown[] = []; const set = localStorage.setItem.bind(localStorage);
    localStorage.setItem = (k: string, v: string) => { set(k, v); if (k === 'tawny-v1') { const x = JSON.parse(v).notes.find((y: any) => y.id === n.id); if (x?.audio && x.tsource === 'whisper-pending' && !x.whisperQueue) bad.push(x); } };
    try { h.live = false; await record(); await stop(); await wait(() => n.enhanced); } finally { localStorage.setItem = set; }
    expect(bad).toEqual([]); expect(texts()).toEqual([FULL]); expect(onDisk(n.id).whisperQueue).toBeUndefined();
  });
  it('dòng người dùng đã sửa trong phần đầu còn nguyên sau khi chép tiếp', async () => {
    await record(); n.transcript[0][1] = 'em đã sửa'; n.transcript[0][4] = 1; await stop();
    await restart(); await drainQueue(); await wait(() => n.enhanced);
    expect(texts()[0]).toBe('em đã sửa'); expect(texts()).toContain(FULL);
  });
  it('model tải xong trong lúc ghi, đang chép cả file, chưa có dòng nào: chép lại rồi tóm tắt', async () => {
    h.live = false; mode = 'hang'; await record(); await stop(); await wait(() => requests > 0); expect(texts()).toEqual([]);
    await restart(); await drainQueue(); await wait(() => n.enhanced);
    expect(texts()).toEqual([FULL]); expect(n.whisperQueue).toBeUndefined();
  });
  it.each([[true, 'mine'], [false, 'enhanced']] as const)('chép tiếp xong, đang gõ ghi chú: %s thì ở tab %s; ô đang gõ còn nguyên', async (typing, tab) => {
    await record(); await stop(); await restart(); mode = 'ok'; ui.noteTab = 'mine'; openNote();
    const area = $('#notes-area') as HTMLTextAreaElement; if (typing) { area.focus(); area.value = 'abc'; }
    await drainQueue(); await wait(() => n.enhanced); await quiet(); expect(ui.noteTab).toBe(tab);
    if (typing) { expect($('#notes-area')).toBe(area); expect(document.activeElement).toBe(area); expect(area.value).toBe('abc'); }
  });
  it.each(['dialog', 'notes', 'idle'] as const)('chép tiếp xong mà model tóm tắt lỗi, lúc đó: %s', async where => {
    await record(); await stop(); await restart(); aiCfg().llm.provider = 'ollama'; aiCfg().llm.model = 'x'; ui.noteTab = 'mine'; openNote();
    if (where === 'dialog') openModal({ title: 'Đang mở', body: '<input id="open-input">', foot: '' });
    const el = $(where === 'dialog' ? '#open-input' : '#notes-area') as HTMLInputElement; if (where !== 'idle') { el.focus(); el.value = 'abc'; }
    const failed = () => toasts().concat(modalTitle() ?? '').some(x => x.includes(t('ai.sum.failTitle')));
    await drainQueue(); await wait(failed); await quiet(); expect(texts()).toEqual([FULL]);
    if (where === 'idle') { expect(modalTitle()).toBe(t('ai.sum.failTitle')); return; }
    expect(modalTitle() || '').toBe(where === 'dialog' ? 'Đang mở' : ''); expect(document.activeElement).toBe(el); expect(el.value).toBe('abc');
  });
  it('không bật tự tóm tắt: chép tiếp, không tóm tắt', async () => {
    state.settings.autoEnhance = false; await record(); await stop(); expect(onDisk(n.id).whisperQueue.then).toBeUndefined();
    await restart(); await drainQueue(); await quiet(); expect(texts()).toEqual([FULL]); expect(n.enhanced).toBeNull();
  });
  it('bấm Tạo lời thoại cho ghi chú cũ rồi tắt app: lần sau chép tiếp', async () => {
    kept(); mode = 'hang'; void whisperTranscribe(n.id); await wait(() => requests > 0);
    await restart(); await drainQueue(); expect(texts()).toEqual([FULL]);
  });
  it('lượt chép tiếp bị lỗi: giữ phần đầu, vẫn chờ, không coi phần đầu là đủ', async () => {
    await record(); await stop(); await restart(); mode = 'http'; await drainQueue();
    expect(texts()).toEqual(['phần đầu']); expect(n.tsource).toBe('whisper-pending'); expect(n.whisperQueue).toBeTruthy(); expect(n.enhanced).toBeNull();
    await restart(); await drainQueue(); expect(texts()).toEqual([FULL]);
  });
  it('dừng ghi vì xoá ghi chú, rồi Hoàn tác: ghi chú được chép', async () => {
    h.live = false; await record(); deleteNote(n); $('#modal-root [data-action="confirm-ok"]')!.click();
    await wait(() => n.audio && !media.stopping); await quiet(); expect(requests).toBe(0);
    $('#toast-root [data-toast-undo]')!.click(); await wait(() => texts()[0] === FULL);
  });
  it('Hoàn tác trước khi file ghi âm lưu xong: ghi chú cũng được chép', async () => {
    h.live = false; await record(); deleteNote(n); $('#modal-root [data-action="confirm-ok"]')!.click(); expect(n.audio).toBeUndefined();
    $('#toast-root [data-toast-undo]')!.click(); await wait(() => texts()[0] === FULL);
  });
});

describe('bản ghi khôi phục', () => {
  const pending = async () => {
    h.db.set('pending-0', new Blob(['HEAD'])); h.db.set(PENDING_META, { noteId: n.id, title: n.title, mime: 'audio/webm', channels: '', micOnly: false, secs: [15], at: 1 });
    await checkRecovery(); expect(modalTitle()).toBe('Recover the unfinished recording?');
  };
  it('có model: chép ngay rồi tóm tắt', async () => {
    n.tsource = 'whisper-pending'; await pending(); await recoverSave(); await wait(() => n.enhanced);
    expect(texts()).toEqual([FULL]); expect(n.whisperQueue).toBeUndefined();
  });
  it('chưa có model: vào hàng chờ, báo Chờ lời thoại; tải xong thì tự chép', async () => {
    model(false); n.tsource = 'whisper-pending'; await pending(); await recoverSave();
    expect(onDisk(n.id)).toMatchObject({ audio: { recovered: true }, whisperQueue: { then: 'enhance' } }); expect(requests).toBe(0);
    openNote(); expect($('.meta-row .badge')!.textContent).toBe('Waiting for transcript'); expect($('#side-pane [data-action="rec-start"]')).toBeNull();
    ready = true; setList(list(true)); void drainQueue(); await wait(() => n.enhanced); expect(texts()).toEqual([FULL]);
  });
  it('ghi chú của bản ghi không còn: ghi chú mới cũng được chép', async () => {
    const id = n.id; state.notes = []; n.id = 'khac'; await (async () => { h.db.set('pending-0', new Blob(['HEAD'])); h.db.set(PENDING_META, { noteId: id, title: 'Họp', mime: 'audio/webm', channels: '', micOnly: false, secs: [15], at: 1 }); await checkRecovery(); })();
    await recoverSave(); n = state.notes[0]; await wait(() => n.enhanced); expect(texts()).toEqual([FULL]);
  });
  it('đang có vài dòng trực tiếp lúc app tắt: chép lại cả file', async () => {
    n.tsource = 'whisper-pending'; n.transcript = [['me', 'phần đầu', 0, 1]]; await pending(); await recoverSave(); await wait(() => n.enhanced); expect(texts()).toEqual([FULL]);
  });
  it('dùng cách chép khác whisper: không vào hàng chờ', async () => {
    delete (window as any).tawny; aiCfg().stt.provider = 'browser'; await pending(); await recoverSave(); await quiet();
    expect(n.whisperQueue).toBeUndefined(); expect(requests).toBe(0); expect(modalTitle()).toBeNull();
  });
});

describe('không chạy hai lần, không lặp lại', () => {
  it('đang chép nốt đoạn cuối: hàng chờ không lấy ghi chú đó', async () => {
    let end!: (r: any) => void; h.tail = new Promise(r => { end = r; });
    await record(); await stop(); await drainQueue(); await quiet(); expect(requests).toBe(0); expect(toasts().join()).not.toContain('still being finished');
    end({ ok: true, lines: 1 }); await wait(() => n.tsource === 'whisper-local'); await quiet(); expect(requests).toBe(0); expect(n.whisperQueue).toBeUndefined(); expect(onDisk(n.id).whisperQueue).toBeUndefined();
  });
  it('bước sau khi dừng ghi và hàng chờ chọn cùng ghi chú cùng lúc: một lượt', async () => {
    kept({ whisperQueue: { then: 'enhance', at: 1 } });
    const a = whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance' }); const b = drainQueue(); await Promise.all([a, b]);
    expect(requests).toBe(1); expect(toasts().join()).not.toContain('already');
  });
  it('hộp Xem lại đang mở: chưa chép; đóng mà không lưu thì chép một lần', async () => {
    state.settings.autoEnhance = false; h.tail = Promise.resolve({ ok: false, lines: 1 });
    await record(); await stop(); await wait(() => modalTitle()); await drainQueue(); expect(requests).toBe(0);
    closeModal(true); await wait(() => texts()[0] === FULL); expect(requests).toBe(1);
  });
  it('người dùng huỷ: không tự chép ở lần mở sau, file không bị tự xoá, nút Tạo lời thoại chạy được', async () => {
    h.live = false; mode = 'hang'; await record(); await stop(); await wait(() => requests > 0); proc.ctrl!.abort(); await wait(() => !whisperRunning(n.id));
    await restart(); await drainQueue(); expect(requests).toBe(0);
    n.audio.createdAt = 1; recCfg().keepDays = 1; purgeOldAudio(); expect(n.audio).toBeTruthy();
    openNote(); expect(textState(n)).toBe('none'); press('[data-no-text] [data-action="whisper-run"]');
    await wait(() => n.enhanced); expect(texts()).toEqual([FULL]); expect(n.whisperQueue).toBeUndefined();
  });
  it('không có lời nói: bỏ cờ, lần mở sau không chép lại', async () => {
    h.live = false; mode = 'silent'; await record(); await stop(); await wait(() => n.noSpeech);
    expect(onDisk(n.id).whisperQueue).toBeUndefined(); await restart(); await drainQueue(); expect(requests).toBe(0);
    expect(statusBadge(n)).not.toContain('Empty');
  });
  it('cả file không ra chữ mà lời thoại trực tiếp có: giữ lời thoại trực tiếp làm bản cuối', async () => {
    kept({ transcript: [['me', 'phần đầu', 0, 1]], whisperQueue: { at: 1 } }); mode = 'silent'; await drainQueue();
    expect(texts()).toEqual(['phần đầu']); expect(n.tsource).toBe('whisper-local'); expect(n.noSpeech).toBeUndefined(); expect(n.whisperQueue).toBeUndefined();
  });
  it('lượt chép ngay sau khi ghi bị lỗi: có lại nút Tạo lời thoại, model đổi trạng thái không làm chạy lại hay mở thêm hộp', async () => {
    h.live = false; mode = 'http'; await record(); await stop(); await wait(() => requests > 0 && !whisperRunning(n.id)); closeModal(true);
    expect(textState(n)).toBe('none'); openNote(); expect($('[data-no-text] [data-action="whisper-run"]')).not.toBeNull();
    const before = requests; setList(list(true)); await drainQueue(); await quiet(); expect(requests).toBe(before); expect(modalTitle()).toBeNull();
    mode = 'ok'; press('[data-no-text] [data-action="whisper-run"]'); await wait(() => n.enhanced); expect(texts()).toEqual([FULL]);
  });
  it('file ghi âm không còn: báo bằng thông báo, thử tối đa 3 lần mở app, rồi chỉ còn nút Tạo lời thoại', async () => {
    kept({ whisperQueue: { then: 'enhance', at: 1 } }); h.db.clear();
    for (let i = 1; i <= AUTO_TRIES; i++) { await drainQueue(); expect(modalTitle()).toBeNull(); expect(toasts().join()).toContain('Họp'); expect(onDisk(n.id).whisperQueue.tries).toBe(i); await restart(); }
    await drainQueue(); expect(toasts()).toEqual([]); expect(n.whisperQueue.tries).toBe(AUTO_TRIES); expect(textState(n)).toBe('none');
    h.db.set(n.audio.id, new Blob(['x'])); await whisperTranscribe(n.id); expect(texts()).toEqual([FULL]);
  });
  it('bấm Tạo lời thoại mà app tắt giữa chừng: hàng chờ được thử lại từ đầu', async () => {
    kept({ whisperQueue: { at: 1, tries: AUTO_TRIES } }); mode = 'hang'; void whisperTranscribe(n.id); await wait(() => requests > 0);
    await restart(); await drainQueue(); expect(texts()).toEqual([FULL]);
  });
  it('nhập nhiều file: ghi chú chưa tới lượt đã có cờ chờ trên đĩa', async () => {
    vi.stubGlobal('Audio', class { duration = 30; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } });
    const id = await importAudio(new File(['y'], 'khac.mp3', { type: 'audio/mpeg' }), { target: null, batch: true });
    expect(onDisk(id!)).toMatchObject({ tsource: 'whisper-pending', audio: { imported: true }, whisperQueue: { at: expect.any(Number) } });
    n = state.notes.find(x => x.id === id); await restart(); await drainQueue(); expect(texts()).toEqual([FULL]); expect(n.enhanced).toBeNull();
  });
  it('nhập nhiều file: ghi chú hàng chờ đã chép xong thì không chép lần hai', async () => {
    vi.stubGlobal('Audio', class { duration = 30; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } });
    mode = 'hang'; const all = importFiles([new File(['1'], 'mot.mp3', { type: 'audio/mpeg' }), new File(['2'], 'hai.mp3', { type: 'audio/mpeg' })], null as any); await wait(() => requests === 1);
    const two = state.notes.find(x => x.title === 'hai')!; Object.assign(two, { transcript: [['me', 'xong', 0, 1]], tsource: 'whisper-local' }); delete two.whisperQueue;
    mode = 'ok'; proc.ctrl!.abort(); await all; expect(requests).toBe(1); expect(texts(two)).toEqual(['xong']);
  });
  it('nhập file khác vào ghi chú đang chờ: lựa chọn xoá file của bản cũ không áp cho file mới', async () => {
    vi.stubGlobal('Audio', class { duration = 30; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata?.()); } });
    model(false); kept({ whisperQueue: { drop: true, then: 'enhance', at: 1 } });
    await importAudio(new File(['y'], 'khac.mp3', { type: 'audio/mpeg' }), { target: n.id, batch: true }); $('#modal-root [data-action="confirm-ok"]')!.click();
    await wait(() => n.audio.name === 'khac.mp3'); expect(n.whisperQueue?.drop).toBeUndefined();
  });
});

describe('tự xoá file ghi âm', () => {
  it.each<[string, Record<string, unknown>, boolean]>([
    ['đang chờ chép', { whisperQueue: { at: 1 } }, true],
    ['bản cũ kẹt: whisper-pending, không cờ', {}, true],
    ['bản cũ kẹt, có một phần lời thoại', { transcript: [['me', 'a', 0, 1]] }, true],
    ['bản cũ: bản ghi khôi phục vào ghi chú mới', { tsource: undefined, audio: { id: 'a-1', mime: 'audio/webm', size: 1, duration: 30, createdAt: 1, recovered: true } }, true],
    // #402: chỉ còn file ghi âm là bản ghi của cuộc họp
    ['người dùng đã xoá lời thoại', { tsource: 'whisper-local', transcript: [] }, true],
    ['đã xoá lời thoại, file cũ từng không có lời nói', { tsource: 'whisper-local', transcript: [], noSpeech: 'a-0' }, true],
    ['nhập file ghi âm, chưa có lời thoại', { tsource: 'upload', transcript: [] }, true],
    ['đã chép xong', { tsource: 'whisper-local', transcript: [['me', 'a', 0, 1]] }, false],
    ['đã chép, không có lời nói', { noSpeech: 'a-1' }, false],
  ])('%s', (_n, o, keeps) => { kept(o); recCfg().keepDays = 1; purgeOldAudio(); expect(!!n.audio).toBe(keeps); });
  const heard = { tsource: 'whisper-local', transcript: [['me', 'một câu', 0, 1]] };
  const clear = () => { openNote(); const b = document.createElement('button'); b.dataset.action = 'clear-transcript'; b.dataset.note = n.id; $('#view')!.append(b); b.id = 'clr'; press('#clr'); $('[data-action="confirm-ok"]')!.click(); expect(n.transcript).toEqual([]); };
  it('#402 xoá lời thoại: giữ file quá hạn; có lời thoại mới thì lại xoá được', () => {
    kept(heard); recCfg().keepDays = 1; clear(); purgeOldAudio(); expect(n.audio?.id).toBe('a-1'); expect(h.db.has('a-1')).toBe(true);
    n.transcript = [['me', 'chép lại', 0, 1]]; save(); purgeOldAudio(); expect(n.audio).toBeUndefined();
  });
  it('#402 khôi phục bản sao lưu, hay hoàn tác xoá ghi chú, ở trạng thái đã xoá lời thoại: vẫn giữ file', () => {
    kept(heard); recCfg().keepDays = 1; clear(); const r = readBackup(makeBackup()) as any; state.notes = []; restoreBackup(r.data); recCfg().keepDays = 1; purgeOldAudio(); expect(state.notes.find(x => x.id === n.id)?.audio?.id).toBe('a-1');
    n = state.notes.find(x => x.id === n.id); deleteNote(n); purgeOldAudio(); [...document.querySelectorAll<HTMLElement>('#toast-root [data-toast-undo]')].at(-1)!.click(); purgeOldAudio(); expect(state.notes.find(x => x.id === n.id)?.audio?.id).toBe('a-1');
  });
  it('#402 câu báo chỉ nói "Transcripts are kept" khi mọi bản ghi vừa xoá có lời thoại', () => {
    kept(heard); recCfg().keepDays = 1; purgeOldAudio(); expect(toasts().at(-1)).toContain('Transcripts are kept.');
    kept({ noSpeech: 'a-1', transcript: [] }); purgeOldAudio(); expect(n.audio).toBeUndefined(); expect(toasts().at(-1)).toContain('Deleted 1 recording'); expect(toasts().at(-1)).not.toContain('Transcripts');
  });
});

describe('ghi chú có file ghi âm mà chưa có lời thoại', () => {
  it.each([['en', 'No transcript', 'Transcribe'], ['vi', 'Chưa có lời thoại', 'Tạo lời thoại']] as const)('bản cũ kẹt (%s): không tự chép, không báo trống, nút chính là Tạo lời thoại', async (lang, badge, btn) => {
    setLocale(lang); kept(); await drainQueue(); expect(requests).toBe(0); openNote();
    expect($('.meta-row .badge')!.textContent).toBe(badge); expect(statusBadge(n)).toContain(badge);
    const main = $('.listen-state .btn-primary')!; expect(main.dataset.action).toBe('whisper-run'); expect(main.textContent).toBe(btn);
    expect($('#side-pane [data-action="rec-start"]')).toBeNull(); expect($('.toolbar .btn-primary')).toBeNull();
  });
  it('bản cũ kẹt, có một phần lời thoại: báo chưa đủ, không báo đang chờ; Tạo lời thoại là nút chính', () => {
    kept({ transcript: [['me', 'a', 0, 1]] }); openNote();
    expect($('.t-source')!.textContent).toContain('The transcript is not complete'); expect($('.t-source')!.textContent).not.toContain('Waiting');
    expect($('.t-resume [data-action="whisper-run"]')!.classList.contains('btn-primary')).toBe(true); expect($('.toolbar .btn-primary')).toBeNull();
  });
  it('có một phần lời thoại và đang chờ, rồi đang chép: dòng nguồn báo đúng', async () => {
    kept({ transcript: [['me', 'a', 0, 1]], whisperQueue: { at: 1 } }); openNote(); expect($('.t-source')!.textContent).toContain('Waiting to transcribe');
    mode = 'hang'; void drainQueue(); await wait(() => requests > 0); render(); expect($('.t-source')!.textContent).toContain('Creating transcript');
  });
  it('đang chép, chưa có dòng nào: nhãn Chờ lời thoại, không báo Trống', async () => {
    kept({ whisperQueue: { at: 1 } }); mode = 'hang'; void drainQueue(); await wait(() => requests > 0); expect(statusBadge(n)).toContain('Waiting for transcript');
  });
  it('server tự chạy, đang chép nốt đoạn cuối, chưa có dòng nào: báo chờ tới lượt, không mời Tạo lời thoại', () => {
    aiCfg().stt.endpoint = 'http://127.0.0.1:9999'; kept({ whisperQueue: { at: 1 } }); markLiveTail(n.id, true); openNote();
    expect(waitState(n)).toEqual({ kind: 'turn', row: null }); expect($('#side-pane [data-action="whisper-run"]')).toBeNull();
  });
  it('không có file ghi âm: vẫn báo Trống và mời ghi âm', () => { openNote(); expect($('.note-crumb .badge')!.textContent).toBe('Empty'); expect($('.listen-state [data-action="rec-start"]')).not.toBeNull(); });
});
