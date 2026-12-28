import { freezeTime, mem, modalTitle, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { changeUiLang } from '../../src/core/locale';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { models, setList, setRow } from '../../src/desktop/model-status';
import { onClick, wipeAll } from '../../src/events/click';
import { onChange, onInput } from '../../src/events/forms';
import { setLocale } from '../../src/i18n';
import type { WModelRow, WModelsList } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { render } from '../../src/router';
import { modelsTableHtml } from '../../src/desktop/whisper-models';
import { modelStrip } from '../../src/screens/first-run';
import { renderOnboarding, resetOnboarding } from '../../src/screens/onboarding';
import { closeMenu } from '../../src/overlays/menu';
import { noteMenu } from '../../src/screens/editor';
import { statusBadge } from '../../src/shell/widgets';
import { drainQueue } from '../../src/transcript/queue';
import { waitState } from '../../src/transcript/wait';
import { whisperCancel, whisperTranscribe } from '../../src/transcript/whisper';

/* #321 ghi chú có bản ghi chờ model chép lời báo tiến độ tải ngay trong ghi chú; màn chào tự tải model và hỏi ngôn ngữ cuộc họp. */
const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async (id: string, b: Blob) => { db.set(id, b); }, get: async (id: string) => db.get(id), del: async (id: string) => { db.delete(id); }, clear: async () => { db.clear(); }, forget: () => {} },
}));
const EP = 'http://127.0.0.1:17821/' + 'a'.repeat(32);
const row = (o: Partial<WModelRow> = {}): WModelRow => ({ id: 'small-q5_1', file: 'ggml-small-q5_1.bin', sizeMB: 190, quality: 3, speed: 4, recommended: true, state: 'none', have: 0, total: 0, active: false, ...o });
const list = (ready: boolean, r = row()): WModelsList => ({ models: [r], bundled: null, free: 1e10, dir: '/tmp/m', ready });
const going = (have: number) => row({ state: 'downloading', have, total: 190e6 });
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s);
const text = (s: string) => ($(s)?.textContent || '').replace(/\s+/g, ' ').trim();
const w = (k: string) => $(`[data-wait] [data-w="${k}"]`)!;
let api: any; let status = 200; let gate: Promise<void> | null = null;

function recorded(title = 'Họp nhóm', q: any = { then: 'enhance', at: 1 }) {
  const n: any = blankNote(title); n.raw = '';
  n.audio = { id: 'a-' + n.id, mime: 'audio/webm', size: 10, duration: 45, createdAt: 1, channels: 'mic' };
  n.tsource = 'whisper-pending'; n.transcript = []; if (q) n.whisperQueue = q;
  state.notes.unshift(n); db.set(n.audio.id, new Blob(['x'])); return n;
}
const open = (n: any) => { location.hash = '#/note/' + n.id; render(); };

beforeEach(() => {
  freezeTime(); mem.clear(); mountApp(); db.clear(); status = 200; gate = null; setLocale('en');
  replaceState(fresh()); state.settings.onboarded = true;
  Object.assign(proc, { noteId: null, stage: '', detail: '', ctrl: null });
  aiCfg().stt.provider = 'local-stt'; aiCfg().stt.endpoint = '';
  models.list = null;
  vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: 16000, numberOfChannels: 1, length: 16000, duration: 1, getChannelData: () => new Float32Array(16000) }); } close() { return Promise.resolve(); } });
  vi.stubGlobal('CSS', { escape: (x: string) => String(x).replace(/["\\]/g, '\\$&') });
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear() });
  vi.stubGlobal('fetch', vi.fn(async (url: string, o: any) => url.endsWith('/inference') ? gate ? new Promise((_r, no) => o.signal.addEventListener('abort', () => no(new DOMException('x', 'AbortError')))) : new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'Lan sẽ gửi báo giá trước thứ sáu.' }] }), { status }) : new Response('', { status: 404 })));
  api = { list: vi.fn(async () => list(false)), download: vi.fn(async () => list(false, going(0))), pause: vi.fn(), cancel: vi.fn(), remove: vi.fn(), use: vi.fn(), onProgress: vi.fn() };
  (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP, log: '/tmp/w.log' }, whisperStart: async () => true, whisperModels: api };
});
afterEach(() => { delete (window as any).tawny; vi.unstubAllGlobals(); vi.useRealTimers(); location.hash = '#/home'; });

