import { mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/* Thư mục nhập tự động (#157), phía renderer: cầu nối inbox giả cấp file; whisper-server giả trả lời qua fetch.
   Nhập chạy nền: không đổi màn, không mở hộp thoại; chỉ báo done khi ghi chú và âm thanh đã lưu. */
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => true, desktopOs: () => 'darwin' }));
const db = vi.hoisted(() => ({ map: new Map<string, Blob>(), put: null as null | (() => Promise<void>) }));
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.map.set(id, b); }, putDurable: async (id: string, b: Blob) => { await db.put?.(); db.map.set(id, b); }, get: async (id: string) => db.map.get(id), del: async (id: string) => { db.map.delete(id); } },
}));

import { ollamaStream, sumJSON } from './helpers/llm';
import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { saved } from '../../src/data/save';
import { fresh, storeIssue } from '../../src/data/store';
import { models, setList } from '../../src/desktop/model-status';
import type { InboxFile, InboxState, WModelsList } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { stopNoteFiles, useNoteFiles } from '../../src/data/notes-store';
import { closeModal, openModal } from '../../src/overlays/modal';
import { HOLD_MS, inbox, initInbox, pumpInbox } from '../../src/recording/inbox';
import { installEvents } from '../../src/events';
import { blankNote } from '../../src/data/query';
import { render } from '../../src/router';
import { renderSettings } from '../../src/screens/settings';
import { drainQueue, INBOX_TRIES } from '../../src/transcript/queue';

const EP = 'http://127.0.0.1:17821/' + 'a'.repeat(32);
const list = (ready: boolean): WModelsList => ({ models: [], bundled: null, free: 1e10, dir: '/tmp/m', ready });
const REC = new Date(2026, 10, 3, 8, 5).getTime();
const tick = () => new Promise(r => setTimeout(r, 0));
const until = async (f: () => unknown) => { for (let i = 0; i < 500 && !f(); i++) await tick(); expect(f()).toBeTruthy(); };

let queue: (InboxFile | { kind: 'dup'; name: string })[] = []; let log: string[] = []; let calls: string[] = [];
let sound: (name: string) => number | null = () => 60; let segments: any[] = []; let status = 200; let api: any; let onChange: (s: InboxState) => void = () => {};
const file = (name: string, o: Partial<InboxFile> = {}): InboxFile => ({ kind: 'file', id: 'id-' + name, name, size: 4, hash: 'h'.repeat(20) + name, recordedAt: REC, ...o });
const mine = () => state.notes.filter(n => n.inbox);

beforeEach(() => {
  mem.clear(); mountApp(); db.map.clear(); db.put = null; queue = []; log = []; calls = []; sound = () => 60; status = 200;
  segments = [{ start: 0, end: 2, text: ' Chốt phương án hai, Minh gửi báo giá trước thứ Sáu.' }];
  replaceState(fresh()); state.settings.onboarded = true; storeIssue.kind = ''; Object.assign(rec, { active: false, noteId: null });
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null }); history.replaceState(null, '', '#/notes'); ui.noteTab = 'mine';
  api = {
    next: vi.fn(async () => { const f = queue.shift() || null; if (f && f.kind === 'file') log.push('next ' + f.name); return f; }),
    read: vi.fn(async (_id: string, a: number, b: number) => new Uint8Array(b - a)),
    done: vi.fn(async (id: string) => { const n = mine().find(x => id === 'id-' + (x.audio as any).name); log.push(`done ${id} âm thanh:${!!n && db.map.has(n.audio!.id)} kho:${!!n && (mem.get('tawny-v1') || '').includes(n.id)}`); return true; }),
    fail: vi.fn(async () => true), release: vi.fn(async () => true),
    state: vi.fn(async () => ({ dir: '', status: 'off', ready: 0, downloading: 0, bad: [], icloud: true })), onChange: (cb: any) => { onChange = cb; },
  };
  (window as any).tawny = { platform: 'darwin', inbox: api, whisper: { endpoint: EP, log: '' }, whisperStart: async () => true, whisperModels: { list: async () => list(true), onProgress() {} } };
  aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = ''; models.list = null; setList(list(true)); inbox.state = null;
  vi.stubGlobal('Audio', class { onloadedmetadata: any; onerror: any; duration = 0; set src(_: string) { const d = sound(current); setTimeout(() => { if (d === null) this.onerror(); else { this.duration = d; this.onloadedmetadata(); } }); } });
  let current = ''; const read = api.read; api.read = vi.fn(async (id: string, a: number, b: number) => { current = id.slice(3); return read(id, a, b); });
  vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: 16000, numberOfChannels: 1, length: 16000, duration: 1, getChannelData: () => new Float32Array(16000) }); } close() { return Promise.resolve(); } });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => { calls.push(url); return new Response(JSON.stringify({ language: 'vi', segments }), { status }); }));
});
afterEach(() => { vi.useRealTimers(); stopNoteFiles(); closeModal(true); Object.assign(rec, { active: false, noteId: null }); });

