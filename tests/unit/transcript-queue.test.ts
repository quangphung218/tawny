import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { recCfg } from '../../src/config/recording';
import { changeUiLang } from '../../src/core/locale';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { blank, fresh, load } from '../../src/data/store';
import { models, setList, setRow } from '../../src/desktop/model-status';
import { setLocale } from '../../src/i18n';
import { proc } from '../../src/processing';
import { beginRec, media } from '../../src/recording/capture';
import { purgeOldAudio } from '../../src/recording/files';
import { liveOn } from '../../src/recording/live-tap';
import { modelStrip, patchModelItem } from '../../src/screens/first-run';
import { ob, renderOnboarding, resetOnboarding } from '../../src/screens/onboarding';
import { onInput } from '../../src/events/forms';
import { deleteNote } from '../../src/events/trash';
import { importAudio } from '../../src/transcript/import';
import { drainQueue, initTranscriptQueue, queuedNotes } from '../../src/transcript/queue';
import { whisperTranscribe } from '../../src/transcript/whisper';
import type { WModelRow, WModelsList } from '../../src/platform/bridge';

/* #56 bản cài không có model whisper: ghi xong khi chưa có model thì ghi chú vào hàng chờ (không lỗi, không mất file),
   tải xong model thì tự chép lời lần lượt; dải model ở Trang chủ và thẻ Lời thoại ở màn chào (#190) mời tải model,
   tiến độ chỉ vá đúng khung của nó. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); } },
}));

const EP = 'http://127.0.0.1:17821/' + 'a'.repeat(32);
const row = (o: Partial<WModelRow> = {}): WModelRow => ({ id: 'small-q5_1', file: 'ggml-small-q5_1.bin', sizeMB: 190, quality: 3, speed: 4, recommended: true, state: 'none', have: 0, total: 0, active: false, ...o });
const list = (ready: boolean, r = row()): WModelsList => ({ models: [r], bundled: null, free: 1e10, dir: '/tmp/models/whisper', ready });
const calls: string[] = [];
let api: any;
function bridgeWith(ready: boolean) {
  api = {
    list: vi.fn(async () => list(ready)),
    download: vi.fn(async () => list(false, row({ state: 'downloading', total: 190e6 }))),
    pause: vi.fn(), cancel: vi.fn(), remove: vi.fn(), use: vi.fn(), onProgress: vi.fn(),
  };
  (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP, log: '/tmp/w.log' }, whisperStart: async () => true, whisperModels: api };
}
function recorded(title = 'Họp nhóm', at = 0) {
  const n: any = blankNote(title);
  const id = 'a-' + Math.random().toString(36).slice(2);
  n.audio = { id, mime: 'audio/webm', size: 10, duration: 4, createdAt: at, channels: 'mic' };
  n.tsource = 'whisper-pending'; n.transcript = []; state.notes.unshift(n); db.set(id, new Blob(['x']));
  return n;
}

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); db.clear(); calls.length = 0;
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null });
  aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = '';
  models.list = null; models.diarize = null;
  class AC { decodeAudioData() { return Promise.resolve({ sampleRate: 16000, numberOfChannels: 1, length: 16000, duration: 1, getChannelData: () => new Float32Array(16000) }); } close() { return Promise.resolve(); } }
  vi.stubGlobal('AudioContext', AC);
  // unstubAllGlobals ở afterEach gỡ cả CSS.escape mà helpers/env đặt (router giữ focus khi render)
  vi.stubGlobal('CSS', { escape: (x: string) => String(x).replace(/["\\]/g, '\\$&') });
  // localStorage của helpers/env cũng bị gỡ: đặt lại để kiểm bản lưu (tawny-v1)
  vi.stubGlobal('localStorage', { getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null), setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear() });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); return url.endsWith('/inference') ? new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'Xin chào cả nhóm.' }] }), { status: 200 }) : new Response('', { status: 404 }); }));
  bridgeWith(false);
});
afterEach(() => { delete (window as any).tawny; vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('chưa có model: ghi chú vào hàng chờ', () => {
  it('Tạo lời thoại: không gọi whisper-server, ghi chú chờ (giữ lựa chọn tóm tắt sau, xoá file sau), hộp mời tải model nên dùng', async () => {
    const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance', drop: true });
    expect(calls).toEqual([]);
    expect(n.whisperQueue).toEqual({ then: 'enhance', drop: true, at: expect.any(Number) });
    expect(n.tsource).toBe('whisper-pending');
    expect(n.audio).toBeTruthy();
    expect(proc.noteId).toBeNull();
    expect(modalTitle()).toBe('No speech model yet');
    expect(document.querySelector('.modal [data-action="wm-get"]')?.textContent).toContain('Download model (~190 MB)');
    // Lưu xuống đĩa: mở lại app vẫn còn hàng chờ
    expect(JSON.parse(mem.get('tawny-v1')!).notes.find((x: any) => x.id === n.id).whisperQueue).toMatchObject({ then: 'enhance', drop: true });
  });

  it('đang tải model: hộp chỉ báo sẽ tự chạy, không mời tải thêm', async () => {
    setList(list(false, row({ state: 'downloading', have: 10e6, total: 190e6 })));
    const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(n.whisperQueue).toBeTruthy();
    expect(document.querySelector('.modal')?.textContent).toContain('A speech model is downloading');
    expect(document.querySelector('.modal [data-action="wm-get"]')).toBeNull();
  });

  it('đã có model: chạy whisper như cũ, không vào hàng chờ', async () => {
    bridgeWith(true);
    const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls).toEqual([EP + '/inference']);
    expect(n.whisperQueue).toBeUndefined();
    expect(n.tsource).toBe('whisper-local');
  });

  it('server tự chạy (không phải whisper-server đóng gói): không vào hàng chờ dù app chưa có model', async () => {
    aiCfg().stt.endpoint = 'http://127.0.0.1:9999';
    const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(calls).toEqual(['http://127.0.0.1:9999/inference']);
    expect(n.whisperQueue).toBeUndefined();
  });

  it('lời thoại trực tiếp không bật khi chưa có model (cả file vào hàng chờ sau khi dừng)', async () => {
    setList(list(false));
    expect(liveOn()).toBe(false);
    setList(list(true));
    expect(liveOn()).toBe(true);
  });
});

describe('model sẵn sàng: chạy hàng chờ', () => {
  it('ghi chú đang chờ vào thùng rác: không chép; Hoàn tác khi đã có model thì chép tiếp (#316)', async () => {
    const n = recorded(); n.whisperQueue = { at: 1 }; deleteNote(n); bridgeWith(true); models.list = list(true); await drainQueue(); expect(calls).toEqual([]);
    document.querySelector<HTMLElement>('#toast-root [data-toast-undo]')!.click(); await vi.waitFor(() => expect(n.tsource).toBe('whisper-local')); expect(calls).toEqual([EP + '/inference']);
  });
  it('tải xong (sự kiện tiến độ với model đang dùng): chép lời lần lượt, cũ trước, bỏ khỏi hàng chờ', async () => {
    const a = recorded('Cũ', 1); const b = recorded('Mới', 2);
    a.whisperQueue = { at: 1 }; b.whisperQueue = { at: 2 };
    initTranscriptQueue();
    await vi.waitFor(() => expect(models.list?.ready).toBe(false));
    expect(calls).toEqual([]);
    setRow(row({ state: 'ready', active: true }));
    await vi.waitFor(() => expect(queuedNotes()).toEqual([]));
    await vi.waitFor(() => expect(b.tsource).toBe('whisper-local'));
    expect(calls).toEqual([EP + '/inference', EP + '/inference']);
    expect(a.tsource).toBe('whisper-local');
    expect(a.transcript[0][1]).toBe('Xin chào cả nhóm.');
  });

  it('người dùng đã đổi sang whisper-server tự chạy: không chạy, không mở hộp, giữ hàng chờ', async () => {
    const n = recorded(); n.whisperQueue = { at: 1 };
    aiCfg().stt.endpoint = 'http://127.0.0.1:9999';
    setList(list(true));
    await drainQueue();
    expect(calls).toEqual([]);
    expect(n.whisperQueue).toBeTruthy();
    expect(modalTitle()).toBeNull();
  });

  it('chưa có model: không chạy, không mở hộp, giữ hàng chờ', async () => {
    const n = recorded(); n.whisperQueue = { at: 1 };
    setList(list(false));
    await drainQueue();
    expect(calls).toEqual([]);
    expect(n.whisperQueue).toBeTruthy();
    expect(modalTitle()).toBeNull();
  });

  it('ghi chú đã mất file ghi âm: bỏ khỏi hàng chờ, không gọi whisper, không báo lỗi lúc mở app', async () => {
    const n = recorded(); n.whisperQueue = { at: 1 }; delete n.audio;
    setList(list(true));
    await drainQueue();
    expect(n.whisperQueue).toBeUndefined();
    expect(calls).toEqual([]);
    expect(document.querySelectorAll('#toast-root .toast')).toHaveLength(0);
  });

  it('đang xử lý ghi chú khác: chờ xong rồi mới chạy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const n = recorded(); n.whisperQueue = { at: 1 };
    proc.noteId = 'khac';
    setList(list(true));
    const p = drainQueue();
    await vi.advanceTimersByTimeAsync(3500);
    expect(calls).toEqual([]);
    proc.noteId = null;
    await vi.advanceTimersByTimeAsync(3500);
    vi.useRealTimers();
    await p;
    // setList đã chạy hàng chờ trước drainQueue() ở trên (initTranscriptQueue của test trước), nên p xong ngay: chờ lượt đang chép
    await vi.waitFor(() => expect(n.tsource).toBe('whisper-local'));
    expect(calls).toEqual([EP + '/inference']);
    expect(n.whisperQueue).toBeUndefined();
  });
});

describe('hàng chờ không ghi đè lời thoại, không làm mất file ghi âm (review #127)', () => {
  // Gán thẳng, không qua setList: test trước đã đăng ký initTranscriptQueue, setList sẽ chạy thêm một lượt hàng chờ song song
  const ready = () => { models.list = list(true); };
  it('người dùng tự chép lời một ghi chú đang chờ rồi sửa dòng: hàng chờ không chép lại, lời thoại giữ nguyên', async () => {
    const n = recorded(); n.whisperQueue = { at: 1, then: 'enhance' };
    bridgeWith(true); ready();
    await whisperTranscribe(n.id, {});
    expect(n.whisperQueue).toBeUndefined();
    n.transcript[0][1] = 'Dòng người dùng đã sửa.';
    await drainQueue();
    expect(calls).toEqual([EP + '/inference']);
    expect(n.transcript[0][1]).toBe('Dòng người dùng đã sửa.');
  });

  it('người dùng đang tự chép lời một ghi chú đang chờ: hàng chờ không chạy song song ghi chú đó', async () => {
    const n = recorded(); n.whisperQueue = { at: 1 };
    let release: (r: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn((url: string) => { calls.push(url); return new Promise<Response>(r => { release = r; }); }));
    ready();
    const manual = whisperTranscribe(n.id, {});
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await drainQueue();
    expect(calls).toHaveLength(1);
    release(new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'Xin chào cả nhóm.' }] }), { status: 200 }));
    await manual;
    expect(n.whisperQueue).toBeUndefined();
  });

  it('ghi chú chờ đã có lời thoại (nhập từ chỗ khác): bỏ khỏi hàng, không gọi whisper', async () => {
    const n = recorded(); n.whisperQueue = { at: 1 };
    n.transcript = [['me', 'Lời thoại có sẵn.', 0]]; n.tsource = 'browser';
    ready();
    await drainQueue();
    expect(calls).toEqual([]);
    expect(n.whisperQueue).toBeUndefined();
    expect(n.transcript[0][1]).toBe('Lời thoại có sẵn.');
  });

  it('chép lời từ hàng chờ lỗi (server 500): ghi chú vẫn chờ, Tự xoá không xoá file; không thử lại liên tục trong phiên', async () => {
    recCfg().keepDays = 7;
    const old = Date.now() - 30 * 864e5;
    const n = recorded('Họp cũ', old);
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    expect(n.whisperQueue).toBeTruthy();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); return new Response('boom', { status: 500 }); }));
    ready();
    await drainQueue();
    expect(calls).toEqual([EP + '/inference']);
    expect(n.whisperQueue).toBeTruthy();
    expect(n.transcript).toEqual([]);
    expect(JSON.parse(mem.get('tawny-v1')!).notes.find((x: any) => x.id === n.id).whisperQueue).toBeTruthy();
    purgeOldAudio();
    expect(n.audio).toBeTruthy();
    await drainQueue();
    expect(calls).toHaveLength(1);
  });

  it('app tắt giữa lúc chép lời từ hàng chờ: cờ chờ vẫn nằm trong bản lưu', async () => {
    const n = recorded();
    await whisperTranscribe(n.id, { confirmed: true, bg: true });
    let release: (r: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn((url: string) => { calls.push(url); return new Promise<Response>(r => { release = r; }); }));
    ready();
    const p = drainQueue();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(JSON.parse(mem.get('tawny-v1')!).notes.find((x: any) => x.id === n.id).whisperQueue).toBeTruthy();
    release(new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'Xin chào cả nhóm.' }] }), { status: 200 }));
    await p;
    expect(n.whisperQueue).toBeUndefined();
    expect(JSON.parse(mem.get('tawny-v1')!).notes.find((x: any) => x.id === n.id).whisperQueue).toBeUndefined();
  });
});

/* #318: đổi ngôn ngữ giao diện kéo theo ngôn ngữ cuộc họp. Ghi chú đang chờ là cuộc họp đã nói xong bằng ngôn ngữ cũ;
   "Chỉ giữ lời thoại" xoá file ghi âm ngay sau khi chép, nên chép sai ngôn ngữ là mất hẳn cuộc họp. */
