import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMedia, type FakeStream } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { setWindowShown } from '../../src/desktop/window-shown';
import { media, recStop, startCapture, meterSync } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

/* #140: bản desktop đặt backgroundThrottling: false nên requestAnimationFrame vẫn chạy 60 khung/giây khi cửa sổ ẩn.
   Thanh mức âm phải dừng vẽ khi ẩn, vẽ lại khi hiện; rec.timer vẫn đo tiếng (lastVoice) mỗi giây. */

vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async () => {}, get: async () => undefined, del: async () => {}, delPrefix: async () => {}, clear: async () => {} },
}));

/** rAF giả chạy như khi backgroundThrottling: false (không dừng khi ẩn): frame() gọi các callback đang chờ. */
let queue = new Map<number, FrameRequestCallback>(); let nextId = 1;
const frame = () => { const q = queue; queue = new Map(); q.forEach(cb => cb(0)); };
const frames = (n: number) => { for (let i = 0; i < n; i++) frame(); };
/** Số lần ghi style.transform lên thanh .lvl i */
let writes = 0;

async function startRec() {
  const n: any = blankNote('Họp thử'); state.notes.unshift(n);
  await startCapture(n, (await getMic()) as unknown as FakeStream);
  return n;
}

beforeEach(async () => {
  freezeTime(); mem.clear(); mountApp();
  replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; recCfg().countdown = false;
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, mode: null });
  Object.assign(media, { stream: null, display: null, recorder: null, chunks: [], ctx: null, analyser: null, raf: null });
  queue = new Map(); writes = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; queue.set(id, cb); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
  setWindowShown(true);
  installMedia({ 'default': 0.05 });
  await listMics();
  const lvl = document.createElement('div'); lvl.className = 'lvl';
  for (let i = 0; i < 5; i++) {
    const b = document.createElement('i'); const st = b.style; let v = '';
    Object.defineProperty(st, 'transform', { get: () => v, set: x => { v = x; writes++; } });
    lvl.append(b);
  }
  document.body.append(lvl);
});
afterEach(async () => {
  if (rec.active) { recStop('user', { silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
  setWindowShown(true);
  vi.stubGlobal('requestAnimationFrame', () => 0); vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.clearAllTimers(); vi.useRealTimers();
});

describe('thanh mức âm khi cửa sổ ẩn (#140)', () => {
  it('đang ghi mà cửa sổ ẩn: không vẽ khung nào; hiện lại thì vẽ tiếp', async () => {
    await startRec();
    frames(3);
    expect(writes).toBeGreaterThan(0);
    setWindowShown(false);
    writes = 0; frames(120);
    expect(writes).toBe(0);
    expect(queue.size).toBe(0);
    setWindowShown(true);
    frames(2);
    expect(writes).toBeGreaterThan(0);
  });

  it('cửa sổ ẩn: rec.timer vẫn đếm giờ và đo tiếng (lastVoice)', async () => {
    await startRec();
    setWindowShown(false); writes = 0;
    media.analyser.getByteTimeDomainData = (b: Uint8Array) => { b.fill(160); };
    media.lastVoice = 0;
    await vi.advanceTimersByTimeAsync(3000);
    expect(rec.seconds).toBe(3);
    expect(media.lastVoice).toBeGreaterThan(0);
    expect(writes).toBe(0);
  });

  it('bắt đầu ghi khi cửa sổ đang ẩn (tray, popup họp): không vẽ tới khi hiện', async () => {
    setWindowShown(false);
    await startRec();
    frames(10);
    expect(writes).toBe(0);
    setWindowShown(true);
    frames(1);
    expect(writes).toBeGreaterThan(0);
  });

  it('trang không có thanh mức âm (màn đang ghi #329): vòng vẽ dừng hẳn; thanh nổi ở màn khác hiện ra thì chạy lại', async () => {
    await startRec(); const lvl = document.querySelector('.lvl')!; document.querySelectorAll('.lvl').forEach(x => x.remove()); frames(3);
    expect(queue.size).toBe(0); meterSync(); expect(queue.size).toBe(0);
    document.body.append(lvl); meterSync(); frames(2);
    expect(queue.size).toBe(1);
  });

  it('hiện cửa sổ khi không ghi: không chạy vòng vẽ', async () => {
    await startRec();
    // Ngay sau khi dừng, trước khi recorder báo onstop và dọn media.analyser
    recStop('user', { silentReview: true });
    setWindowShown(false); setWindowShown(true);
    writes = 0; frames(5);
    expect(writes).toBe(0);
    expect(queue.size).toBe(0);
  });
});