describe('nhập', () => {
  it('một ghi chú, đúng ngày giờ ghi và tên file; lưu xong mới báo done; chép lời và tóm tắt chạy nền, không đổi màn, không hộp thoại', async () => {
    queue = [file('Họp khách.m4a')];
    await pumpInbox(); await until(() => mine()[0]?.enhanced);
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({ title: 'Họp khách', date: '2026-11-03', start: '08:05', tsource: 'whisper-local', audio: { duration: 60, imported: true, name: 'Họp khách.m4a' } });
    expect(log).toEqual(['next Họp khách.m4a', 'done id-Họp khách.m4a âm thanh:true kho:true']);
    expect(mine()[0].whisperQueue).toBeUndefined();
    expect(location.hash).toBe('#/notes'); expect(modalTitle()).toBeNull(); expect(ui.noteTab).toBe('mine');
  });
  it('tắt tự tóm tắt: chỉ chép lời', async () => {
    state.settings.autoEnhance = false; queue = [file('a.m4a')];
    await pumpInbox(); await until(() => mine()[0]?.transcript.length); await tick();
    expect(mine()[0].enhanced).toBeNull();
  });
  it('nhiều file: lần lượt từng file, mỗi file một ghi chú', async () => {
    queue = [file('a.m4a'), file('b.m4a')];
    await pumpInbox(); await until(() => mine().length === 2 && mine().every(n => n.enhanced));
    expect(log.map(x => x.split(' ').slice(0, 2).join(' '))).toEqual(['next a.m4a', 'done id-a.m4a', 'next b.m4a', 'done id-b.m4a']);
    expect(calls).toHaveLength(2); expect(modalTitle()).toBeNull();
  });
  it('ghi chú đã mang hash này (app thoát trước khi chuyển file): không tạo thêm, báo done', async () => {
    queue = [file('a.m4a')]; await pumpInbox(); queue = [file('a.m4a')]; await pumpInbox();
    expect(mine()).toHaveLength(1); expect(api.done).toHaveBeenCalledTimes(2);
  });
  it('file đã nhập trước đó: chỉ báo, không ghi chú', async () => {
    queue = [{ kind: 'dup', name: 'a.m4a' }]; await pumpInbox();
    expect(mine()).toHaveLength(0); expect(toasts().join()).toContain('a.m4a');
  });
  it('chưa có model: ghi chú vào hàng chờ, không hộp thoại; có model thì tự chép', async () => {
    (window as any).tawny.whisperModels.list = async () => list(false); setList(list(false));
    queue = [file('a.m4a')]; await pumpInbox();
    expect(mine()[0].whisperQueue).toMatchObject({ then: 'enhance' }); expect(mine()[0].recLang).toBe(state.settings.language); expect(calls).toEqual([]); expect(modalTitle()).toBeNull();
    (window as any).tawny.whisperModels.list = async () => list(true); setList(list(true)); void drainQueue(); await until(() => mine()[0].tsource === 'whisper-local');
  });
});