describe('đổi ngôn ngữ giao diện khi ghi chú còn chờ chép lời', () => {
  let langs: string[];
  const ready = () => { bridgeWith(true); models.list = list(true); };
  /** Ghi cuộc họp tiếng Việt rồi dừng, chọn "Chỉ giữ lời thoại" khi chưa có model */
  async function waiting() {
    const n: any = blankNote('Họp khách'); state.notes.unshift(n);
    beginRec(n, 'real'); if (rec.active) stopRec();
    n.audio = { id: 'a-vi', mime: 'audio/webm', size: 10, duration: 4, createdAt: 1 }; db.set('a-vi', new Blob(['x']));
    await whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true });
    expect(n.whisperQueue).toMatchObject({ drop: true });
    return n;
  }
  const stopRec = () => { clearInterval(rec.timer); Object.assign(rec, { active: false, noteId: null, mode: null }); };
  beforeEach(() => {
    setLocale('vi'); replaceState(blank()); state.settings.onboarded = true; state.settings.autoEnhance = false;
    aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = ''; media.speech = '';
    langs = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, o: any) => { if (o?.body instanceof FormData) langs.push(String(o.body.get('language'))); return new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'Xin chào cả nhóm.' }] }), { status: 200 }); }));
  });
  afterEach(() => { stopRec(); setLocale('en'); });

  it('đổi sang English trong lúc chờ: vẫn chép tiếng Việt, giữ file ghi âm vì ngôn ngữ có thể sai', async () => {
    const n = await waiting();
    changeUiLang('en'); expect(state.settings.language).toBe('en');
    ready(); await drainQueue();
    expect(langs).toEqual(['vi']); expect(n.whisper.lang).toBe('vi'); expect(n.audio).toBeTruthy(); expect(db.has('a-vi')).toBe(true);
  });
  it('đổi sang English rồi đổi lại tiếng Việt: xoá file ghi âm như đã chọn', async () => {
    const n = await waiting(); changeUiLang('en'); changeUiLang('vi');
    ready(); await drainQueue();
    expect(langs).toEqual(['vi']); expect(n.audio).toBeUndefined();
  });
  it('mở lại app khi còn hàng chờ: vẫn chép tiếng Việt', async () => {
    const id = (await waiting()).id; changeUiLang('en');
    replaceState(load()); expect(state.settings.language).toBe('en');
    ready(); await drainQueue();
    expect(langs).toEqual(['vi']); expect(state.notes.find(x => x.id === id)!.tsource).toBe('whisper-local');
  });
  it('đổi lúc đang ghi, bản trước còn chờ rồi ghi thêm bản mới: bản trước vi, bản mới en', async () => {
    const a = await waiting();
    const b: any = blankNote('Đang ghi'); state.notes.unshift(b); beginRec(b, 'real'); changeUiLang('en'); stopRec();
    const c: any = blankNote('Mới'); state.notes.unshift(c); beginRec(c, 'real'); stopRec();
    for (const [n, at] of [[b, 2], [c, 3]] as const) { n.audio = { id: 'a-' + at, mime: 'audio/webm', size: 10, duration: 4, createdAt: at }; db.set('a-' + at, new Blob(['x'])); n.whisperQueue = { at: Date.now() + at }; }
    ready(); await drainQueue();
    expect(langs).toEqual(['vi', 'vi', 'en']); expect(a.transcript).toHaveLength(1);
  });
  it('file ghi âm tải lên khi chưa có model: giữ ngôn ngữ lúc tải lên', async () => {
    vi.stubGlobal('Audio', class { duration = 4; onloadedmetadata: any = null; set src(_v: string) { queueMicrotask(() => this.onloadedmetadata()); } });
    const id = await importAudio(new File(['x'], 'hop.m4a', { type: 'audio/mp4' }), { target: null, batch: true });
    await whisperTranscribe(id!, { confirmed: true, bg: true });
    changeUiLang('en'); ready(); await drainQueue();
    expect(langs).toEqual(['vi']);
  });
  it('tự chọn English cho cuộc họp trong Cài đặt: áp cho cả ghi chú đang chờ, như trước', async () => {
    await waiting(); delete state.settings.languageFollowsUi; state.settings.language = 'en';
    ready(); await drainQueue();
    expect(langs).toEqual(['en']);
  });
});

