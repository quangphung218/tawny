import { mem, modalTitle, mountApp } from './helpers/env';
import { installMedia } from './helpers/media';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #330: các đường dừng ghi trong recording/capture.ts gọi lượt chép lại cả file khi lời thoại trực tiếp có phần của model nhanh. */
const h = vi.hoisted(() => ({ db: new Map<string, Blob>(), full: false, redo: vi.fn(), finished: 0 }));
vi.mock('../../src/recording/live-tap', () => ({
  liveOn: () => true, stopLiveTap: () => {},
  startLiveTap: async (_c: unknown, _s: unknown, _st: unknown, sink: any) => { sink.onLine(['me', 'xin chào', 0, 1]); return { session: { abort() {}, pause() {}, resume() {} } }; },
  finishLive: async () => { h.finished++; return { ok: true, lines: 1, redo: true }; },
}));
vi.mock('../../src/transcript/whisper', async orig => ({ ...(await orig<any>()), whisperTranscribe: h.redo }));
vi.mock('../../src/data/audio-db', async () => {
  const db = (await import('./helpers/audio-db')).fakeAudioDB(h.db);
  return { AudioDB: { ...db, putDurable: async (id: string, b: Blob) => { if (h.full && !id.startsWith('pending')) throw new Error('full'); await db.putDurable(id, b); } } };
});

import { aiCfg } from '../../src/config/ai';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { closeModal } from '../../src/overlays/modal';
import { media, micLost, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { needsRedo } from '../../src/transcript/live';

let n: any;
const wait = (f: () => boolean) => vi.waitFor(() => { if (!f()) throw new Error('chưa xong'); }, { timeout: 2000, interval: 5 });
const saved = () => wait(() => !!n.audio && !media.stopping && h.finished > 0);
const again = [expect.any(String), { confirmed: true, bg: true }];
beforeEach(async () => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false; aiCfg().stt.provider = 'local-stt';
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().precheck = false; recCfg().source = 'mic';
  h.db.clear(); h.full = false; h.redo.mockClear(); h.finished = 0;
  (URL as any).createObjectURL = () => 'blob:x'; (URL as any).revokeObjectURL = () => {};
  installMedia({ default: 0.05 }); await listMics(); n = blankNote('Họp'); state.notes.unshift(n);
});
// Không gọi vi.unstubAllGlobals: nó gỡ cả localStorage giả của helpers/env, mọi lần lưu sau đó hỏng
afterEach(async () => { if (rec.active) recStop('user', { silentReview: true }); await media.stopping; closeModal(true); });

describe('dừng ghi', () => {
  it('micro bị rút: không có hộp Xem lại, vẫn chép lại cả file', async () => {
    await startCapture(n, await getMic()); micLost(); await saved(); await wait(() => h.redo.mock.calls.length > 0);
    expect(h.redo.mock.calls).toEqual([again]); expect(needsRedo(n)).toBe(true); expect(modalTitle()).toBe('Microphone disconnected');
  });
  it('đóng hộp Xem lại mà không lưu: chép lại cả file', async () => {
    await startCapture(n, await getMic()); recStop('user'); await saved(); await wait(() => !!modalTitle());
    expect(h.redo).not.toHaveBeenCalled(); closeModal(true); expect(h.redo.mock.calls).toEqual([again]);
  });
  it('file ghi âm không lưu được: không chép lại từ file cũ của ghi chú', async () => {
    n.audio = { id: 'a-cu', mime: 'audio/webm', size: 1, duration: 5, createdAt: 1 }; h.full = true;
    await startCapture(n, await getMic()); recStop('user', { silentReview: true }); await wait(() => h.finished > 0 && !media.stopping && n.tsource === 'whisper-local');
    expect(needsRedo(n)).toBe(false); expect(n.whisperQueue).toBeUndefined(); expect(h.redo).not.toHaveBeenCalled();
  });
  it('ghi đè bản ghi cũ: khoảng đã xoá và lựa chọn xoá file của bản cũ không áp cho bản mới', async () => {
    n.tGone = [[0, 9]]; n.trackLang = { them: [{ from: 40, lang: 'en' }] }; n.whisperQueue = { redo: 'a-cu', drop: true, at: 1 };
    await startCapture(n, await getMic()); expect(n.tGone).toBeUndefined(); expect(n.trackLang).toBeUndefined(); expect(n.whisperQueue).toBeUndefined();
  });
});