describe('chờ và chặn', () => {
  it('đang ghi âm: không hỏi file; dừng ghi thì nhập', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rec.active = true; queue = [file('a.m4a')]; const p = pumpInbox();
    await vi.advanceTimersByTimeAsync(HOLD_MS * 3); expect(api.next).not.toHaveBeenCalled();
    rec.active = false; await vi.advanceTimersByTimeAsync(HOLD_MS + 50); await p; expect(mine()).toHaveLength(1);
  });
  it('bắt đầu ghi khi file đã vào hàng chờ chép: chờ dừng ghi; ghi chú #56 không đổi cách chạy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setList(list(false)); (window as any).tawny.whisperModels.list = async () => list(false); queue = [file('a.m4a')];
    const p = pumpInbox(); await vi.advanceTimersByTimeAsync(50); await p;
    rec.active = true; setList(list(true)); const d = drainQueue();
    await vi.advanceTimersByTimeAsync(9000); expect(calls).toEqual([]);
    rec.active = false; await vi.advanceTimersByTimeAsync(4000); await d; expect(calls).toHaveLength(1);
  });
  it('chưa qua màn chào, hay kho đang mở bằng dữ liệu dự phòng: không nhập', async () => {
    queue = [file('a.m4a')]; state.settings.onboarded = false; await pumpInbox();
    state.settings.onboarded = true; storeIssue.kind = 'backup'; await pumpInbox();
    expect(api.next).not.toHaveBeenCalled();
  });
  it('Xoá toàn bộ giữa lúc lưu âm thanh: không thêm ghi chú vào kho mới, không để lại âm thanh, không báo done', async () => {
    db.put = async () => { replaceState(fresh()); state.settings.onboarded = true; };
    queue = [file('a.m4a')]; await pumpInbox();
    expect(mine()).toHaveLength(0); expect(db.map.size).toBe(0); expect(api.done).not.toHaveBeenCalled(); expect(api.release).toHaveBeenCalled();
  });
});