describe('Tự xoá file ghi âm quá hạn', () => {
  it('không xoá file của ghi chú đang chờ model (bản duy nhất của cuộc họp)', () => {
    recCfg().keepDays = 7;
    const old = Date.now() - 30 * 864e5;
    const waiting = recorded('Chờ', old); waiting.whisperQueue = { at: old };
    const done = recorded('Xong', old); done.tsource = 'whisper-local'; done.transcript = [['me', 'Xong rồi.', 0, 1]];
    purgeOldAudio();
    expect(waiting.audio).toBeTruthy();
    expect(done.audio).toBeUndefined();
  });
});

describe('dải model ở Trang chủ: mời tải model chép lời', () => {
  const card = () => { const d = document.createElement('div'); d.innerHTML = `<p class="other">khác</p>${modelStrip()}`; document.body.append(d); return d; };

  it('chưa có model: có mục tải model nên dùng kèm cỡ; bấm thì nút đổi thành tiến độ; tải xong thì ẩn', () => {
    setList(list(false));
    const d = card();
    const box = d.querySelector<HTMLElement>('#start-model')!;
    expect(box.hidden).toBe(false);
    expect(box.textContent).toContain('Download the recommended one (~190 MB) once.');
    expect(box.querySelector('[data-action="wm-get"]')).not.toBeNull();
    setRow(row({ state: 'downloading', have: 95e6, total: 190e6 }));
    expect(box.textContent).toContain('speech model… 50%');
    expect(box.querySelector('button')).toBeNull();
    setRow(row({ state: 'ready', active: true }));
    expect(box.hidden).toBe(true);
  });

  it('tiến độ chỉ vá khung model: phần còn lại (và chữ đang gõ ở chỗ khác) giữ nguyên node', () => {
    setList(list(false, row({ state: 'downloading', have: 1e6, total: 190e6 })));
    const d = card();
    const input = document.createElement('input'); document.body.append(input); input.value = 'đang gõ dở'; input.focus();
    const steps = d.querySelector('.other'); const status = d.querySelector('#start-model [role="status"]');
    for (let i = 2; i < 6; i++) setRow(row({ state: 'downloading', have: i * 10e6, total: 190e6 }));
    expect(d.querySelector('.other')).toBe(steps);
    expect(d.querySelector('#start-model [role="status"]')).toBe(status);
    expect(status?.textContent).toContain('26%');
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('đang gõ dở');
  });

  it('đã có model, hay bản web: không có mục tải', () => {
    setList(list(true));
    expect(card().querySelector<HTMLElement>('#start-model')!.hidden).toBe(true);
    delete (window as any).tawny;
    setList(list(false));
    expect(card().querySelector('#start-model')).toBeNull();
    expect(() => patchModelItem()).not.toThrow();
  });
});

