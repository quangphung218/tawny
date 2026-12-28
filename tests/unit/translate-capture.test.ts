import { mem, mountApp } from './helpers/env';
import { FakeAudioContext, fakeStream, installMedia } from './helpers/media';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/* #287: dịch đi theo đường ghi thật (startCapture, recStop), không gọi thẳng hàm của live-translate.ts. Phần chép trực tiếp là giả. */
const h = vi.hoisted(() => ({ sink: null as any }));
vi.mock('../../src/recording/live-tap', () => ({
  liveOn: () => true, stopLiveTap() {}, finishLive: async () => ({ ok: true, lines: 1 }),
  startLiveTap: async (_c: unknown, _s: unknown, _st: unknown, sink: any) => { h.sink = sink; return { session: { ok: true, abort() {}, pause() {}, resume() {}, turns: [] } }; },
}));
vi.mock('../../src/transcript/whisper', async orig => ({ ...(await orig<any>()), whisperTranscribe: vi.fn(async () => {}) }));
vi.mock('../../src/data/audio-db', async () => ({ AudioDB: (await import('./helpers/audio-db')).fakeAudioDB(new Map()) }));

import { aiCfg } from '../../src/config/ai';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { models } from '../../src/desktop/model-status';
import { loadModels } from '../../src/desktop/whisper-models';
import { comp, setFront } from '../../src/detect/companion';
import { closeModal } from '../../src/overlays/modal';
import { media, recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';

class Ctx extends FakeAudioContext { createChannelMerger() { return { connect() {} }; } }
const ROW = { id: 'hy', file: 'hy.gguf', sizeMB: 1348, quality: 0, speed: 0, sha256: '', url: '', state: 'ready', have: 0, total: 0, active: false };
let n: ReturnType<typeof blankNote>; let calls: string[];
const say = (text: string, at: number) => { h.sink.onLine(['spk2', text, at, at + 1], 'them', 'en'); };
beforeEach(async () => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false; aiCfg().stt.provider = 'local-stt'; privCfg().persistAsked = true;
  Object.assign(recCfg(), { countdown: false, precheck: false, consentAsk: false, source: 'mic-tab', translate: true }); calls = [];
  (URL as any).createObjectURL = () => 'blob:x'; (URL as any).revokeObjectURL = () => {};
  installMedia({ default: 0.05 }); vi.stubGlobal('AudioContext', Ctx); (navigator.mediaDevices as any).getDisplayMedia = async () => fakeStream('tab', 0.05); await listMics();
  (window as any).tawny = { platform: 'darwin', notify() {}, popup: { show() {}, hide: () => { calls.push('hide'); }, live() {}, lines() {}, notify() {}, openMain() {}, onAction() {} },
    whisperModels: { list: async () => ({ models: [], bundled: null, free: 9e9, dir: '', ready: true, translate: { ...ROW } }), onProgress() {} },
    translate: { start: async () => { calls.push('start'); return true; }, line: (a: any) => { calls.push('line ' + a.text); return new Promise<string>(() => {}); }, abort: () => { calls.push('abort'); }, stop: () => { calls.push('stop'); } } };
  await loadModels(); n = blankNote('Họp'); state.notes.unshift(n); await startCapture(n, await getMic());
});
afterEach(async () => { if (rec.active) recStop('user', { silentReview: true }); await media.stopping; closeModal(true); if (comp.timer) clearInterval(comp.timer); Object.assign(comp, { timer: null, after: null, on: false, front: true }); models.list = null; delete (window as any).tawny; });

it('đã bật dịch từ trước: bắt đầu ghi là chạy server; whisper bận thì câu mới chờ, rảnh thì gửi', () => {
  expect(calls).toEqual(['start']); h.sink.onBusy(true); say('Hello.', 1); expect(calls).toEqual(['start']); h.sink.onBusy(false); expect(calls).toEqual(['start', 'line Hello.']);
});
it('dừng ghi khi cửa sổ nổi đang hiện và còn câu đang dịch: câu đó bị huỷ, server dừng, cửa sổ chuyển sang viết biên bản', () => {
  setFront('hidden'); say('Half way.', 1); expect(comp.on).toBe(true); calls = [];
  recStop('user', { silentReview: true }); expect(calls).toEqual(['abort', 'stop']); expect(comp.after?.state).toBe('busy'); expect(comp.on).toBe(true);
});
it('câu sau cho thấy câu trước chưa hết (#330): đổi dòng trong ghi chú đang ghi và dịch lại; dòng đã sửa hay ghi chú đã xoá thì không đổi', () => {
  const l: any = ['spk2', 'It is 100.', 1, 2]; h.sink.onLine(l, 'them', 'en'); calls = [];
  expect(h.sink.onFix(l, 'It is', 1.5)).toBe(true); expect(n.transcript.at(-1)).toEqual(['spk2', 'It is', 1, 1.5]); expect(calls).toEqual(['abort', 'line It is']);
  l[4] = 1; expect(h.sink.onFix(l, 'It', 1.2)).toBe(false); l.length = 4; state.notes = state.notes.filter((x: any) => x !== n); expect(h.sink.onFix(l, 'It', 1.2)).toBe(false); expect(l[1]).toBe('It is'); state.notes.unshift(n);
});