describe('ghi chú đang chờ', () => {
  it('đang tải: nhãn Chờ lời thoại, tên phần nghe theo ngôn ngữ cuộc họp, thanh và phần trăm; không có Ghi âm ngay, Tạo lời thoại, Tóm tắt mờ', () => {
    setLocale('vi'); state.settings.language = 'vi'; setList(list(false, going(79.8e6)));
    const n = recorded(); open(n);
    expect(text('.meta-row .badge')).toBe('Chờ lời thoại');
    expect(w('title').textContent).toBe('Đang tải phần nghe tiếng Việt');
    expect(w('hint').textContent).toBe('Lời thoại và tóm tắt sẽ tự hiện ở đây.');
    expect(w('count').textContent).toBe('42% của 190 MB');
    expect(w('bar').hidden).toBe(false); expect(w('btn').hidden).toBe(true);
    expect((w('bar').firstElementChild as HTMLElement).style.getPropertyValue('--p')).toBe('0.4200');
    for (const s of ['#side-pane [data-action="rec-start"]', '[data-action="whisper-run"]', '[data-action="enhance"]']) expect($(s), s).toBeNull();
    // Tải và xoá file ghi âm nằm trong ⋯ (#351); đang chờ thì không có Tạo lời thoại
    const more = document.createElement('button'); document.body.append(more); noteMenu(n.id, more);
    expect($('.menu [data-action="download-audio"]')).not.toBeNull(); expect($('.menu [data-action="delete-audio"]')).not.toBeNull(); expect($('.menu [data-action="whisper-run"]')).toBeNull(); closeMenu(false);
    state.settings.language = 'auto'; render();
    expect(w('title').textContent).toBe('Đang tải phần nghe');
  });

  it('không tự tóm tắt sau khi chép: câu chỉ nói lời thoại', () => {
    setList(list(false, going(1e6))); open(recorded('x', { at: 1 }));
    expect(w('hint').textContent).toBe('The transcript will appear here.');
  });

  it('thời gian còn lại tính theo tốc độ nhận byte', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(1e12);
    setList(list(false, going(0))); open(recorded());
    for (let i = 0; i <= 4; i++) { vi.setSystemTime(1e12 + i * 1000); setRow(going(i * 1e6)); }
    expect(w('hint').textContent).toBe('About 3 min left. The transcript and summary will appear here.');
    vi.setSystemTime(1e12 + 5000); setRow(going(150e6));
    expect(w('hint').textContent).toContain('Less than 1 min left.');
  });

  it('tiến độ và lúc bị dừng chỉ vá tại chỗ: mọi node của khung và ô đang gõ giữ nguyên', () => {
    setList(list(false, going(1e6))); const n = recorded(); open(n);
    const area = $<HTMLTextAreaElement>('#notes-area')!; area.focus(); area.value = 'đang gõ dở'; onInput({ target: area });
    const nodes = [...$('[data-wait]')!.querySelectorAll('*')]; const removed: Node[] = [];
    const mo = new MutationObserver(l => l.forEach(m => removed.push(...m.removedNodes)));
    mo.observe(document.body, { childList: true, subtree: true });
    setRow(going(95e6)); expect(w('count').textContent).toBe('50% of 190 MB');
    setRow(row({ state: 'partial', have: 95e6, error: 'stalled' })); setRow(going(100e6));
    removed.push(...mo.takeRecords().flatMap(m => [...m.removedNodes])); mo.disconnect();
    expect(removed).toEqual([]);
    expect([...$('[data-wait]')!.querySelectorAll('*')]).toEqual(nodes);
    expect(document.activeElement).toBe(area); expect(area.value).toBe('đang gõ dở');
  });

  it.each([
    ['stalled', 'No data for 15 seconds.'], ['network', 'The connection dropped.'], ['disk', 'The disk is full.'], ['http', 'The server refused the download.'], ['checksum', 'The downloaded file was damaged'],
  ])('bị dừng vì %s: báo đúng lý do, có Thử lại, không báo đang tải; bấm thì tải tiếp đúng model đó', async (error, msg) => {
    setList(list(false, going(80e6))); open(recorded());
    setRow(row({ state: 'partial', have: 80e6, error }));
    expect(text('[data-wait]')).not.toContain('Downloading');
    expect(w('hint').textContent).toContain(msg); expect(w('count').textContent).toBe('42% of 190 MB');
    expect($('.mascot--listening')).toBeNull();
    const btn = w('btn'); expect(btn.hidden).toBe(false); expect(btn.textContent!.trim()).toBe('Try again');
    btn.focus(); onClick({ target: btn, preventDefault() {} });
    await vi.waitFor(() => expect(w('title').textContent).toBe('Downloading the English speech model'));
    expect(api.download).toHaveBeenCalledWith('small-q5_1');
    expect(btn.hidden).toBe(true); expect(document.activeElement).toBe($('[data-wait]'));
  });

  it('đang tạm dừng: Tải tiếp; chưa tải: nút Tải model kèm cỡ', () => {
    setList(list(false, row({ state: 'partial', have: 19e6 }))); open(recorded());
    expect(w('hint').textContent).toContain('paused'); expect(w('btn').textContent!.trim()).toBe('Resume');
    setRow(row());
    expect(w('title').textContent).toBe('Download the English speech model to get the transcript');
    expect(w('btn').textContent!.trim()).toBe('Download model (~190 MB)'); expect(w('bar').hidden).toBe(true);
  });

  it('vừa mở lại app, chưa đọc được trạng thái model: vẫn là chờ, đọc xong thì hiện tiến độ', () => {
    const n = recorded(); open(n);
    expect(text('.meta-row .badge')).toBe('Waiting for transcript');
    expect(w('title').textContent).toBe('The transcript starts soon');
    setList(list(false, going(95e6)));
    expect(w('title').textContent).toBe('Downloading the English speech model');
  });

  it('ghi chú không có bản ghi, hay bản ghi không chờ: giữ màn trống và nút Ghi âm ngay', () => {
    setList(list(false, going(1e6)));
    const a: any = blankNote('Trống'); a.raw = ''; state.notes.unshift(a); open(a);
    expect($('[data-wait]')).toBeNull(); expect(text('.listen-state')).toContain('No transcript yet'); expect($('.listen-state [data-action="rec-start"]')).not.toBeNull();
    expect(text('.note-crumb .badge')).toBe('Empty');
    const b = recorded('Không chờ', null); open(b);
    expect($('[data-wait]')).toBeNull(); expect($('[data-action="whisper-run"]')).not.toBeNull();
  });

  it('người dùng đổi sang server tự chạy: không báo tiến độ của model đóng gói', () => {
    setList(list(false, going(1e6))); aiCfg().stt.endpoint = 'http://127.0.0.1:9999';
    expect(waitState(recorded())).toBeNull();
  });

  it.each<[string, (n: any) => void]>([
    ['đang ghi đúng ghi chú đó', n => { rec.active = true; rec.noteId = n.id; }],
    ['không còn file ghi âm', n => { n.audio = null; }],
    ['đã có lời thoại', n => { n.transcript = [['me', 'a', 0]]; }],
    ['đã chép mà không có lời nói', n => { n.noSpeech = n.audio.id; }],
    ['không nằm trong hàng chờ', n => { delete n.whisperQueue; }],
  ])('%s: không báo chờ', (_n, change) => {
    setList(list(false, going(1e6))); const n = recorded(); expect(waitState(n)).not.toBeNull();
    try { change(n); expect(waitState(n)).toBeNull(); } finally { rec.active = false; rec.noteId = null; }
  });

  it('model khác đang tải dở: khung chờ và Thử lại dùng đúng model đó, không phải model nên dùng', () => {
    const l = list(false); l.models.push(row({ id: 'medium-q5_0', file: 'ggml-medium.bin', sizeMB: 540, recommended: false, state: 'partial', have: 54e6, error: 'network' }));
    setList(l); open(recorded());
    expect(w('btn').dataset.model).toBe('medium-q5_0'); expect(w('count').textContent).toBe('10% of 540 MB');
  });

  it('chưa có header của máy chủ (total = 0): phần trăm tính theo cỡ trong danh mục', () => {
    setList(list(false, row({ state: 'downloading', have: 95e6, total: 0 }))); open(recorded());
    expect(w('count').textContent).toBe('50% of 190 MB'); expect(modelStrip()).toContain('50%');
  });

  it('bảng Model AI: lượt đang tự thử lại không ghi Paused, có nút Pause; lượt người dùng tạm dừng thì ghi Paused', () => {
    setList(list(false, row({ state: 'partial', have: 95e6, error: 'stalled' })));
    expect(modelsTableHtml()).not.toContain('Paused'); expect(modelsTableHtml()).toContain('data-action="wm-pause"'); expect(modelsTableHtml()).toContain('No data for 15 seconds.');
    setList(list(false, row({ state: 'partial', have: 95e6 })));
    expect(modelsTableHtml()).toContain('Paused'); expect(modelsTableHtml()).not.toContain('data-action="wm-pause"');
  });

  it('nhãn ở danh sách ghi chú và Trang chủ cũng là Chờ lời thoại; đã tóm tắt thì giữ Đã tóm tắt', () => {
    setList(list(false)); const n = recorded();
    expect(statusBadge(n)).toContain('Waiting for transcript'); expect(statusBadge(n, 'raw')).toContain('Waiting for transcript');
    expect(statusBadge(n, 'ongoing')).toContain('Waiting for transcript');
    expect(statusBadge(n, 'done')).toContain('Summarized'); expect(statusBadge(n, 'live')).not.toContain('Waiting');
  });

  it('gõ ghi chú lúc đang chờ: nút Tóm tắt hiện, vẫn không có nút Tạo lời thoại', () => {
    setList(list(false, going(1e6))); const n = recorded(); open(n);
    const area = $<HTMLTextAreaElement>('#notes-area')!; area.focus(); area.value = 'ý chính'; onInput({ target: area });
    expect($('[data-action="enhance"]')?.hidden).toBe(false); expect($('[data-action="whisper-run"]')).toBeNull();
  });
});

