import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { aiCfg } from '../../src/config/ai';
import { detectCfg } from '../../src/config/detect';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import * as saveMod from '../../src/data/save';
import { fresh } from '../../src/data/store';
import { det, meet, onMicApps } from '../../src/detect';
import { comp, companionDone, FRONT_MS, setFront, syncCompanion, trayCompanion } from '../../src/detect/companion';
import { trayAction } from '../../src/desktop/menubar';
import { initNotify, notifyDone } from '../../src/desktop/notify';
import { closeModal } from '../../src/overlays/modal';
import type { PopupAction, PopupLine, PopupLive, PopupView } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, recLevels, recStop, recTogglePause, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { noteVoice } from '../../src/recording/line-voice';
import { render } from '../../src/router';
import { OTHER_SPEAKER } from '../../src/transcript/channels';

/* #328: cửa sổ nổi trong và sau khi ghi, phía renderer (src/detect/companion.ts). window.tawny.popup giả, đồng hồ giả. */

const h = vi.hoisted(() => ({ whisper: vi.fn(async () => {}), running: '' }));
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(new Map()) }));
vi.mock('../../src/transcript/whisper', async orig => ({ ...(await orig<any>()), whisperTranscribe: h.whisper, whisperRunning: (id: string) => h.running === id }));

let view: PopupView | null = null; let shown: PopupView[] = []; let lives: PopupLive[] = []; let lines: PopupLine[][] = []; let act: (a: PopupAction) => void = () => {};
const openMain = vi.fn(); const hide = vi.fn(() => { view = null; }); const systemNote = vi.fn(); const notice = vi.fn();
const tick = (ms = 20) => vi.advanceTimersByTimeAsync(ms);
const after = () => (view?.kind === 'after' ? view : null);

async function startRec(title = 'Họp thử') {
  const n: any = blankNote(title); state.notes.unshift(n);
  await startCapture(n, (await getMic()) as unknown as FakeStream); n.tsource = 'real'; return n;
}
/** Ghi rồi dừng khi cửa sổ nổi đang hiện; bản ghi có một câu */
async function stopped(text = 'một câu') { setFront('hidden'); const n = await startRec(); if (text) n.transcript.push(['s1', text, 0, 2]); await tick(300); act('stop'); await tick(300); return n; }

