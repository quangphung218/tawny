import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, fakeStream, installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { setLowSpace, setNotesUnsaved, setPartsUnsaved } from '../../src/data/unsaved';
import { det, meet } from '../../src/detect';
import { comp, companionDone, setFront, type StopReason, syncCompanion, trayCompanion } from '../../src/detect/companion';
import { closeModal } from '../../src/overlays/modal';
import type { BarWarn, PopupAction, PopupView } from '../../src/platform/bridge';
import { popupHtml } from '../../src/popup/main';
import { proc } from '../../src/processing';
import { media, micLost, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { parsePopupView } from '../../electron/meeting-popup';

/* #366: mọi cảnh báo trong lúc ghi và mọi lần app tự dừng phải thấy được ở cửa sổ nổi, vì app họp che cửa sổ chính. Đi đường thật:
   trạng thái ghi → syncCompanion → parsePopupView của tiến trình chính → popupHtml. Hai bảng là Record theo kiểu: thêm một cảnh báo hay
   một lý do dừng mà thiếu dòng thì `npm run typecheck` báo lỗi. */

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), on: vi.fn() }, app: { getAppPath: () => '/x', on: vi.fn() }, BrowserWindow: class {}, screen: {}, Notification: class {} }));
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(new Map()) }));
vi.mock('../../src/transcript/whisper', async orig => ({ ...(await orig<any>()), whisperTranscribe: vi.fn(async () => {}) }));

type Bar = Extract<PopupView, { kind: 'bar' }>;
class Ctx extends FakeAudioContext { createChannelMerger() { return { connect() {} }; } }

let view: PopupView | null = null; let act: (a: PopupAction) => void = () => {}; let power: () => void = () => {}; let tab: FakeStream;
const tick = (ms = 20) => vi.advanceTimersByTimeAsync(ms);
/** Chữ và lớp trạng thái của cửa sổ nổi, sau khi qua bộ lọc của tiến trình chính; ẩn thì '' */
const seen = () => { const v = parsePopupView(view); return v ? popupHtml(v as PopupView) : ''; };
const title = () => { const d = document.createElement('div'); d.innerHTML = seen(); return d.querySelector('#popup-title')?.textContent || ''; };

/** Ghi thật với luồng giả rồi rời cửa sổ chính. mic-tab: có cả âm thanh của người khác */
async function start(source: 'mic' | 'mic-tab' = 'mic') {
  recCfg().source = source; const n: any = blankNote('Họp'); state.notes.unshift(n);
  await startCapture(n, (await getMic()) as unknown as FakeStream); expect(rec).toMatchObject({ active: true, other: source === 'mic' ? '' : 'on' });
  setFront('hidden'); await tick(); return n;
}
const silent = (min: number) => { media.analyser.getByteTimeDomainData = (b: Uint8Array) => b.fill(128); media.lastVoice = Date.now() - min * 60_000; };

beforeEach(async () => {
  freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; Object.assign(recCfg(), { countdown: false, precheck: false, consentAsk: false }); ui.reviewing = null;
  Object.assign(rec, { active: false, starting: false, paused: false, noteId: null, seconds: 0, mode: null, other: '', otherWarn: false, micWarn: '', micGone: '' });
  Object.assign(media, { stream: null, display: null, sys: null, recorder: null, chunks: [], ctx: null, analyser: null, stopping: null, live: null }); Object.assign(proc, { noteId: null, stage: '', detail: '' });
  if (comp.timer) clearInterval(comp.timer); if (comp.blur) clearTimeout(comp.blur);
  Object.assign(comp, { front: true, hidden: '', on: false, app: { id: '', name: '' }, after: null, last: null, view: '', timer: null, blur: null });
  Object.assign(det, { card: null, next: null, endTimer: null, popup: false, notice: false, hold: false, forced: false, end: '' }); meet.apps.clear();
  installMedia({ default: 0.05 }); vi.stubGlobal('AudioContext', Ctx); tab = fakeStream('tab', 0.05); (navigator.mediaDevices as any).getDisplayMedia = vi.fn(async () => tab); await listMics();
  view = null;
  (window as any).tawny = { platform: 'darwin', notify: vi.fn(), power: { onEvent: (cb: () => void) => { power = cb; } },
    popup: { show: (v: PopupView) => { view = v; }, hide: () => { view = null; }, live() {}, lines() {}, notify() {}, openMain() {}, onAction: (cb: typeof act) => { act = cb; } } };
});
afterEach(async () => {
  setLowSpace(false); setPartsUnsaved(false); setNotesUnsaved(false);
  if (rec.active) recStop('user', { silentReview: true });
  closeModal(true); await tick(3000); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
});

