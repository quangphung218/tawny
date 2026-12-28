import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeStream, installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { media, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* Linux (review #111): Chromium không thu được âm thanh của máy. Nguồn "Micro và âm thanh của máy" đã lưu (đồng bộ từ máy
   khác, sao lưu) thì capture chỉ ghi micro: không mở hộp chọn màn hình (getDisplayMedia), không gọi helper.
   Đối chứng: Windows cùng cấu hình vẫn thử getDisplayMedia, nên test đỏ nếu chặn ở chỗ khác. */

const db = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../../src/data/audio-db', () => ({
  AudioDB: {
    put: async (id: string, b: Blob) => { db.set(id, b); },
    get: async (id: string) => db.get(id),
    del: async (id: string) => { db.delete(id); },
    delPrefix: async () => {},
    clear: async () => { db.clear(); },
  },
}));

let getDisplayMedia: ReturnType<typeof vi.fn>;
let sysStart: ReturnType<typeof vi.fn>;

async function record(platform: 'linux' | 'win32', withHelper: boolean) {
  (window as any).tawny = { platform, ...(withHelper ? { sysAudio: { start: sysStart, stop: vi.fn(), onData: vi.fn(), onEnded: vi.fn() } } : {}) };
  const n: any = blankNote('Họp thử'); state.notes.unshift(n);
  await startCapture(n, (await getMic()) as unknown as FakeStream);
}

beforeEach(async () => {
  freezeTime(); mem.clear(); db.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().source = 'mic-tab';
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null, fromCard: false });
  Object.assign(media, { stream: null, display: null, sys: null, recorder: null, chunks: [], ctx: null, analyser: null });
  installMedia({ 'default': 0.05 });
  await listMics();
  getDisplayMedia = vi.fn(async () => fakeStream('tab', 0.05));
  (navigator.mediaDevices as any).getDisplayMedia = getDisplayMedia;
  sysStart = vi.fn(async () => ({ ok: false, kind: 'unsupported' }));
});
afterEach(async () => {
  if (rec.active) { recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers();
});

describe('Linux: nguồn mic-tab chỉ ghi micro', () => {
  it.each([false, true])('không gọi getDisplayMedia, không gọi helper (bridge có sysAudio: %s); vẫn ghi micro', async withHelper => {
    await record('linux', withHelper);
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(sysStart).not.toHaveBeenCalled();
    expect(rec.active).toBe(true);
    expect(media.display).toBeNull();
    expect(media.channels).toBe('');
  });
});

describe('đối chứng: Windows cùng cấu hình', () => {
  it('thử getDisplayMedia (bridge không có helper)', async () => {
    await record('win32', false);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(rec.active).toBe(true);
  });
  it('thử helper trước, helper không thu được thì getDisplayMedia', async () => {
    await record('win32', true);
    expect(sysStart).toHaveBeenCalledTimes(1);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
  });
});
