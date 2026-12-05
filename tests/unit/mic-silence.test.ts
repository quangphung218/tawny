import { freezeTime, mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, installMedia, type FakeStream, type MediaEnv } from './helpers/media';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { onClick } from '../../src/events/click';
import { closeModal } from '../../src/overlays/modal';
import { media, micTick, recStop, recTogglePause, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { micSilenceStart, micSilenceStep, QUIET_MS, QUIET_RMS, ZERO_MS } from '../../src/recording/mic-silence';

/* #67: micro gửi toàn số 0 (hay gần 0) trong lúc ghi thì báo trong vài giây, có tiếng lại thì ẩn */

vi.mock('../../src/data/audio-db', () => ({
  AudioDB: { put: async () => {}, get: async () => undefined, del: async () => {}, delPrefix: async () => {}, clear: async () => {} },
}));

describe('micSilenceStep: bộ đếm theo từng lần đo', () => {
  it('toàn số 0 qua hai lần đo cách ZERO_MS thì zero; có tiếng thì hết ngay', () => {
    const st = micSilenceStart();
    expect(micSilenceStep(st, 0, 0, 1000)).toBe('');
    expect(micSilenceStep(st, 0, 0, 1000 + ZERO_MS - 1)).toBe('');
    expect(micSilenceStep(st, 0, 0, 1000 + ZERO_MS)).toBe('zero');
    expect(micSilenceStep(st, 0.02, 0.01, 4000)).toBe('');
    // Đếm lại từ đầu sau khi có tiếng
    expect(micSilenceStep(st, 0, 0, 5000)).toBe('');
    expect(micSilenceStep(st, 0, 0, 7000)).toBe('zero');
  });

  // #137: Chromium canh setInterval theo lịch gốc. Đo trên Chromium: tick trễ 150 ms thì tick sau cách 849 ms, không trễ vẫn có
  // 997–998 ms. Lần đo thứ hai toàn số 0 phải báo ngay, không chờ thêm một tick (cảnh báo muộn 1 giây, 3,6 giây trên máy CI)
  it('hai tick liên tiếp của rec.timer cách nhau dưới 1000 ms (997, 849): báo ở tick thứ hai', () => {
    for (const gap of [997, 849]) {
      const st = micSilenceStart();
      expect(micSilenceStep(st, 0.02, 0.01, 10_000)).toBe('');
      expect(micSilenceStep(st, 0, 0, 11_000)).toBe('');
      expect(micSilenceStep(st, 0, 0, 11_000 + gap), `cách ${gap} ms`).toBe('zero');
    }
  });

  it('hai lần đo sát nhau (cửa sổ 0,7 s gần trùng nhau) chưa đủ để báo', () => {
    const st = micSilenceStart();
    expect(micSilenceStep(st, 0, 0, 1000)).toBe('');
    expect(micSilenceStep(st, 0, 0, 1200)).toBe('');
    expect(ZERO_MS).toBeGreaterThanOrEqual(500);
  });

  it('gần im (RMS < 0,0015 nhưng không phải 0) 60 giây thì quiet; phòng yên tĩnh có tiếng nền ≥ ngưỡng thì không báo', () => {
    const st = micSilenceStart(); const low = QUIET_RMS / 3;
    for (let t = 0; t < QUIET_MS; t += 1000) expect(micSilenceStep(st, low * 2, low, t)).toBe('');
    expect(micSilenceStep(st, low * 2, low, QUIET_MS)).toBe('quiet');
    const room = micSilenceStart();
    for (let t = 0; t <= QUIET_MS * 3; t += 1000) expect(micSilenceStep(room, QUIET_RMS * 3, QUIET_RMS, t)).toBe('');
  });
});

describe('ghi âm: cảnh báo micro im lặng', () => {
  let env: MediaEnv;
  const click = (action: string) => { const b = document.createElement('button'); b.dataset.action = action; document.body.appendChild(b); onClick({ target: b, preventDefault() {} }); b.remove(); };

  beforeEach(async () => {
    freezeTime(); mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false;
    privCfg().persistAsked = true; recCfg().countdown = false; recCfg().precheck = false; recCfg().source = 'mic';
    Object.assign(rec, { active: false, starting: false, paused: false, noteId: null, seconds: 0, mode: null, micWarn: '' });
    Object.assign(media, { stream: null, recorder: null, chunks: [], ctx: null, analyser: null, micAnalyser: null });
    env = installMedia({ 'default': 0.05 });
    await listMics();
  });
  afterEach(async () => {
    if (rec.active) { recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10); }
    closeModal(true); delete (window as any).tawny; vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  });

  async function record() {
    const n: any = blankNote('Họp'); state.notes.unshift(n); history.replaceState(null, '', '#/note/' + n.id);
    const s = (await getMic()) as unknown as FakeStream; await startCapture(n, s);
    expect(rec.active).toBe(true); return s;
  }
  const banner = () => document.querySelector('[data-mic-warn]');

  it('micro gửi số 0: banner hiện trong 3 giây ở pane lời thoại; có tiếng lại thì ẩn', async () => {
    const s = await record();
    await vi.advanceTimersByTimeAsync(2000);
    expect(banner()).toBeNull();
    s.level = 0;
    await vi.advanceTimersByTimeAsync(3000);
    expect(rec.micWarn).toBe('zero');
    expect(banner()?.getAttribute('data-mic-warn')).toBe('zero');
    expect(banner()?.textContent).toContain('The microphone is sending pure silence');
    // Web: không có bridge nên chỉ có Đổi micro
    expect(banner()?.querySelector('[data-action="mic-open-privacy"]')).toBeNull();
    expect(banner()?.querySelector('a[href="#/settings#mic"]')).not.toBeNull();
    s.level = 0.05;
    await vi.advanceTimersByTimeAsync(1000);
    expect(rec.micWarn).toBe('');
    expect(banner()).toBeNull();
  });

  it('desktop: nút Quyền micro và Cài đặt âm thanh gọi bridge; trên thanh ghi khi ở màn khác', async () => {
    const api = { platform: 'darwin', openMicSettings: vi.fn(async () => true), openSoundSettings: vi.fn(async () => true) };
    (window as any).tawny = api;
    const s = await record(); s.level = 0;
    history.replaceState(null, '', '#/home'); window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.advanceTimersByTimeAsync(4000);
    const bar = document.querySelector('#recbar-root [data-mic-warn]');
    expect(bar).not.toBeNull();
    expect(bar!.classList.contains('is-bar')).toBe(true);
    click('mic-open-privacy'); click('mic-open-sound');
    expect(api.openMicSettings).toHaveBeenCalledTimes(1); expect(api.openSoundSettings).toHaveBeenCalledTimes(1);
  });

  it('context không chạy (suspended): không báo, dù analyser đọc ra 0', async () => {
    const s = await record(); s.level = 0;
    (media.ctx as FakeAudioContext).state = 'suspended';
    await vi.advanceTimersByTimeAsync(5000);
    expect(rec.micWarn).toBe('');
    (media.ctx as FakeAudioContext).state = 'running';
    await vi.advanceTimersByTimeAsync(1000);
    expect(rec.micWarn).toBe('');
    await vi.advanceTimersByTimeAsync(2000);
    expect(rec.micWarn).toBe('zero');
  });

  it('tạm dừng: ẩn cảnh báo, không đo; tiếp tục thì đếm lại từ 0', async () => {
    const s = await record(); s.level = 0;
    await vi.advanceTimersByTimeAsync(4000);
    expect(rec.micWarn).toBe('zero');
    recTogglePause();
    expect(rec.micWarn).toBe(''); expect(banner()).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(rec.micWarn).toBe('');
    recTogglePause();
    await vi.advanceTimersByTimeAsync(1000);
    expect(rec.micWarn).toBe('');
    await vi.advanceTimersByTimeAsync(2000);
    expect(rec.micWarn).toBe('zero');
  });

  it('dừng ghi: xoá cảnh báo và analyser của micro', async () => {
    const s = await record(); s.level = 0;
    await vi.advanceTimersByTimeAsync(4000);
    recStop({ silentReview: true }); await vi.advanceTimersByTimeAsync(10);
    expect(rec.micWarn).toBe(''); expect(media.micAnalyser).toBeNull();
  });

  it('âm thanh của máy lỗi khi trộn (nhánh dự phòng): analyser micro dựng lại trên context mới, không đọc context đã đóng', async () => {
    recCfg().source = 'mic-tab';
    // getDisplayMedia trả track tab; createChannelMerger không có trên context giả nên trộn lỗi → nhánh catch dựng lại
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: vi.fn(async () => ({ getAudioTracks: () => [{ stop() {}, onended: null }], getTracks: () => [{ stop() {}, onended: null }] })) });
    const s = await record();
    const ctxs = FakeAudioContext.instances;
    expect(ctxs[ctxs.length - 1]).toBe(media.ctx);
    expect(ctxs.some(c => c !== media.ctx && c.state === 'closed')).toBe(true);
    expect(media.micAnalyser).toBeTruthy();
    s.level = 0;
    await vi.advanceTimersByTimeAsync(4000);
    expect(rec.micWarn).toBe('zero');
    s.level = 0.05;
    await vi.advanceTimersByTimeAsync(1000);
    expect(rec.micWarn).toBe('');
  });

  it('ghi mẫu (không có micro): không báo', () => {
    rec.mode = 'sample'; media.micAnalyser = null; rec.micWarn = 'zero';
    micTick(10_000);
    expect(rec.micWarn).toBe('');
  });
});