/* ---------- Cảnh báo trong lúc ghi ---------- */
const WARN: Record<BarWarn, () => void> = {
  zero: () => { rec.micWarn = 'zero'; }, quiet: () => { rec.micWarn = 'quiet'; }, lost: () => micLost(),
};
/** Mỗi trường của `bar` báo một chuyện cho người dùng: các cách đổi trường đó */
const ALERTS: Record<Exclude<keyof Bar, 'kind' | 'theme' | 'title' | 'live' | 'tr' | 'note'>, Record<string, () => void>> = {
  warn: WARN,
  quiet: { 'người khác im lặng': () => { rec.otherWarn = true; } },
  other: { 'người khác đã dừng': () => { rec.other = 'ended'; }, 'không thu được người khác': () => { rec.other = 'off'; }, 'chờ quyền thu người khác': () => { rec.other = 'wait'; } },
  remind: { 'nhắc báo mọi người': () => { recCfg().consentAsk = true; comp.app = { id: rec.noteId!, name: 'Zoom' }; } },
  disk: { 'ổ đĩa sắp đầy': () => setLowSpace(true), 'mẩu âm thanh chưa lưu được': () => setPartsUnsaved(true), 'ghi chú chưa lưu được': () => setNotesUnsaved(true) },
  end: { 'app họp đã tắt micro': () => { det.end = 'Zoom'; } },
  next: { 'cuộc họp khác đã bắt đầu (#398)': () => { const b = blankNote('Họp B'); state.notes.push(b); meet.apps = new Set(['Zoom']); det.end = 'Zoom'; det.next = { from: rec.noteId, apps: new Set(['Zoom']), b: b.id, app: 'Zoom' }; } },
};
describe('mỗi cảnh báo trong lúc ghi làm cửa sổ nổi khác bản ghi bình thường', () => {
  for (const [field, rows] of Object.entries(ALERTS)) for (const [k, set] of Object.entries(rows)) it(`${field}: ${k}`, async () => {
    await start('mic-tab'); const base = seen(); expect(base).not.toBe('');
    set(); syncCompanion(); expect(seen()).not.toBe(''); expect(seen()).not.toBe(base);
  });
});

/* ---------- App tự dừng ---------- */
/** says: dòng cửa sổ nổi phải nói */
const STOPS: Record<Exclude<StopReason, 'user'>, { says: string; source?: 'mic-tab'; stop: (n: any) => void | Promise<void> }> = {
  'mic-lost': { says: 'Microphone disconnected, recording stopped', stop: () => micLost() },
  'both-lost': { says: 'No microphone and no system audio, recording stopped', source: 'mic-tab', stop: () => { micLost(); expect(rec.active).toBe(true); tab.track.onended!(); } },
  'recorder-error': { says: 'Recording failed and stopped', stop: () => { media.recorder.onerror(new Event('error')); } },
  'max-length': { says: 'Time limit reached, recording stopped', stop: async () => { recCfg().maxMin = 60; rec.seconds = 3600; await tick(1100); } },
  silence: { says: 'Long silence, recording stopped', stop: async () => { silent(16); await tick(1100); } },
  calendar: { says: 'Calendar end time passed, recording stopped', stop: async n => { Object.assign(n, { calendar: true, date: '2026-10-02', start: '12:00', end: '13:00' }); silent(3); await tick(1100); } },
  sleep: { says: 'Computer went to sleep, recording stopped', stop: () => power() },
};
/** Cửa sổ nổi ngay sau khi người dùng bấm dừng */
async function byUser() { await start(); act('stop'); await tick(); const html = seen(); expect(html).toContain('Writing the notes'); act('later'); await tick(3000); closeModal(true); ui.reviewing = null; setFront('front'); return html; }
async function stopBy(k: keyof typeof STOPS, before: () => void | Promise<void> = () => {}) { const n = await start(STOPS[k].source); await before(); await STOPS[k].stop(n); expect(rec.active, 'chưa dừng').toBe(false); await tick(); return n; }
const REASONS = Object.keys(STOPS) as (keyof typeof STOPS)[];