describe('lỗi', () => {
  it('file hỏng, không có tiếng, quá lớn: báo fail kèm lý do, không ghi chú; file sau vẫn nhập', async () => {
    sound = n => (n.startsWith('hỏng') ? null : 60);
    queue = [file('hỏng.m4a'), file('to.m4a', { size: 5e9, hash: '' }), file('ok.m4a')]; await pumpInbox();
    expect(api.fail.mock.calls).toEqual([['id-hỏng.m4a', 'corrupt'], ['id-to.m4a', 'too-big']]);
    expect(api.read.mock.calls.map((c: any[]) => c[0])).not.toContain('id-to.m4a');
    expect(mine().map(n => n.title)).toEqual(['ok']); expect(modalTitle()).toBeNull();
  });
  it('trình duyệt không đọc được mà tawny-helper đọc được (m4a Lossless): vẫn nhập; helper báo không có tiếng thì no-audio', async () => {
    sound = () => null; let res: any = { ok: true, samples: 16000 * 90, channels: 1 };
    (window as any).tawny.decode = { available: true, begin: async () => 'j', write: async () => true, run: async () => res, read: async () => new Uint8Array(2), end: async () => true };
    queue = [file('a.m4a')]; await pumpInbox(); expect(mine()[0].audio!.duration).toBe(90);
    res = { ok: false, kind: 'error' }; queue = [file('c.m4a')]; await pumpInbox(); expect(api.fail).toHaveBeenCalledWith('id-c.m4a', 'corrupt'); expect(api.release).not.toHaveBeenCalled();
    res = { ok: false, kind: 'unsupported' }; queue = [file('d.m4a')]; await pumpInbox(); expect(api.fail).toHaveBeenCalledWith('id-d.m4a', 'corrupt');
    res = { ok: false, kind: 'no-audio' }; queue = [file('b.m4a')]; await pumpInbox(); expect(api.fail).toHaveBeenCalledWith('id-b.m4a', 'no-audio');
  });
  it('chép file sang tawny-helper lỗi (đĩa đầy): trả file lại để thử sau, không báo file hỏng', async () => {
    sound = () => null;
    (window as any).tawny.decode = { available: true, begin: async () => 'j', write: async () => { throw new Error('ENOSPC'); }, run: async () => ({ ok: false, kind: 'error' }), read: async () => new Uint8Array(2), end: async () => true };
    queue = [file('c.m4a')]; await pumpInbox(); expect(api.fail).not.toHaveBeenCalled(); expect(api.release).toHaveBeenCalledWith('id-c.m4a');
  });
  it('lưu âm thanh lỗi: không ghi chú, trả file lại, báo một lần', async () => {
    db.put = async () => { throw new Error('đầy'); };
    queue = [file('đầy.m4a')]; await pumpInbox(); queue = [file('đầy.m4a')]; await pumpInbox();
    expect(mine()).toHaveLength(0); expect(api.done).not.toHaveBeenCalled(); expect(api.release).toHaveBeenCalledTimes(2);
    expect(toasts().filter(x => x.includes('đầy.m4a'))).toHaveLength(1);
  });
  it('lưu ghi chú lỗi: không báo done; lần sau lưu được thì done, vẫn một ghi chú', async () => {
    const set = localStorage.setItem; (localStorage as any).setItem = () => { throw new Error('quota'); };
    queue = [file('a.m4a')]; await pumpInbox(); (localStorage as any).setItem = set;
    expect(api.done).not.toHaveBeenCalled(); expect(api.release).toHaveBeenCalled();
    queue = [file('a.m4a')]; await pumpInbox(); expect(mine()).toHaveLength(1); expect(api.done).toHaveBeenCalledTimes(1);
  });
  it('kho dạng file: lô ghi chú không xuống được đĩa thì không báo done; ghi được thì done', async () => {
    let ok = false; (window as any).tawny.notes = { write: async () => ok, writeSync: () => ok }; useNoteFiles(state.notes);
    queue = [file('a.m4a')]; await pumpInbox(); expect(api.done).not.toHaveBeenCalled(); expect(api.release).toHaveBeenCalled();
    ok = true; queue = [file('a.m4a')]; await pumpInbox(); expect(api.done).toHaveBeenCalledTimes(1); expect(mine()).toHaveLength(1);
  });
  it('kho dạng file: chỗ khác cũng đang chờ lưu khi lô hỏng: cả hai đều biết là hỏng, không báo done', async () => {
    // Một cổng chung: lần ghi bắt đầu sau khi mở cổng cũng kết thúc (máy chậm gộp lô khác nhịp)
    let end = () => {}; const gate = new Promise<void>(r => { end = r; }); (window as any).tawny.notes = { write: async () => { await gate; return false; }, writeSync: () => false }; useNoteFiles(state.notes);
    queue = [file('a.m4a')]; const p = pumpInbox(); await until(() => mine().length); const other = saved(); await tick(); end();
    expect(await other).toBe(false); await until(() => api.release.mock.calls.length || api.done.mock.calls.length);
    expect(api.done).not.toHaveBeenCalled(); await p;
  });
  it.each([true, false])('whisper-server tự chạy, tự tóm tắt %s: vẫn chép lời, không hỏi đổi cách chép', async auto => {
    aiCfg().stt.endpoint = 'http://127.0.0.1:9999'; state.settings.autoEnhance = auto; queue = [file('a.m4a')];
    await pumpInbox(); await until(() => mine()[0]?.transcript.length && !proc.noteId); await tick();
    expect(calls).toEqual(['http://127.0.0.1:9999/inference']); expect(!!mine()[0].enhanced).toBe(auto); expect(modalTitle()).toBeNull();
  });
  it.each([['chép lời', 500, 'ollama'], ['tóm tắt', 200, 'ollama']])('%s lỗi khi người dùng đang mở một hộp thoại: hộp đó giữ nguyên', async (_n, code, provider) => {
    status = code; Object.assign(aiCfg().llm, { provider, model: 'qwen', endpoint: 'http://localhost:11434' });
    const f = globalThis.fetch; vi.stubGlobal('fetch', vi.fn((u: string, i: any) => (u.includes('11434') ? Promise.reject(new TypeError('net')) : f(u, i))));
    openModal({ title: 'Đang gõ', body: '<input id="dang-go" value="dở">', foot: '' }); queue = [file('a.m4a')];
    await pumpInbox(); await until(() => toasts().some(x => x.includes(' · a'))); await tick();
    expect(modalTitle()).toBe('Đang gõ'); expect(document.querySelector<HTMLInputElement>('#dang-go')!.value).toBe('dở');
  });
  it('whisper-server tự chạy báo lỗi: toast, không hộp thoại; mỗi lần mở app thử một lần, tối đa INBOX_TRIES', async () => {
    aiCfg().stt.endpoint = 'http://127.0.0.1:9999'; status = 500; queue = [file('a.m4a')];
    await pumpInbox(); await until(() => calls.length === 1 && !proc.noteId); await drainQueue();
    expect(calls).toHaveLength(1); expect(modalTitle()).toBeNull(); expect(mine()[0].whisperQueue!.tries).toBe(1);
    // Ghi chú đã hết lượt: phiên mới (id khác nên chưa thử trong phiên) không chạy nữa
    Object.assign(mine()[0], { id: 'n-moi' }); mine()[0].whisperQueue!.tries = INBOX_TRIES; await drainQueue(); expect(calls).toHaveLength(1);
    mine()[0].whisperQueue!.tries = INBOX_TRIES - 1; await drainQueue(); expect(calls).toHaveLength(2);
  });
  it('tóm tắt bằng model AI xong trong lúc đang gõ ở tab Ghi chú của tôi: tab giữ nguyên', async () => {
    Object.assign(aiCfg().llm, { provider: 'ollama', model: 'qwen', endpoint: 'http://localhost:11434' });
    const f = globalThis.fetch; vi.stubGlobal('fetch', vi.fn(async (u: string, i: any) => (u.includes('11434') ? ollamaStream(sumJSON()) : f(u, i))));
    queue = [file('a.m4a')]; await pumpInbox(); await until(() => mine()[0]?.enhanced); await tick();
    expect(mine()[0].versions!.at(-1)).toMatchObject({ provider: 'ollama' }); expect(ui.noteTab).toBe('mine'); expect(modalTitle()).toBeNull();
  });
  it('không có lời nói: bỏ khỏi hàng chờ, không chép lại mỗi lần mở app', async () => {
    segments = []; queue = [file('a.m4a')]; await pumpInbox(); await until(() => mine()[0]?.noSpeech); await tick();
    expect(mine()[0].whisperQueue).toBeUndefined(); expect(modalTitle()).toBeNull();
  });
  it('model trên mạng, dữ liệu cũ còn privacy.localOnly: true: tự tóm tắt gửi tới nhà cung cấp, không hộp thoại (#275)', async () => {
    const chat = vi.fn(async () => ({ ok: false, error: 'quota', kind: 'quota' })); (window as any).tawny.ai = { chat };
    (state.settings as any).privacy = { cloudSpeech: 'ask', persistAsked: false, localOnly: true }; Object.assign(aiCfg().llm, { provider: 'openai', model: 'gpt-x' }); queue = [file('a.m4a')];
    await pumpInbox(); await until(() => mine()[0]?.transcript.length && !proc.noteId); await tick();
    expect(chat).toHaveBeenCalledTimes(1); expect(modalTitle()).toBeNull();
  });
});