beforeEach(async () => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; Object.assign(recCfg(), { countdown: false, precheck: false, source: 'mic' }); ui.reviewing = null;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, other: '', otherWarn: '', micWarn: '' });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null, stopping: null, live: null });
  Object.assign(proc, { noteId: null, stage: '', detail: '' });
  if (comp.timer) clearInterval(comp.timer); if (comp.blur) clearTimeout(comp.blur);
  Object.assign(comp, { front: true, hidden: '', on: false, app: { id: '', name: '' }, after: null, last: null, timer: null, blur: null });
  Object.assign(det, { card: null, seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), skip: new Map(), next: null, endTimer: null, popup: false, notice: false, hold: false, forced: false, end: '' });
  Object.assign(meet, { on: false, status: 'off', apps: new Set(), left: new Map() });
  installMedia({ 'default': 0.05 }); await listMics();
  view = null; shown = []; lives = []; lines = []; openMain.mockClear(); hide.mockClear(); systemNote.mockClear(); notice.mockClear(); h.whisper.mockClear(); h.running = '';
  (window as any).tawny = { platform: 'darwin', notify: systemNote, popup: {
    show: (v: PopupView) => { view = v; shown.push(v); }, hide, live: (v: PopupLive) => lives.push(v), lines: (v: PopupLine[]) => lines.push(v), notify: notice, openMain, onAction: (cb: typeof act) => { act = cb; },
  } };
});
afterEach(async () => {
  if (rec.active) { recStop('user', { silentReview: true }); await tick(); }
  delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('hiện và ẩn theo cửa sổ chính (check 1)', () => {
  it('đang ghi: chuyển sang app khác thì hiện trong 1 giây, quay lại thì ẩn; đổi qua lại nhanh thì không nháy', async () => {
    await startRec(); await tick(500); expect(shown).toHaveLength(0);
    setFront('blur'); await tick(FRONT_MS - 100); setFront('front'); await tick(2000); expect(shown).toHaveLength(0);
    setFront('blur'); await tick(1000); expect(view).toMatchObject({ kind: 'bar', title: 'Họp thử', live: true });
    setFront('front'); expect(view).toBeNull();
  });
  it('cửa sổ chính bị ẩn hay thu nhỏ: hiện ngay', async () => { await startRec(); setFront('hidden'); expect(view?.kind).toBe('bar'); });
  it('không ghi thì không hiện', async () => { setFront('hidden'); await tick(3000); render(); expect(shown).toHaveLength(0); });
  it('hỏi kết thúc: hiện cả khi cửa sổ chính ở trước, cả khi người dùng đã ẩn cửa sổ nổi', async () => {
    await startRec(); det.end = 'Zoom'; syncCompanion(); expect(view).toMatchObject({ kind: 'bar', end: 'Zoom' });
    det.end = ''; syncCompanion(); expect(view).toBeNull();
    setFront('hidden'); act('hide'); expect(view).toBeNull(); det.end = 'Zoom'; syncCompanion(); expect(view).toMatchObject({ kind: 'bar', end: 'Zoom' });
  });
  it('Ẩn cửa sổ nổi: ẩn tới hết bản ghi này, menu có mục hiện lại; bản ghi sau hiện như thường', async () => {
    setFront('hidden'); await startRec(); await tick(200); act('hide'); expect(view).toBeNull(); setFront('front'); setFront('hidden'); expect(view).toBeNull();
    expect(trayCompanion().hidden).toBe(true); act('show' as PopupAction); expect(view).not.toBeNull(); act('hide');
    recStop('user', { silentReview: true }); await tick(3000); await startRec(); await tick(200); expect(view).toMatchObject({ kind: 'bar' });
  });
});

describe('dữ liệu gửi sang cửa sổ', () => {
  it('chỉ câu đã chép xong, có chỗ cho người nói và bản dịch; không đổi thì không gửi lại', async () => {
    setFront('hidden'); const n = await startRec(); await tick(300); const c = lines.length;
    n.transcript.push(['s1', 'Chào cả nhà', 1.4, 3]); await tick(300);
    expect(lines).toHaveLength(c + 1); expect(lines.at(-1)).toEqual([{ id: 0, text: 'Chào cả nhà', t: 1, voice: '', who: '', tr: '', note: n.id }]);
  });
  it('câu của bản ghi hai kênh kèm màu và tên của người nói (#328); đổi tên thì gửi lại; dòng không rõ kênh thì để trống', async () => {
    setFront('hidden'); const n = await startRec(); rec.other = 'on'; const them: any = [OTHER_SPEAKER, 'Hello.', 1, 2]; const me: any = ['me', 'Chào.', 3, 4]; noteVoice(them, 'them'); noteVoice(me, 'me');
    n.transcript.push(them, me, ['me', 'Không rõ kênh.', 5, 6]); await tick(300);
    expect(lines.at(-1)!.map(l => [l.voice, l.who])).toEqual([['them', 'Others'], ['me', 'You'], ['', '']]); const c = lines.length;
    await tick(300); expect(lines).toHaveLength(c); n.speakers = { [OTHER_SPEAKER]: 'Sakura' }; await tick(300); expect(lines).toHaveLength(c + 1); expect(lines.at(-1)![0]).toMatchObject({ voice: 'them', who: 'Sakura' });
  });
  it('im lặng thì chỉ gửi khi đồng hồ nhảy giây, mức âm là 0 (check 15)', async () => {
    setFront('hidden'); await startRec(); await tick(2000); const c = lives.length; await tick(5000);
    expect(lives.length - c).toBeLessThanOrEqual(5); expect(lives.slice(c).every(v => !v.mic && !v.sys)).toBe(true);
  });
  it('một nguồn âm thanh: không gán tên người nói', async () => {
    setFront('hidden'); await startRec(); rec.other = ''; media.micAnalyser = { fftSize: 2048, getByteTimeDomainData: (b: Uint8Array) => b.fill(192), getFloatTimeDomainData: (b: Float32Array) => b.fill(0.5) } as any;
    await tick(1500); expect(recLevels().mic).toBeGreaterThan(0.5); expect(lives.at(-1)).toMatchObject({ who: '' }); expect(lives.at(-1)!.mic).toBeGreaterThan(0.5);
  });
  it('hai nguồn: tên theo kênh đang có tiếng', async () => {
    setFront('hidden'); await startRec(); rec.other = 'on'; const an = (v: number) => ({ fftSize: 2048, getByteTimeDomainData: (b: Uint8Array) => b.fill(v), getFloatTimeDomainData: (b: Float32Array) => b.fill(0.5) }) as any;
    Object.assign(media, { micAnalyser: an(128), sysAnalyser: an(192) }); await tick(600); expect(lives.at(-1)!.who).toBe('them');
  });
  it('chưa có model hay chép trực tiếp vừa lỗi: live là false (không báo "Đang nghe…")', async () => {
    setFront('hidden'); const n = await startRec(); await tick(200); expect(view).toMatchObject({ live: true });
    n.tsource = 'whisper-pending'; media.live = null; await tick(200); expect(view).toMatchObject({ live: false });
    media.live = { session: { ok: true, pending: false, pause() {}, resume() {}, abort() {}, finish: async () => ({ ok: true, lines: 0 }) }, stop() {} } as any; await tick(200); expect(view).toMatchObject({ live: true });
    (media.live as any).session.ok = false; await tick(200); expect(view).toMatchObject({ live: false }); media.live = null;
  });
  it('"Đang chép…" chỉ khi đã ngừng nói mà còn âm thanh chờ chữ; tạm dừng thì không', async () => {
    setFront('hidden'); await startRec(); const s = { ok: true, pending: true, pause() {}, resume() {}, abort() {}, finish: async () => ({ ok: true, lines: 0 }) };
    media.live = { session: s, stop() {} } as any; let v = 192; media.micAnalyser = { fftSize: 2048, getByteTimeDomainData: (b: Uint8Array) => b.fill(v), getFloatTimeDomainData: (b: Float32Array) => b.fill(0.5) } as any;
    await tick(1000); expect(lives.at(-1)!.writing).toBe(false);
    v = 128; await tick(1000); expect(lives.at(-1)!.writing).toBe(true);
    recTogglePause(); await tick(200); expect(lives.at(-1)).toMatchObject({ writing: false, paused: true }); recTogglePause();
    s.pending = false; await tick(200); expect(lives.at(-1)!.writing).toBe(false); media.live = null;
  });
});

describe('sau khi dừng ghi (check 9, 10)', () => {
  it('dừng từ cửa sổ nổi: đang viết, rồi biên bản kèm dòng đầu; không gửi thông báo macOS, không mở cửa sổ chính', async () => {
    const n = await stopped(); expect(after()).toMatchObject({ state: 'busy' }); expect(openMain).not.toHaveBeenCalled();
    Object.assign(proc, { noteId: n.id, stage: 'summary' }); await tick(600); expect(after()).toMatchObject({ state: 'busy', step: 1 });
    n.enhanced = { summary: '\nChốt lịch ra mắt\nÝ hai', sections: [], actions: [], decisions: [], keyPoints: [], questions: [], nextSteps: [], topics: [] }; proc.noteId = null; notifyDone(n, 'summary');
    expect(after()).toMatchObject({ state: 'notes', line: 'Chốt lịch ra mắt', step: 2 }); expect(systemNote).not.toHaveBeenCalled();
    expect(trayCompanion().last).toBe('notes');
    act('open'); expect(location.hash).toBe('#/note/' + n.id); expect(ui.noteTab).toBe('enhanced'); expect(view).toBeNull();
  });
  it('tắt "Báo khi xong" trong Cài đặt: cửa sổ nổi vẫn hiện kết quả', async () => {
    const n = await stopped(); (state.settings as any).notifyDone = false; n.enhanced = { summary: 'x', sections: [], actions: [], decisions: [], keyPoints: [], questions: [], nextSteps: [], topics: [] }; notifyDone(n, 'summary'); expect(after()?.state).toBe('notes');
  });
  it('dừng ở cửa sổ chính: không có cửa sổ nổi sau đó', async () => {
    const n = await startRec(); await tick(300); recStop('user', { silentReview: true }); setFront('hidden'); await tick(3000); expect(shown).toHaveLength(0);
    n.enhanced = { summary: 'x', sections: [], actions: [], decisions: [], keyPoints: [], questions: [], nextSteps: [], topics: [] }; expect(companionDone(n, 'summary')).toBe(false);
  });
  it('ghi chú khác xong trước: không lấy kết quả đó làm kết quả của bản ghi này', async () => {
    const n = await stopped(); proc.noteId = n.id; const other: any = blankNote('Khác'); state.notes.push(other);
    expect(companionDone(other, 'summary')).toBe(false); expect(after()?.state).toBe('busy');
  });
  it('không ai báo kết quả (tự tóm tắt đang tắt, chờ model, bị huỷ): có lời thoại thì "transcript", không có thì "saved"', async () => {
    await stopped(); await tick(4000); expect(after()?.state).toBe('transcript'); act('later'); expect(view).toBeNull();
    await stopped(''); await tick(4000); expect(after()?.state).toBe('saved');
  });
  it('còn bước đang chạy thì vẫn là đang viết', async () => {
    const n = await stopped(); h.running = n.id; await tick(60_000); expect(after()?.state).toBe('busy'); h.running = ''; await tick(3000); expect(after()?.state).toBe('transcript');
  });
  it('biên bản lỗi: nói phần đã lưu, chỉ sau khi ghi xuống đĩa; lưu không được thì không nói', async () => {
    let ok: (v: boolean) => void = () => {}; const spy = vi.spyOn(saveMod, 'saved').mockImplementation(() => new Promise(r => { ok = r; }));
    const n = await stopped(); notifyDone(n, 'summaryFail'); expect(after()).toMatchObject({ state: 'failed', kept: '' }); ok(true); await tick(); expect(after()).toMatchObject({ kept: 'all' });
    act('later'); const m = await stopped(''); notifyDone(m, 'transcriptFail'); ok(true); await tick(); expect(after()).toMatchObject({ state: 'failed', kept: 'audio' });
    act('later'); const k = await stopped(); notifyDone(k, 'summaryFail'); ok(false); await tick(); expect(after()).toMatchObject({ state: 'failed', kept: '' }); spy.mockRestore();
  });
  it('Thử lại: chạy đúng bước đã lỗi ở nền, cửa sổ chính không mở', async () => {
    const n = await stopped(); Object.assign(aiCfg().llm, { provider: 'ollama', model: 'qwen2.5:7b' }); vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    notifyDone(n, 'summaryFail'); act('retry'); await tick(100); expect(proc.noteId).toBe(n.id); expect(after()).toMatchObject({ state: 'busy', step: 1 }); 
    notifyDone(n, 'transcriptFail'); act('retry'); expect(h.whisper).toHaveBeenCalledWith(n.id, expect.objectContaining({ confirmed: true, bg: true })); expect(openMain).not.toHaveBeenCalled();
  });
  it('quay lại cửa sổ chính khi đang viết: ẩn; xong lúc đang ở cửa sổ chính thì theo thông báo thường', async () => {
    const n = await stopped(); setFront('front'); expect(view).toBeNull(); expect(companionDone(n, 'transcript')).toBe(false); setFront('hidden'); expect(view).toBeNull();
  });
  it('hết 20 giây thì ẩn; lỗi thì ở lại; mở lại được từ menu biểu tượng', async () => {
    const n = await stopped(); notifyDone(n, 'transcript'); act('later'); expect(view).toBeNull(); expect(trayCompanion().last).toBe('transcript');
    act('open'); expect(location.hash).toBe('#/note/' + n.id); expect(trayCompanion().last).toBe('');
    const m = await stopped(); notifyDone(m, 'summaryFail'); act('timeout'); expect(after()?.state).toBe('failed');
  });
  it('đã về cửa sổ chính thì kết quả không hiện lại khi rời đi, kể cả lỗi; menu biểu tượng vẫn mở lại được', async () => {
    for (const kind of ['transcript', 'summaryFail'] as const) { const n = await stopped(); notifyDone(n, kind); expect(after()).toBeTruthy(); setFront('front'); await tick(60_000); shown = []; setFront('hidden'); await tick(5000); expect(shown).toHaveLength(0); expect(trayCompanion().last).not.toBe(''); }
  });
  it('về cửa sổ chính khi đang viết rồi huỷ ở đó: rời đi không báo gì; còn đang viết thì hiện tiếp', async () => {
    const n = await stopped(); proc.noteId = n.id; await tick(600); setFront('front'); await tick(5000); setFront('hidden'); expect(after()?.state).toBe('busy');
    setFront('front'); proc.noteId = null; await tick(3000); shown = []; setFront('hidden'); await tick(5000); expect(shown).toHaveLength(0);
  });
  it('chép lời lỗi khi đã có phần đầu của lời thoại: chỉ nói bản ghi đã lưu; không ai báo thì không nói lời thoại đã sẵn sàng', async () => {
    const n = await stopped(); notifyDone(n, 'transcriptFail'); await tick(100); expect(after()).toMatchObject({ state: 'failed', kept: 'audio' });
    act('later'); const m = await stopped(); m.tsource = 'whisper-pending'; await tick(4000); expect(after()).toMatchObject({ state: 'saved', kept: 'audio' });
  });
  it('bản ghi không có lời nói: nói đúng lý do, không mời Thử lại', async () => {
    const n = await stopped(''); n.noSpeech = n.audio.id; notifyDone(n, 'transcriptFail'); expect(after()).toMatchObject({ state: 'saved', line: 'No speech found in this recording' }); expect(comp.after?.redo).toBe('');
  });
  it('xoá ghi chú khi đang hiện kết quả: ẩn', async () => { const n = await stopped(); notifyDone(n, 'transcript'); state.notes = state.notes.filter(x => x.id !== n.id); syncCompanion(); expect(view).toBeNull(); });
  it('vẽ lại nhiều lần khi đang hiện kết quả: cửa sổ không bị ẩn', async () => { const n = await stopped(); notifyDone(n, 'transcript'); hide.mockClear(); render(); render(); await tick(1000); expect(hide).not.toHaveBeenCalled(); expect(after()?.state).toBe('transcript'); });
  it('cuộc họp mới tới khi đang viết hay đang có kết quả: thẻ hỏi ghi thay chỗ; trả lời xong thì không quay lại kết quả cũ khi đã ghi', async () => {
    const n = await stopped(); proc.noteId = n.id; await tick(3000); onMicApps(['Zoom']); await tick(1200); expect(view?.kind).toBe('card');
    n.enhanced = { summary: 'x', sections: [], actions: [], decisions: [], keyPoints: [], questions: [], nextSteps: [], topics: [] }; proc.noteId = null; expect(companionDone(n, 'summary')).toBe(false); expect(view?.kind).toBe('card');
    closeModal(true); act('rec'); await tick(1900); expect(rec.active).toBe(true); expect(view?.kind).toBe('bar');
  });
  it('thẻ hỏi ghi đang hiện: bước viết của ghi chú trước xong thì không thay thẻ', async () => {
    const n = await stopped(); proc.noteId = n.id; await tick(600); onMicApps(['Zoom']); await tick(100); expect(view?.kind).toBe('card'); proc.noteId = null; await tick(4000); expect(view?.kind).toBe('card');
  });
  it('thông báo macOS đang hỏi cuộc họp sau: kết quả của cuộc họp trước tới, tự ẩn hay bị ẩn đều không gỡ thông báo; thẻ hết việc thì gỡ', async () => {
    for (const end of [() => act('later'), () => setFront('front')]) {
      det.card = null; onMicApps([]); detectCfg().popup = false; const n = await stopped(); proc.noteId = n.id; await tick(600); det.card = { kind: 'app', app: 'Zoom' }; det.notice = true; notice.mockClear();
      proc.noteId = null; notifyDone(n, 'transcript'); expect(after()?.state).toBe('transcript'); end(); expect(view).toBeNull(); render(); expect(det.card).toMatchObject({ app: 'Zoom' }); expect(notice).not.toHaveBeenCalled(); setFront('hidden');
    }
    const n = await stopped(); await tick(4000); expect(n && after()?.state).toBe('transcript'); det.card = { kind: 'app', app: 'Zoom' }; det.notice = true; act('dismiss'); expect(notice).toHaveBeenCalledWith(null); expect(after()?.state).toBe('transcript');
  });
  it('hỏi bằng thông báo macOS: kết quả đang hiện không bị mất, nút của nó vẫn chạy', async () => {
    const n = await stopped(); notifyDone(n, 'transcript'); hide.mockClear(); detectCfg().popup = false; onMicApps(['Zoom']); await tick(600); expect(hide).not.toHaveBeenCalled(); expect(after()?.state).toBe('transcript'); act('later'); expect(view).toBeNull();
  });
});

describe('Mở biên bản khi cửa sổ chính đang ở đúng ghi chú đó (#390)', () => {
  const tab = () => document.querySelector('#view [role="tab"][aria-selected="true"]')?.getAttribute('data-value');
  /** Gõ ghi chú trong lúc ghi, con trỏ còn trong ô, rồi sang app khác và dừng ở cửa sổ nổi. Biên bản xong ở nền nên tab giữ nguyên */
  async function typed(pane = 'notes') {
    const n = await startRec(); location.hash = '#/note/' + n.id; render(); n.raw = 'ý của tôi'; n.transcript.push(['s1', 'một câu', 0, 2]); setFront('hidden'); await tick(300); act('stop'); await tick(300);
    ui.noteTab = 'mine'; ui.tabNote = n.id; ui.editorPane = pane; n.enhanced = { summary: 'Chốt phương án hai.', points: [], decisions: [], actions: [], questions: [], generated: true } as any; notifyDone(n, 'summary'); render();
    document.querySelector<HTMLTextAreaElement>('#notes-area')?.focus(); expect(tab()).toBe(pane === 'side' ? 'side' : 'mine'); expect(after()?.state).toBe('notes'); return n;
  }
  it('cửa sổ nổi: tab Biên bản được chọn, chữ đã gõ còn nguyên', async () => { const n = await typed(); act('open'); expect(tab()).toBe('enhanced'); expect(n.raw).toBe('ý của tôi'); expect(document.querySelector('#view')!.textContent).toContain('Chốt phương án hai.'); });
  it('đang ở tab Lời thoại: về tab Biên bản', async () => { await typed('side'); act('open'); expect([ui.editorPane, tab()]).toEqual(['notes', 'enhanced']); });
  it('menu biểu tượng, sau khi bấm Để sau', async () => { await typed(); act('later'); trayAction('open'); expect(tab()).toBe('enhanced'); });
  it('thông báo macOS tóm tắt xong: cũng mở tab Biên bản', async () => {
    let open: (id: string) => void = () => {}; (window as any).tawny.notify = { show: vi.fn(async () => true), onOpen: (cb: typeof open) => { open = cb; } }; initNotify();
    const n = await typed(); act('later'); notifyDone(n, 'summary'); await tick(300); expect(tab()).toBe('mine'); open(n.id); expect(tab()).toBe('enhanced');
  });
});