describe('mỗi lần app tự dừng thì cửa sổ nổi nói lý do', () => {
  for (const k of REASONS) it(`${k}: khác lúc người dùng bấm dừng, ở lại tới khi bấm`, async () => {
    const user = await byUser(); const n = await stopBy(k); const said = STOPS[k].says;
    expect(seen()).not.toBe(user); expect(title()).toBe(said);
    // Lưu xong, chép xong: lý do vẫn còn, kết quả đi bằng thông báo macOS
    await tick(5000); expect(title()).toBe(said); expect(seen()).toContain('The recording is saved.');
    expect(companionDone(n, 'transcript')).toBe(false); expect(title()).toBe(said);
    act('later'); expect(seen()).toBe('');
  });
  for (const k of REASONS) it(`${k}: tóm tắt hay chép lời lỗi sau khi tự dừng`, async () => {
    for (const kind of ['summaryFail', 'transcriptFail'] as const) {
      const n = await stopBy(k); expect(trayCompanion().last).toBe('transcript'); const lost = k === 'mic-lost' || k === 'both-lost';
      expect(companionDone(n, kind)).toBe(!lost); expect(title() === STOPS[k].says).toBe(lost); expect(seen().includes('Try again')).toBe(!lost);
      act('later'); await tick(3000); closeModal(true); ui.reviewing = null;
    }
  });
  for (const k of REASONS) it(`${k}: bản ghi chưa lưu được (#405) thì cửa sổ nổi nói cả hai; lưu được thì còn lý do`, async () => {
    await stopBy(k, () => setNotesUnsaved(true)); await tick(600); setNotesUnsaved(true); await tick(600); expect(title()).toBe('This meeting is not saved yet'); expect(seen()).toContain(STOPS[k].says);
    setNotesUnsaved(false); await tick(600); expect(title()).toBe(STOPS[k].says);
  });
  it('mất micro và chưa lưu được trong lúc ghi: hiện cả hai cảnh báo', async () => { await start('mic-tab'); micLost(); setPartsUnsaved(true); syncCompanion(); expect(seen()).toContain('Microphone disconnected.'); expect(seen()).toContain('Not saved.'); });
  it('mỗi lý do một dòng riêng', () => { expect(new Set(REASONS.map(k => STOPS[k].says)).size).toBe(REASONS.length); });
  for (const k of ['silence', 'calendar'] as const) it(`${k}: đang hỏi "kết thúc?" mà không ai trả lời thì lý do thay câu hỏi`, async () => {
    await stopBy(k, () => { det.end = 'Zoom'; syncCompanion(); expect(title()).toBe('Did the meeting end?'); }); expect(title()).toBe(STOPS[k].says);
  });
  for (const k of REASONS) it(`${k}: người dùng đã ẩn cửa sổ nổi thì vẫn báo`, async () => { await stopBy(k, () => { act('hide'); expect(seen()).toBe(''); }); expect(title()).toBe(STOPS[k].says); });
  it('đã ẩn cửa sổ nổi: báo ngay lúc dừng, không chờ lưu xong file', async () => { await start(); act('hide'); expect(seen()).toBe(''); power(); expect(media.stopping).not.toBeNull(); expect(title()).toBe(STOPS.sleep.says); });
  for (const k of REASONS) it(`${k}: vừa rời cửa sổ chính thì vẫn báo; đang ở cửa sổ chính thì không`, async () => {
    await stopBy(k, () => { setFront('front'); setFront('blur'); }); expect(title()).toBe(STOPS[k].says); act('later'); await tick(3000); closeModal(true); ui.reviewing = null;
    await stopBy(k, () => setFront('front')); expect(seen()).toBe(''); setFront('hidden'); await tick(); expect(title()).not.toBe(STOPS[k].says);
  });
});
