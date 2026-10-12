import { freezeTime, mem, modalTitle, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { detectCfg } from '../../src/config/detect';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { det, END_WAIT_S, meet, onMicApps, renderDetect, shortApp, syncMeetingWatch } from '../../src/detect';
import { onClick } from '../../src/events/click';
import type { MeetingWatchEvent } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, recStop, recTogglePause, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* Đang ghi mà app họp nhả micro: thẻ “Cuộc họp có vẻ đã kết thúc” đếm ngược 30 giây rồi tự dừng ghi.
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

const CHROME = 'Google Chrome (có thể là Google Meet)';
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const click = (s: string) => { const el = $(s); expect(el).not.toBeNull(); onClick({ target: el, preventDefault() {} }); };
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
  det.card = null; det.seen = new Set();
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

describe('thẻ Cuộc họp có vẻ đã kết thúc', () => {
  it('app họp dùng micro từ lúc bắt đầu ghi rồi nhả: hiện thẻ đếm 30 giây, hết giờ tự dừng và xử lý như Dừng ghi', async () => {
    mic(CHROME); det.card = null; renderDetect();
    const n = await startRec();
    await vi.advanceTimersByTimeAsync(5000);
    mic();
    expect(det.card).toMatchObject({ kind: 'end', app: CHROME });
    expect($('#detect-title')?.textContent).toBe('Cuộc họp có vẻ đã kết thúc');
    expect($('#detect-left')?.textContent).toBe(String(END_WAIT_S));
    expect($('.detect-card [data-action="detect-dismiss"]')?.textContent).toBe('Ghi tiếp');
    expect($('.detect-card [data-action="rec-stop"]')?.textContent).toBe('Dừng ghi');
    await vi.advanceTimersByTimeAsync(10000);
    expect($('#detect-left')?.textContent).toBe('20');
    expect(rec.active).toBe(true);
    await vi.advanceTimersByTimeAsync(20000);
    expect(rec.active).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    // Giống bấm Dừng ghi khi tắt tự xử lý: lưu file rồi mở hộp Xem lại bản ghi
    expect(n.audio).toBeTruthy();
    expect(modalTitle()).toBe('Xem lại bản ghi');
    expect(toasts().some(t => t.includes(`Mình đã tự dừng ghi vì ${CHROME} đã tắt micro.`))).toBe(true);
    expect(det.card).toBeNull();
    expect($('#detect-root')?.innerHTML).toBe('');
  });

  it('hết giờ khi bật tự xử lý: chạy luồng tạo lời thoại và tóm tắt như Dừng ghi', async () => {
    state.settings.autoEnhance = true;
    const n = await startRec();
    mic('Zoom'); mic();
    await vi.advanceTimersByTimeAsync(END_WAIT_S * 1000 + 10);
    expect(rec.active).toBe(false);
    expect(n.audio).toBeTruthy();
    expect(modalTitle()).not.toBe('Xem lại bản ghi');
  });

  it('bấm Ghi tiếp: đóng thẻ, vẫn ghi; chỉ hỏi lại khi app đó lấy micro rồi nhả lần nữa', async () => {
    await startRec();
    mic('Zoom'); mic();
    click('.detect-card [data-action="detect-dismiss"]');
    expect(det.card).toBeNull();
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
    mic();
    expect(det.card).toBeNull();
    mic('Zoom'); expect(det.card).toBeNull();
    mic();
    expect(det.card).toMatchObject({ kind: 'end', app: 'Zoom' });
  });

  it('bấm Dừng ghi trên thẻ thì dừng ngay', async () => {
    const n = await startRec();
    mic('Zoom'); mic();
    click('.detect-card [data-action="rec-stop"]');
    expect(rec.active).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toBeTruthy();
    expect(det.card).toBeNull();
  });

  it('app họp lấy lại micro trong lúc đếm (rớt mạng, vào lại phòng): thẻ tự đóng, vẫn ghi', async () => {
    await startRec();
    mic('Microsoft Teams'); mic();
    await vi.advanceTimersByTimeAsync(12000);
    mic('Microsoft Teams');
    expect(det.card).toBeNull();
    await vi.advanceTimersByTimeAsync(60000);
    expect(rec.active).toBe(true);
  });

  it('còn app họp khác giữ micro thì chưa hỏi', async () => {
    await startRec();
    mic('Zoom', CHROME); mic(CHROME);
    expect(det.card).toBeNull();
    mic();
    expect(det.card).toMatchObject({ kind: 'end', app: CHROME });
  });

  it('đang tạm dừng ghi vẫn hiện thẻ, hết giờ thì dừng hẳn', async () => {
    await startRec();
    recTogglePause();
    mic('Zoom'); mic();
    expect(det.card).toMatchObject({ kind: 'end' });
    await vi.advanceTimersByTimeAsync(END_WAIT_S * 1000);
    expect(rec.active).toBe(false);
  });

  it('không theo dõi khi tắt App họp dùng micro, app nằm trong Không hỏi với, hay chưa ghi', async () => {
    mic('Zoom'); det.card = null; mic();
    expect(det.card).toBeNull();
    await startRec();
    detectCfg().muted = ['Zoom'];
    mic('Zoom'); mic();
    expect(det.card).toBeNull();
    detectCfg().muted = [];
    detectCfg().apps = false;
    mic('Zoom'); mic();
    expect(det.card).toBeNull();
  });

  it('tắt App họp dùng micro trong lúc đếm thì đóng thẻ, vẫn ghi', async () => {
    await startRec();
    mic('Zoom'); mic();
    detectCfg().apps = false; syncMeetingWatch();
    expect(det.card).toBeNull();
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
    expect($('[data-action="detect-mute"]')?.textContent).toBe('Không hỏi với Chrome');
  });
});