describe('màn chào (#190): thẻ Lời thoại tự dò model chép lời', () => {
  beforeEach(() => { state.settings.onboarded = false; resetOnboarding(); });
  const stt = () => document.querySelector<HTMLElement>('#ob-stt')!;

  it('chưa có model: thẻ báo cần model kèm cỡ và nút Tải về; tải xong thì báo sẵn sàng. Nút Bắt đầu không bị khoá', () => {
    setList(list(false));
    renderOnboarding();
    expect(stt().textContent).toContain('Needs the transcription model (~190 MB), downloaded once.');
    expect(stt().querySelector('[data-action="wm-get"]')).not.toBeNull();
    expect(document.querySelector('[data-action="ob-finish"]')!.hasAttribute('aria-disabled')).toBe(false);
    setRow(row({ state: 'downloading', have: 95e6, total: 190e6 }));
    expect(stt().textContent).toContain('Downloading the English speech model… 50%');
    setRow(row({ state: 'ready', active: true }));
    expect(stt().textContent).toContain('whisper.cpp, ready.'); // #222: không nói "on this computer"
    expect(stt().querySelector('.ob-stat-icon.is-ok')).not.toBeNull();
  });

  it('tiến độ tải vá thẻ tại chỗ: ô tên đang gõ giữ chữ, giữ focus, giữ node', () => {
    setList(list(false, row({ state: 'downloading', have: 1e6, total: 190e6 })));
    renderOnboarding();
    const name = document.querySelector<HTMLInputElement>('#ob-name')!;
    name.value = 'Lan Anh'; onInput({ target: name }); name.focus();
    for (let i = 2; i < 6; i++) setRow(row({ state: 'downloading', have: i * 10e6, total: 190e6 }));
    expect(document.querySelector('#ob-name')).toBe(name);
    expect(name.value).toBe('Lan Anh'); expect(ob.name).toBe('Lan Anh');
    expect(document.activeElement).toBe(name);
    expect(stt().textContent).toContain('26%');
  });
});
