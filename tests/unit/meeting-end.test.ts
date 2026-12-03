import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { detectCfg } from '../../src/config/detect';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { det, END_STOP_MS, meet, onMicApps, renderDetect, shortApp, syncMeetingWatch } from '../../src/detect';
import type { MeetingWatchEvent } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, recStop, recTogglePause, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* Đang ghi mà app họp nhả micro: chờ 3 giây rồi tự dừng ghi, không hiện thẻ.
   Bộ theo dõi micro giả (window.cuNot.meetingDetect) và đồng hồ giả. */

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

const CHROME = 'Google Chrome (maybe Google Meet)';
const $ = (s: string) => document.querySelector<HTMLElement>(s);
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
  det.card = null; det.seen = new Set(); det.endTimer = null;
  Object.assign(meet, { on: false, status: 'off', apps: new Set() });
  installMedia({ 'default': 0.05 });
  await listMics();
  (window as any).cuNot = { platform: 'darwin', meetingDetect: { watch: vi.fn(async (on: boolean, cb?: (ev: MeetingWatchEvent) => void) => { if (on && cb) push = cb; return { status: on ? 'watching' : 'off', apps: [] }; }) } };
  syncMeetingWatch(); await Promise.resolve(); await Promise.resolve();
});
afterEach(async () => {
  if (rec.active) { recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  delete (window as any).cuNot; vi.clearAllTimers(); vi.useRealTimers();
});

const autoStopped = (app: string) => toasts().some(t => t.includes(`Recording stopped because ${app} turned off the mic.`));

describe('tự dừng ghi khi app họp nhả micro', () => {
  it('app họp dùng micro từ lúc bắt đầu ghi rồi nhả: không hiện thẻ, sau 3 giây tự dừng và xử lý như Dừng ghi', async () => {
    mic(CHROME); det.card = null; renderDetect();
    const n = await startRec();
    await vi.advanceTimersByTimeAsync(5000);
    mic();
    expect(det.card).toBeNull();
    expect($('#detect-root .detect-card')).toBeNull();
    await vi.advanceTimersByTimeAsync(END_STOP_MS - 100);
    expect(rec.active).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(rec.active).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    // Giống bấm Dừng ghi khi tắt tự xử lý: lưu file rồi mở hộp Xem lại bản ghi
    expect(n.audio).toBeTruthy();
    expect(modalTitle()).toBe('Review recording');
    expect(autoStopped(CHROME)).toBe(true);
    expect($('#detect-root .detect-card')).toBeNull();
  });

  it('hết giờ khi bật tự xử lý: chạy luồng tạo lời thoại và tóm tắt như Dừng ghi', async () => {
    state.settings.autoEnhance = true;
    const n = await startRec();
    mic('Zoom'); mic();
    await vi.advanceTimersByTimeAsync(END_STOP_MS + 10);
    expect(rec.active).toBe(false);
    expect(n.audio).toBeTruthy();
    expect(modalTitle()).not.toBe('Review recording');
  });

  it('app họp lấy lại micro ở giây thứ 2 (rớt mạng, vào lại phòng): huỷ hẹn, vẫn ghi', async () => {
    await startRec();
    mic('Microsoft Teams'); mic();
    await vi.advanceTimersByTimeAsync(2000);
    mic('Microsoft Teams');
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
    expect(autoStopped('Microsoft Teams')).toBe(false);
    // Nhả lần nữa thì hẹn lại từ đầu
    mic();
    await vi.advanceTimersByTimeAsync(END_STOP_MS);
    expect(rec.active).toBe(false);
  });

  it('tự bấm Dừng ghi trong lúc chờ: huỷ hẹn, không dừng nhầm bản ghi mới', async () => {
    await startRec();
    mic('Zoom'); mic();
    await vi.advanceTimersByTimeAsync(1000);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    await startRec();
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
    expect(autoStopped('Zoom')).toBe(false);
  });

  it('còn app họp khác giữ micro thì chưa dừng', async () => {
    await startRec();
    mic('Zoom', CHROME); mic(CHROME);
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
    mic();
    await vi.advanceTimersByTimeAsync(END_STOP_MS);
    expect(rec.active).toBe(false);
    expect(autoStopped(CHROME)).toBe(true);
  });

  it('đang tạm dừng ghi vẫn đếm, hết giờ thì dừng hẳn', async () => {
    await startRec();
    recTogglePause();
    mic('Zoom'); mic();
    await vi.advanceTimersByTimeAsync(END_STOP_MS);
    expect(rec.active).toBe(false);
  });

  it('app nằm trong Không hỏi với không làm dừng; app đó đang giữ micro cũng không chặn dừng', async () => {
    await startRec();
    detectCfg().muted = ['Zoom'];
    mic('Zoom'); mic();
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
    mic('Zoom', CHROME); mic('Zoom');
    await vi.advanceTimersByTimeAsync(END_STOP_MS);
    expect(rec.active).toBe(false);
  });

  it('không theo dõi khi tắt App họp dùng micro hay chưa ghi', async () => {
    mic('Zoom'); det.card = null; mic();
    await vi.advanceTimersByTimeAsync(60000);
    await startRec();
    expect(rec.active).toBe(true);
    detectCfg().apps = false;
    mic('Zoom'); mic();
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
  });

  it('tắt App họp dùng micro trong lúc chờ thì huỷ hẹn, vẫn ghi', async () => {
    await startRec();
    mic('Zoom'); mic();
    detectCfg().apps = false; syncMeetingWatch();
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
  });
});

describe('nhãn nút Không hỏi với', () => {
  it('dùng tên app ngắn, không tràn khỏi thẻ', () => {
    expect(shortApp(CHROME)).toBe('Chrome');
    expect(shortApp('Microsoft Teams')).toBe('Teams');
    expect(shortApp('Zoom')).toBe('Zoom');
    onMicApps([CHROME]);
    renderDetect();
    expect($('[data-action="detect-mute"]')?.textContent).toBe('Don’t ask for Chrome');
  });
});