describe('Cài đặt', () => {
  const rowText = () => { const d = document.createElement('div'); d.innerHTML = renderSettings(); return d.querySelector('[data-inbox]'); };
  const st = (o: Partial<InboxState>): InboxState => ({ dir: '/Users/x/Inbox', status: 'ok', ready: 0, downloading: 0, bad: [], icloud: true, ...o });
  it('bản web (không có cầu nối): không có dòng này', () => { (window as any).tawny = undefined; expect(rowText()).toBeNull(); });
  it('tắt: gợi ý iCloud Drive chỉ khi máy có', () => {
    inbox.state = st({ dir: '', status: 'off' }); expect(rowText()!.querySelector('[data-action="inbox-icloud"]')).not.toBeNull();
    inbox.state = st({ dir: '', status: 'off', icloud: false }); expect(rowText()!.querySelector('[data-action="inbox-icloud"]')).toBeNull(); expect(rowText()!.querySelector('[data-action="inbox-pick"]')).not.toBeNull();
  });
  it('mất thư mục, thiếu quyền, file lỗi: nói rõ cách sửa; tên file được escape', () => {
    inbox.state = st({ status: 'missing' }); expect(rowText()!.textContent).toContain('Choose it again');
    inbox.state = st({ status: 'denied' }); expect(rowText()!.textContent).toContain('Files and Folders');
    inbox.state = st({ bad: [{ name: '<img src=x>.m4a', kind: 'corrupt' }], downloading: 2 });
    expect(rowText()!.querySelector('img')).toBeNull(); expect(rowText()!.textContent).toContain('<img src=x>.m4a'); expect(rowText()!.textContent).toContain('2 files');
  });
  it('tiến trình chính báo có file: bắt đầu nhập', async () => {
    initInbox(); await tick(); queue = [file('a.m4a')]; onChange(st({ ready: 1 })); await until(() => mine().length === 1);
  });
});

