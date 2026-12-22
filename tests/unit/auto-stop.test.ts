import { freezeTime, mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, fakeStream, installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { todayISO } from '../../src/core/clock';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { PowerEvent } from '../../src/platform/bridge';
import { proc } from '../../src/processing';
import { media, recStart, recStop, recTogglePause, startCapture, sysAudioMixFailText } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* Tự dừng ghi khi im lặng lâu, quá giờ kết thúc trong lịch, máy ngủ/thức.
   requestAnimationFrame không chạy (helpers/env): giống cửa sổ chính đang ẩn, chỉ còn rec.timer đo tiếng. */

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

// Chạy hàng trăm nhịp rec.timer giả; khi cả bộ test chạy song song có thể quá 5 giây mặc định
vi.setConfig({ testTimeout: 20_000 });
const MIN = 60000;
let power: (ev: PowerEvent) => void = () => {};
/** Analyser nghe thấy tiếng (true) hay im lặng (false) */
function voice(on: boolean) { media.analyser.getByteTimeDomainData = (b: Uint8Array) => { b.fill(on ? 160 : 128); }; }

async function startRec(extra: Record<string, any> = {}) {
  const n: any = Object.assign(blankNote('Họp thử'), extra); state.notes.unshift(n);
  await startCapture(n, (await getMic()) as unknown as FakeStream);
  return n;
}
const has = (s: string) => toasts().some(t => t.includes(s));
const SILENT = (m: number) => `Stopped automatically after ${m} minutes of silence.`;
const CAL = 'Stopped automatically: the meeting’s calendar end time has passed and it’s quiet.';
const SLEEP = 'Stopped and saved because the computer went to sleep.';

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null });
  Object.assign(proc, { noteId: null, stage: '', detail: '' });
  installMedia({ 'default': 0.05 });
  await listMics();
  (window as any).tawny = { platform: 'darwin', power: { onEvent: vi.fn((cb: (ev: PowerEvent) => void) => { power = cb; }) } };
});
afterEach(async () => {
  if (rec.active) { recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers();
});

describe('im lặng lâu', () => {
  it('mặc định 15 phút: quá 15 phút không có tiếng thì dừng thẳng, không hỏi, có toast', async () => {
    expect(recCfg().silenceMin).toBe(15);
    const n = await startRec(); voice(false);
    await vi.advanceTimersByTimeAsync(15 * MIN);
    expect(rec.active).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(rec.active).toBe(false);
    expect(document.querySelector('#sil-left')).toBeNull();
    expect(has(SILENT(15))).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toBeTruthy();
  });

  it('người dùng chọn mức khác trong Cài đặt thì dùng mức đó', async () => {
    recCfg().silenceMin = 10;
    await startRec(); voice(false);
    await vi.advanceTimersByTimeAsync(10 * MIN + 2000);
    expect(rec.active).toBe(false);
    expect(has(SILENT(10))).toBe(true);
  });

  it('không có requestAnimationFrame (cửa sổ ẩn): rec.timer vẫn đo tiếng, có người nói thì không dừng', async () => {
    const raf = vi.fn(() => 0); vi.stubGlobal('requestAnimationFrame', raf);
    recCfg().silenceMin = 2;
    await startRec(); voice(true);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(rec.active).toBe(true);
    // levelLoop chỉ chạy một nhịp lúc bắt đầu, không có khung hình nào sau đó
    expect(raf).toHaveBeenCalledTimes(1);
    voice(false);
    await vi.advanceTimersByTimeAsync(2 * MIN + 2000);
    expect(rec.active).toBe(false);
    expect(has(SILENT(2))).toBe(true);
  });

  it('tạm dừng quá 15 phút rồi ghi tiếp: không dừng ngay, chỉ dừng sau 15 phút im lặng tính từ lúc ghi tiếp', async () => {
    await startRec(); voice(false);
    recTogglePause();
    await vi.advanceTimersByTimeAsync(20 * MIN);
    expect(rec.active).toBe(true);
    recTogglePause();
    await vi.advanceTimersByTimeAsync(2000);
    expect(rec.active).toBe(true);
    await vi.advanceTimersByTimeAsync(15 * MIN - 4000);
    expect(rec.active).toBe(true);
    expect(has(SILENT(15))).toBe(false);
    await vi.advanceTimersByTimeAsync(4000);
    expect(rec.active).toBe(false);
    expect(has(SILENT(15))).toBe(true);
  });

  it('tắt tự dừng khi im lặng thì ghi tiếp', async () => {
    recCfg().silenceMin = 0;
    await startRec(); voice(false);
    await vi.advanceTimersByTimeAsync(16 * MIN);
    expect(rec.active).toBe(true);
  });
});

describe('ghi chú gắn lịch quá giờ kết thúc', () => {
  // Đồng hồ giả: 13:45
  it('quá giờ kết thúc 5 phút và 2 phút gần nhất không có tiếng thì dừng', async () => {
    const n = await startRec({ calendar: true, date: todayISO(), start: '13:00', end: '13:45' }); voice(false);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(rec.active).toBe(true);
    await vi.advanceTimersByTimeAsync(MIN + 1000);
    expect(rec.active).toBe(false);
    expect(has(CAL)).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toBeTruthy();
  });

  it('đã quá giờ nhưng còn tiếng thì ghi tiếp; im 2 phút thì dừng', async () => {
    await startRec({ calendar: true, date: todayISO(), start: '13:00', end: '13:30' }); voice(true);
    await vi.advanceTimersByTimeAsync(3 * MIN);
    expect(rec.active).toBe(true);
    voice(false);
    await vi.advanceTimersByTimeAsync(2 * MIN - 1000);
    expect(rec.active).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(rec.active).toBe(false);
    expect(has(CAL)).toBe(true);
  });

  it('ghi chú không gắn lịch hay lịch ngày khác thì không dùng giờ kết thúc', async () => {
    await startRec({ calendar: false, date: todayISO(), end: '13:00' }); voice(false);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(rec.active).toBe(true);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    await startRec({ calendar: true, date: '2026-10-01', end: '13:00' }); voice(false);
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(rec.active).toBe(true);
    expect(has(CAL)).toBe(false);
  });

  // #304: end 00:00 nhỏ hơn start; ghi chú cũ không có endDate
  it.each([['ghi chú cũ', {}], ['có ngày kết thúc', { endDate: '2026-10-03' }]])('kết thúc lúc 00:00, %s: im lặng trong giờ họp không dừng, quá 00:05 mới dừng', async (_name, extra) => {
    recCfg().silenceMin = 0; vi.setSystemTime(new Date('2026-10-02T23:50:00'));
    await startRec({ calendar: true, date: '2026-10-02', start: '22:23', end: '00:00', ...extra }); voice(false);
    await vi.advanceTimersByTimeAsync(10 * MIN + 5 * MIN);
    expect(rec.active).toBe(true);
    expect(has(CAL)).toBe(false);
    await vi.advanceTimersByTimeAsync(MIN + 1000);
    expect(rec.active).toBe(false);
    expect(has(CAL)).toBe(true);
  });
});

describe('trộn âm lỗi', () => {
  it('không trộn được âm thanh máy: analyser nghe micro, còn tiếng thì qua silenceMin vẫn ghi', async () => {
    recCfg().source = 'mic-tab'; recCfg().silenceMin = 2;
    (navigator.mediaDevices as any).getDisplayMedia = vi.fn(async () => fakeStream('tab', 0.05));
    (FakeAudioContext.prototype as any).createChannelMerger = () => { throw new Error('merger'); };
    try {
      await startRec();
      expect(has(sysAudioMixFailText())).toBe(true);
      expect(media.analyser).toBeTruthy();
      voice(true);
      await vi.advanceTimersByTimeAsync(3 * MIN);
      expect(rec.active).toBe(true);
      expect(has(SILENT(2))).toBe(false);
    } finally { delete (FakeAudioContext.prototype as any).createChannelMerger; }
  });

  it('không tạo được analyser: không tự dừng vì im lặng hay quá giờ lịch', async () => {
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no audio'); } });
    recCfg().silenceMin = 2;
    await startRec({ calendar: true, date: todayISO(), start: '13:00', end: '13:30' });
    expect(media.analyser).toBeNull();
    await vi.advanceTimersByTimeAsync(20 * MIN);
    expect(rec.active).toBe(true);
    expect(has(SILENT(2))).toBe(false);
    expect(has(CAL)).toBe(false);
  });
});

describe('máy ngủ', () => {
  it.each(['suspend', 'resume'] as PowerEvent[])('%s khi đang ghi thật: dừng, lưu file và báo', async ev => {
    const n = await startRec();
    expect((window as any).tawny.power.onEvent).toHaveBeenCalled();
    power(ev);
    expect(rec.active).toBe(false);
    expect(has(SLEEP)).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    expect(n.audio).toBeTruthy();
  });

  it('không ghi hay đang chạy lời thoại mẫu thì bỏ qua', async () => {
    await startRec(); recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    power('suspend');
    expect(has(SLEEP)).toBe(false);
    const n: any = blankNote('Mẫu'); state.notes.unshift(n);
    await recStart(n.id, { sample: true, confirmed: true });
    power('suspend');
    expect(rec.active).toBe(true);
    expect(has(SLEEP)).toBe(false);
  });
});