describe('#337: khung chờ nhìn thấy được, và các điều kiện chờ còn thiếu test', () => {
  const stop = async (n: any) => { await whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance' }); };
  beforeEach(() => { ui.editorPane = 'notes'; ui.chatOpen = false; });
  afterEach(() => { ui.editorPane = 'notes'; ui.chatOpen = false; });

  it('cửa sổ hẹp (khung chờ ở tab đang ẩn): ghi xong thì mở tab Lời thoại', async () => {
    setList(list(false, going(1e6))); const n = recorded('x', null); open(n); await stop(n);
    expect($('.editor-grid')!.dataset.pane).toBe('side');
    expect($('[data-action="editor-pane"][data-value="side"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(modalTitle()).toBeNull();
  });
  it('khung chờ đã nhìn thấy: không đổi tab', async () => {
    const r = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ height: 100, top: 10, bottom: 110 } as DOMRect);
    try { setList(list(false, going(1e6))); const n = recorded('x', null); open(n); await stop(n); expect(ui.editorPane).toBe('notes'); } finally { r.mockRestore(); }
  });
  it('đang gõ ghi chú: giữ tab và con trỏ, báo bằng toast', async () => {
    setList(list(false, going(1e6))); const n = recorded('x', null); open(n); $('#notes-area')!.focus(); await stop(n);
    expect(ui.editorPane).toBe('notes'); expect(document.activeElement!.id).toBe('notes-area');
    expect(document.body.textContent).toContain('is downloading');
  });
  it('ghi chú nhập tự động đã lỗi đủ số lượt: không báo chờ, có nút Tạo lời thoại', () => {
    setList(list(true, row({ state: 'ready', active: true }))); const n = recorded('x', { at: 1, tries: 3 }); n.inbox = true; open(n);
    expect(waitState(n)).toBeNull(); expect($('[data-action="whisper-run"]')).not.toBeNull();
  });
  it('ghi chú nhập tự động dùng server riêng: vẫn báo chờ tới lượt', () => {
    setList(list(false)); aiCfg().stt.endpoint = 'http://127.0.0.1:9999'; const n = recorded(); n.inbox = true;
    expect(waitState(n)).toEqual({ kind: 'turn', row: null });
  });
  it('model vừa tải xong, app đang chuyển sang dùng: báo sắp tạo lời thoại, không mời tải', () => {
    setList(list(false, row({ state: 'ready' })));
    expect(waitState(recorded())).toEqual({ kind: 'turn', row: null });
  });
  it('đổi ngôn ngữ của ghi chú đang chờ: focus ở lại khung chờ', () => {
    setList(list(false, going(1e6))); const n = recorded(); open(n);
    const b = document.createElement('button'); b.dataset.action = 'note-lang'; b.dataset.note = n.id; $('.note-crumb')!.append(b);
    b.focus(); onClick({ target: b, preventDefault() {} });
    expect(document.activeElement).toBe($('[data-wait]'));
  });
});

describe('dừng ghi và tải xong', () => {
  it.each(['downloading', 'network', 'stalled'])('ghi chú đang mở, lượt tải đã chạy (%s): không mở hộp, ghi chú tự báo', async st => {
    setList(list(false, st === 'downloading' ? going(1e6) : row({ state: 'partial', have: 1e6, error: st })));
    const n = recorded('x', null); open(n);
    await whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance' });
    expect(modalTitle()).toBeNull(); expect($('[data-wait]')).not.toBeNull();
  });

  it('ghi chú đã có lời thoại, bấm chép lại lúc model đang tải: khung chờ không hiện nên vẫn mở hộp báo', async () => {
    setList(list(false, going(1e6))); const n = recorded('x', null); n.transcript = [['me', 'a', 0]]; open(n);
    await whisperTranscribe(n.id, { confirmed: true, editsOk: true });
    expect(modalTitle()).toBe('No speech model yet');
  });

  it('chưa tải: vẫn mở hộp mời tải', async () => {
    setList(list(false)); const n = recorded('x', null); open(n);
    await whisperTranscribe(n.id, { confirmed: true, bg: true, then: 'enhance' });
    expect(modalTitle()).toBe('No speech model yet');
  });

  it('nhiều ghi chú cùng chờ: tải xong thì tất cả có lời thoại và tóm tắt nhanh, không cần bấm', async () => {
    setList(list(false, going(1e6))); const a = recorded('A', { then: 'enhance', at: 1 }); const b = recorded('B', { then: 'enhance', at: 2 }); open(b);
    models.list = list(true, row({ state: 'ready', active: true })); const p = drainQueue();
    expect(waitState(b)).toEqual({ kind: 'turn', row: null });
    await p; await vi.waitFor(() => expect(b.enhanced).toBeTruthy());
    expect(a.transcript).toHaveLength(1); expect(a.enhanced).toBeTruthy(); expect(b.transcript).toHaveLength(1);
    expect($('[data-wait]')).toBeNull(); expect(text('.meta-row .badge')).toBe(''); expect($('.enhanced')).not.toBeNull();
  });

  it('chép lời bị lỗi: không báo chờ mãi, có lại nút Tạo lời thoại', async () => {
    status = 500; setList(list(true, row({ state: 'ready', active: true }))); const n = recorded(); open(n);
    await drainQueue();
    expect(waitState(n)).toBeNull(); expect($('[data-wait]')).toBeNull(); expect($('[data-action="whisper-run"]')).not.toBeNull();
  });
});

it('đang chép lời ghi chú còn trong hàng chờ: báo đang chép, không báo chờ', async () => {
  gate = Promise.resolve(); setList(list(true, row({ state: 'ready', active: true }))); const n = recorded(); open(n);
  const p = whisperTranscribe(n.id, { confirmed: true, bg: true }); await vi.waitFor(() => expect((fetch as any).mock.calls.some((c: any) => String(c[0]).endsWith('/inference'))).toBe(true));
  expect(waitState(n)).toBeNull();
  await whisperCancel(n.id); await p;
});

it('huỷ lượt chép tự chạy: không báo chờ nữa, có lại nút Tạo lời thoại', async () => {
  gate = Promise.resolve(); setList(list(true, row({ state: 'ready', active: true }))); const n = recorded(); open(n);
  const p = drainQueue(); await vi.waitFor(() => expect((fetch as any).mock.calls.some((c: any) => String(c[0]).endsWith('/inference'))).toBe(true));
  await whisperCancel(n.id, { quiet: false }); await p;
  expect(waitState(n)).toBeNull(); expect($('[data-wait]')).toBeNull(); expect($('[data-action="whisper-run"]')).not.toBeNull();
});

describe('màn chào', () => {
  beforeEach(() => { state.settings.onboarded = false; resetOnboarding(); });
  const picked = () => $<HTMLInputElement>('.ob-langs input:checked')?.value;

  it('chưa có model: tự tải model nên dùng một lần, thẻ báo phần trăm, nút Bắt đầu bấm được', async () => {
    renderOnboarding(); renderOnboarding();
    await vi.waitFor(() => expect(api.download).toHaveBeenCalledWith('small-q5_1'));
    setRow(going(34.2e6));
    expect(text('#ob-stt')).toContain('Downloading the English speech model… 18%');
    expect($('#ob-stt button')).toBeNull(); expect($('[data-action="ob-finish"]')!.hasAttribute('aria-disabled')).toBe(false);
    expect(api.download).toHaveBeenCalledTimes(1);
  });

  it('đang tải model khác model nên dùng: không tải thêm', async () => {
    const l = list(false); l.models.push(row({ id: 'medium-q5_0', recommended: false, state: 'downloading', have: 5e6 }));
    api.list.mockResolvedValue(l); renderOnboarding();
    await vi.waitFor(() => expect(models.list).toBe(l)); for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(api.download).not.toHaveBeenCalled();
  });

  it.each([['đã có model', list(true)], ['đang tải dở từ lần mở trước', list(false, going(5e6))]])('%s: không tải thêm', async (_n, l) => {
    api.list.mockResolvedValue(l); renderOnboarding();
    await vi.waitFor(() => expect(models.list).toBe(l)); await Promise.resolve();
    expect(api.download).not.toHaveBeenCalled();
  });

  it('bấm Bắt đầu trước khi đọc xong danh sách model: vẫn tải, người mới không phải bấm thêm', async () => {
    let done!: (l: WModelsList) => void; api.list.mockReturnValue(new Promise(r => { done = r; }));
    renderOnboarding(); onClick({ target: $('[data-action="ob-finish"]'), preventDefault() {} }); done(list(false));
    await vi.waitFor(() => expect(api.download).toHaveBeenCalledTimes(1));
    expect(state.settings.onboarded).toBe(true);
  });

  it('Xoá toàn bộ dữ liệu khi chưa có model: tiến trình chính dọn xong thì màn chào mới tải', async () => {
    let wiped!: (ok: boolean) => void; (window as any).tawny.wipe = () => new Promise(r => { wiped = r; });
    state.settings.onboarded = true; setList(list(false));
    const p = wipeAll(); expect($('#ob-stt')).not.toBeNull();
    await vi.waitFor(() => expect(wiped).toBeTypeOf('function')); for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(api.download).not.toHaveBeenCalled();
    wiped(true); await p;
    await vi.waitFor(() => expect(api.download).toHaveBeenCalledTimes(1));
  });

  it('bị dừng: thẻ báo lý do và có nút Thử lại; tạm dừng thì Tải tiếp; dải ở Trang chủ cũng vậy', () => {
    setList(list(false, row({ state: 'partial', have: 5e6, error: 'disk' }))); renderOnboarding();
    expect(text('#ob-stt')).toContain('The disk is full.'); expect(text('#ob-stt [data-action="wm-get"]')).toBe('Try again');
    expect(modelStrip()).toContain('The disk is full.'); expect(modelStrip()).toContain('Try again');
    setRow(row({ state: 'partial', have: 5e6 })); expect(modelStrip()).toContain('Resume'); expect(modelStrip()).not.toContain('Try again');
  });

  it('ngôn ngữ cuộc họp chọn sẵn theo cài đặt; bấm chọn thì lưu, không đổi theo giao diện nữa, ô tên giữ chữ', () => {
    state.settings.language = 'vi'; state.settings.languageFollowsUi = true; setList(list(false, going(19e6))); renderOnboarding();
    expect(text('.ob-lang legend')).toBe('What language are your meetings in?'); expect(picked()).toBe('vi');
    const name = $<HTMLInputElement>('#ob-name')!; name.value = 'Lan'; onInput({ target: name });
    const en = $<HTMLInputElement>('.ob-langs input[value="auto"]')!; en.checked = true; onChange({ target: en });
    expect(state.settings.language).toBe('auto'); expect(state.settings.languageFollowsUi).toBeUndefined();
    expect(JSON.parse(mem.get('tawny-v1')!).settings.language).toBe('auto');
    expect(picked()).toBe('auto'); expect($('.ob-langs .is-selected')!.textContent).toBe('Several languages');
    expect($<HTMLInputElement>('#ob-name')).toBe(name); expect(name.value).toBe('Lan');
    expect(text('#ob-stt')).toContain('Downloading the speech model… 10%');
    changeUiLang('vi'); expect(state.settings.language).toBe('auto');
  });
});