/* Review PR #268: nhập nền vẽ lại màn đang mở. Ô đã gõ mà focus ở chỗ khác phải giữ chữ; ô đã gửi hay đã lưu thì trống hoặc theo giá trị đã lưu. */
describe('chữ đang gõ dở khi nhập nền vẽ lại màn', () => {
  const st = (o: Partial<InboxState>): InboxState => ({ dir: '/Users/x/Inbox', status: 'ok', ready: 0, downloading: 0, bad: [], icloud: true, ...o });
  const $ = (sel: string) => { const el = document.querySelector<any>(sel); expect(el, sel).toBeTruthy(); return el; };
  const open = (hash: string) => { history.replaceState(null, '', hash); render(); };
  const type = (sel: string, v: string) => { const el = $(sel); el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); (document.activeElement as HTMLElement)?.blur?.(); expect(document.activeElement).not.toBe(el); };
  // jsdom không có form.<tên ô>, không chuyển focus khi click()
  const named = (sel: string) => { const f = $(sel); for (const el of f.elements) if (el.name) Object.defineProperty(f, el.name, { value: el, configurable: true }); return f; };
  const press = (sel: string) => { (document.activeElement as HTMLElement)?.blur?.(); $(sel).click(); };
  const submit = (sel: string) => named(sel).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  /** Nhập một file thật, chờ chép lời và tóm tắt xong: đi qua mọi render() nền */
  const run = async () => { const was = mine().length; queue = [file(`nen${was}.m4a`)]; await pumpInbox(); await until(() => mine().length === was + 1 && mine().every(n => n.enhanced) && !proc.noteId); await tick(); };
  beforeAll(() => { installEvents(); });
  beforeEach(() => { setList(list(true)); (window as any).tawny.ai = {}; ui.aiDraft = {}; ui.chatOpen = false; });
  const openai = () => { ui.aiDraft = { llm: 'openai' }; open('#/settings/ai'); };

  it.each([
    ['tên', '#/settings', '#acc-name'], ['câu xin phép ghi âm', '#/settings', '#consent-text'],
    ['địa chỉ server', '#/settings/ai', '#ai-llm-endpoint'], ['địa chỉ whisper', '#/settings/ai', '#ai-stt-endpoint'], ['prompt', '#/settings/ai', '#ai-llm-prompt'], ['từ vựng', '#/settings/ai', '#vocab-text'],
    ['câu hỏi', '#/ask', '#ask-input'],
  ])('%s: giữ chữ', async (_n, hash, sel) => {
    open(hash); type(sel, 'chữ đang gõ'); const node = $(sel); await run();
    expect($(sel).value).toBe('chữ đang gõ'); expect($(sel)).toBe(node);
  });
  it('API key: giữ key đang dán, vẫn là ô password; đổi nhà cung cấp thì key không sang ô của nhà cung cấp khác', async () => {
    openai(); type('#ai-llm-key', 'sk-test'); await run(); expect($('#ai-llm-key').value).toBe('sk-test'); expect($('#ai-llm-key').type).toBe('password');
    press('[data-action="ai-provider"][data-slot="llm"][data-value="anthropic"]'); if (modalTitle()) press('#modal-root [data-action="confirm-ok"]'); expect($('[data-form="ai"][data-slot="llm"]').dataset.provider).toBe('anthropic'); expect($('#ai-llm-key').value).toBe('');
  });
  it('API key khi chưa có model chép lời (chỉ bước nhập vẽ lại)', async () => {
    setList(list(false)); (window as any).tawny.whisperModels.list = async () => list(false);
    openai(); type('#ai-llm-key', 'sk-test'); queue = [file('a.m4a')]; await pumpInbox(); expect(mine()).toHaveLength(1); expect($('#ai-llm-key').value).toBe('sk-test');
  });
  it.each(['#acc-name', '#consent-text'])('trạng thái thư mục đổi (iCloud đang tải) ở Cài đặt: %s giữ chữ', async sel => {
    initInbox(); await tick(); inbox.state = st({}); open('#/settings'); type(sel, 'chữ đang gõ'); onChange(st({ downloading: 1 }));
    expect($('[data-inbox]').textContent).toContain('1 file'); expect($(sel).value).toBe('chữ đang gõ');
  });
  it('hỏi trong ghi chú: giữ câu đang gõ', async () => {
    const n = blankNote('A'); n.transcript = [['a', 'Xin chào', 0]] as any; state.notes.unshift(n); ui.chatOpen = true; open('#/note/' + n.id);
    type('#chat-input', 'câu đang gõ'); await run(); expect($('#chat-input').value).toBe('câu đang gõ');
  });

  it('tên, câu xin phép: lưu xong gõ tiếp vẫn giữ; xoá trắng câu xin phép rồi Lưu thì về câu mặc định', async () => {
    open('#/settings'); const base = $('#consent-text').value; type('#acc-name', '  Minh '); submit('[data-form="account"]'); await new Promise(r => setTimeout(r, 650)); expect(state.settings.name).toBe('Minh'); expect($('#acc-name').value).toBe('Minh');
    type('#acc-name', 'Minh Anh'); type('#consent-text', 'Câu A'); $('[data-action="consent-save"]').click(); type('#consent-text', 'Câu A dài hơn'); await run();
    expect($('#acc-name').value).toBe('Minh Anh'); expect($('#consent-text').value).toBe('Câu A dài hơn');
    $('[data-action="consent-reset"]').click(); render(); expect($('#consent-text').value).toBe(base);
    type('#consent-text', ' '); $('[data-action="consent-save"]').click(); expect($('#consent-text').value).toBe(base); render(); expect($('#consent-text').value).toBe(base);
  });
  it('Model AI: lưu xong thì ô theo giá trị đã lưu; prompt xoá trắng về mặc định; từ vựng bỏ dòng trống', async () => {
    Object.assign(aiCfg().llm, { provider: 'ollama', model: 'qwen', endpoint: '' }); aiCfg().profiles.ollama = { ...aiCfg().profiles.ollama, model: 'qwen', endpoint: 'http://localhost:11434' }; aiCfg().pstatus.ollama = { ok: true, models: ['qwen'] } as any;
    open('#/settings/ai'); const base = $('#ai-llm-prompt').value; type('#ai-llm-endpoint', ' http://localhost:9 '); type('#ai-llm-prompt', ' '); submit('[data-form="ai"][data-slot="llm"]');
    expect($('#ai-llm-endpoint').value).toBe('http://localhost:9'); expect($('#ai-llm-prompt').value).toBe(base);
    type('#ai-llm-endpoint', ' http://localhost:9 '); submit('[data-form="ai"][data-slot="llm"]'); expect($('#ai-llm-endpoint').value).toBe('http://localhost:9');
    type('#vocab-text', '\n \n'); $('[data-action="vocab-save"]').click(); expect($('#vocab-text').value).toBe('');
  });
  it('Xoá key đã lưu: ô key trống, kể cả khi đang gõ dở key khác', () => {
    aiCfg().profiles.openai = { ...aiCfg().profiles.openai, key: 'sk-cu' } as any; openai(); type('#ai-llm-key', 'sk-do');
    press('[data-action="ai-key-remove"][data-slot="llm"]'); press('#modal-root [data-action="confirm-ok"]'); expect($('#ai-llm-key').value).toBe('');
  });
  it('API key: bấm Kết nối thì ô trống, dù kết nối lỗi hay được; key đã gửi đi đúng', async () => {
    let sentKey: string | undefined; let res: any = { ok: false, kind: 'key', error: 'sai' }; (window as any).tawny.ai = { connect: async (_p: string, k?: string) => { sentKey = k; return res; }, models: async () => res };
    openai(); type('#ai-llm-key', 'sk-test'); named('[data-form="ai"][data-slot="llm"]'); press('[data-action="ai-test"][data-slot="llm"]'); await until(() => $('[data-action="ai-test"][data-slot="llm"]').getAttribute('aria-busy') !== 'true'); expect(sentKey).toBe('sk-test'); expect($('#ai-llm-key').value).toBe('');
    type('#ai-llm-key', 'sk-2'); res = { ok: true, models: ['gpt-x'], stored: true, hint: '…test' }; named('[data-form="ai"][data-slot="llm"]'); press('[data-action="ai-test"][data-slot="llm"]'); await until(() => aiCfg().pstatus.openai?.ok); await tick(); expect(sentKey).toBe('sk-2'); expect($('#ai-llm-key').value).toBe(''); await run(); expect($('#ai-llm-key').value).toBe('');
  });
  it('Hỏi: gửi xong ô trống, kể cả sau khi vẽ lại', async () => {
    const n = blankNote('A'); n.transcript = [['a', 'Xin chào', 0]] as any; state.notes.unshift(n); Object.assign(aiCfg().llm, { provider: 'ollama', model: 'qwen', endpoint: 'http://localhost:11434' });
    const f = globalThis.fetch; vi.stubGlobal('fetch', vi.fn(async (u: string, i: any) => (u.includes('11434') ? ollamaStream(sumJSON()) : f(u, i))));
    open('#/ask'); type('#ask-input', 'Ai làm gì?'); submit('[data-form="ask"]'); expect($('#ask-input').value).toBe(''); await run(); expect($('#ask-input').value).toBe('');
    ui.chatOpen = true; open('#/note/' + n.id); type('#chat-input', 'Ai làm gì?'); submit('[data-form="chat"]'); expect($('#chat-input').value).toBe(''); await run(); expect($('#chat-input').value).toBe('');
  });
  it('tìm ghi chú: Xoá lọc thì ô tìm trống; nhãn: thêm xong ô trống để thêm tiếp', async () => {
    open('#/notes'); type('#notes-search', 'khongco'); await new Promise(r => setTimeout(r, 400)); expect(ui.searchQuery).toBe('khongco'); press('[data-action="notes-clear"]'); expect($('#notes-search').value).toBe('');
    const n = blankNote('A'); state.notes.unshift(n); open('#/note/' + n.id); $('[data-action="add-tag"]').click(); const i = $('#tag-edit-input'); i.value = 'khách'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(n.tags).toEqual(['khách']); expect($('#tag-edit-input').value).toBe('');
  });
  it('hộp thoại: cùng hộp vẽ lại thì giữ chữ, sang hộp khác thì không', () => {
    const o = (title: string) => openModal({ title, body: '<input id="m" name="m">' }); o('A'); type('#m', 'dở'); o('A'); expect($('#m').value).toBe('dở'); o('B'); expect($('#m').value).toBe('');
  });
});
