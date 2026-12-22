import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { detectCfg, setMeetChoice } from '../../src/config/detect';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { det, END_ASK_MS, meet, shortApp, syncMeetingWatch } from '../../src/detect';
import type { MeetingWatchEvent, PopupAction, PopupView } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, recStop, recTogglePause, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* #288: đang ghi mà app họp nhả micro thì chờ 3 giây rồi hỏi trên thanh ghi gọn, không tự dừng.
   Bộ theo dõi micro giả (window.tawny.meetingDetect) và đồng hồ giả. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async (prefix: string) => { [...db.keys()].filter(k => k.startsWith(prefix)).forEach(k => db.delete(k)); },
    clear: async () => { db.clear(); },
  },
}));

const CHROME = 'Google Chrome';
let view: PopupView | null = null; let act: (a: PopupAction) => void = () => {};
/** App họp đang được hỏi đã kết thúc trên thanh ghi gọn; '' khi không hỏi hay không có thanh */
const asking = () => (view?.kind === 'bar' ? view.end : '');
let push: (ev: MeetingWatchEvent) => void = () => {};
/** Main báo danh sách app họp đang dùng micro */
const mic = (...apps: string[]) => push({ status: 'watching', apps });

async function startRec() {
  const n: any = blankNote('Họp thử'); state.notes.unshift(n);
  await startCapture(n, (await getMic()) as unknown as FakeStream);
  return n;
}

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(proc, { noteId: null, stage: '', detail: '' });
  clearInterval(det.barTimer);
  Object.assign(det, { card: null, seen: new Set(), auto: new Set(), loose: new Set(), calAt: new Map(), endTimer: null, popup: false, hold: false, bar: null, end: '', barKey: '', barTimer: null });
  Object.assign(meet, { on: false, status: 'off', apps: new Set(), left: new Map() }); view = null;
  installMedia({ 'default': 0.05 });
  await listMics();
  (window as any).tawny = { platform: 'darwin', popup: { show: (v: PopupView) => { view = v; }, hide: () => { view = null; }, live() {}, notify() {}, openMain() {}, onAction: (cb: typeof act) => { act = cb; } }, meetingDetect: { watch: vi.fn(async (on: boolean, cb?: (ev: MeetingWatchEvent) => void) => { if (on && cb) push = cb; return { status: on ? 'watching' : 'off', apps: [] }; }) } };
  syncMeetingWatch(); await Promise.resolve(); await Promise.resolve();
});
afterEach(async () => {
  if (rec.active) { recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers();
});

describe('app họp nhả micro khi đang ghi', () => {
  it('sau 3 giây thanh ghi gọn hỏi, bản ghi vẫn chạy; Dừng ghi thì dừng', async () => {
    mic(CHROME); const n = await startRec(); await vi.advanceTimersByTimeAsync(5000);
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS - 100);
    expect(asking()).toBe('');
    await vi.advanceTimersByTimeAsync(100);
    expect(asking()).toBe(CHROME); expect(rec.active).toBe(true);
    act('stop'); await vi.advanceTimersByTimeAsync(10);
    expect(rec.active).toBe(false); expect(n.audio).toBeTruthy(); expect(view).toBeNull();
  });

  it('dừng ghi rồi ghi ghi chú khác trong 3 giây chờ, hay khi đang hỏi: bản ghi mới không bị hỏi', async () => {
    for (const wait of [1000, END_ASK_MS + 100]) {
      mic(CHROME); await startRec(); await vi.advanceTimersByTimeAsync(1000);
      mic(); await vi.advanceTimersByTimeAsync(wait);
      recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
      await startRec(); await vi.advanceTimersByTimeAsync(END_ASK_MS + 500);
      expect(rec.active).toBe(true); expect(det.end, `chờ ${wait}`).toBe(''); expect(asking()).toBe('');
      recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    }
  });

  it('Ghi tiếp: bỏ câu hỏi, vẫn ghi; app nhả micro lần sau thì hỏi lại', async () => {
    await startRec(); mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Zoom');
    act('keep'); await vi.advanceTimersByTimeAsync(10_000);
    expect([asking(), rec.active]).toEqual(['', true]);
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Zoom');
  });

  it('app lấy lại micro trước 3 giây thì không hỏi; sau khi đã hỏi thì câu hỏi tự mất', async () => {
    await startRec();
    mic('Microsoft Teams'); mic(); await vi.advanceTimersByTimeAsync(2000);
    mic('Microsoft Teams'); await vi.advanceTimersByTimeAsync(60_000);
    expect(asking()).toBe('');
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS); expect(asking()).toBe('Microsoft Teams');
    mic('Microsoft Teams'); expect([asking(), rec.active]).toEqual(['', true]);
  });

  it('không ai trả lời: bản ghi tự dừng theo mốc im lặng trong Cài đặt', async () => {
    recCfg().silenceMin = 2; await startRec();
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS + 60_000);
    expect([asking(), rec.active]).toEqual(['Zoom', true]);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect([rec.active, view]).toEqual([false, null]);
  });

  it('không ai trả lời và tắt tự dừng khi im lặng: vẫn ghi', async () => {
    recCfg().silenceMin = 0; await startRec();
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect([asking(), rec.active]).toEqual(['Zoom', true]);
  });

  // Câu hỏi luôn ở thanh ghi gọn, kể cả khi thẻ nổi tắt; ghi từ chỗ khác thì thanh chỉ hiện trong lúc hỏi
  for (const fromCard of [true, false]) for (const popup of [true, false]) {
    it(`ghi từ ${fromCard ? 'thẻ' : 'chỗ khác'}, thẻ nổi ${popup ? 'bật' : 'tắt'}: hỏi trên thanh ghi gọn`, async () => {
      detectCfg().popup = popup; const n = await startRec();
      if (fromCard) det.bar = { noteId: n.id, app: 'Zoom' };
      mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
      expect(asking()).toBe('Zoom');
      act('keep'); expect(view?.kind).toBe(fromCard ? 'bar' : undefined);
    });
  }

  it('tự bấm Dừng ghi trong lúc chờ: không hỏi nhầm ở bản ghi mới', async () => {
    await startRec(); mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(1000);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    await startRec(); await vi.advanceTimersByTimeAsync(60_000);
    expect([asking(), rec.active]).toEqual(['', true]);
  });

  it('còn app họp khác giữ micro thì chưa hỏi', async () => {
    await startRec(); mic('Zoom', CHROME); mic(CHROME); await vi.advanceTimersByTimeAsync(60_000);
    expect(asking()).toBe('');
    mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS); expect(asking()).toBe(CHROME);
  });

  it('đang tạm dừng ghi vẫn hỏi', async () => {
    await startRec(); recTogglePause(); mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Zoom');
  });

  it('app đặt Không ghi: không hỏi, và đang giữ micro cũng không chặn câu hỏi cho app khác', async () => {
    await startRec(); setMeetChoice('Zoom', 'never');
    mic('Zoom'); mic(); await vi.advanceTimersByTimeAsync(60_000); expect(asking()).toBe('');
    mic('Zoom', CHROME); mic('Zoom'); await vi.advanceTimersByTimeAsync(END_ASK_MS); expect(asking()).toBe(CHROME);
  });

  it('tắt Hỏi khi có cuộc họp, cả trong lúc chờ: không hỏi', async () => {
    await startRec(); mic('Zoom'); mic(); detectCfg().on = false; syncMeetingWatch();
    await vi.advanceTimersByTimeAsync(60_000);
    expect([asking(), rec.active]).toEqual(['', true]);
  });

  it('trình duyệt đang ghi cuộc họp có link Meet: câu hỏi ghi Google Meet', async () => {
    const n = await startRec(); n.meetApp = 'Google Meet';
    mic(CHROME); mic(); await vi.advanceTimersByTimeAsync(END_ASK_MS);
    expect(asking()).toBe('Google Meet');
  });
});

it('shortApp bỏ tên hãng', () => {
  expect(['Google Chrome', 'Microsoft Teams', 'Zoom'].map(shortApp)).toEqual(['Chrome', 'Teams', 'Zoom']);
});
