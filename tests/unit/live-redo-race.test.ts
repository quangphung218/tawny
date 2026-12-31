import { mem, modalTitle, mountApp } from './helpers/env';
import { installMedia } from './helpers/media';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #330: ghi đè hay xoá ghi chú trong lúc lượt chép lại cả file còn đang giải mã file ghi âm. */
const h = vi.hoisted(() => ({ db: new Map<string, Blob>(), full: false, finished: 0 }));
vi.mock('../../src/recording/live-tap', () => ({
  liveOn: () => true, stopLiveTap: () => {},
  startLiveTap: async (_c: unknown, _s: unknown, _st: unknown, sink: any) => { sink.onLine(['me', 'xin chào', 0, 1]); return { session: { abort() {}, pause() {}, resume() {} } }; },
  finishLive: async () => { h.finished++; return { ok: true, lines: 1, redo: true }; },
}));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => true }));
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
import { proc } from '../../src/processing';
import { whisperRunning, whisperTranscribe } from '../../src/transcript/whisper';
import { media, recStart, recStop } from '../../src/recording/capture';
import { listMics } from '../../src/recording/devices';
import { deleteNote } from '../../src/events/trash';
import { models } from '../../src/desktop/model-status';

let n: any;
const wait = (f: () => boolean) => vi.waitFor(() => { if (!f()) throw new Error('chưa xong'); }, { timeout: 2000, interval: 5 });
const saved = () => wait(() => !!n.audio && !media.stopping && h.finished > 0);
beforeEach(async () => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.autoEnhance = false; aiCfg().stt.provider = 'local-stt';
  privCfg().persistAsked = true; recCfg().countdown = false; recCfg().precheck = false; recCfg().source = 'mic';
  h.db.clear(); h.full = false; h.finished = 0;
  (URL as any).createObjectURL = () => 'blob:x'; (URL as any).revokeObjectURL = () => {};
  installMedia({ default: 0.05 }); await listMics(); n = blankNote('Họp'); state.notes.unshift(n);
});
// Không gọi vi.unstubAllGlobals: nó gỡ cả localStorage giả của helpers/env, mọi lần lưu sau đó hỏng
afterEach(async () => { if (rec.active) recStop('user', { silentReview: true }); await media.stopping; closeModal(true);
  // Lượt chép nền của ghi chú này không được giữ thanh xử lý sang test sau: hàng chờ sẽ đợi 3 giây
  await new Promise(r => setTimeout(r, 20)); await wait(() => !proc.noteId && !whisperRunning(n.id)); });

const RATE = 16000; const LEN = 50 * RATE; let undecode = () => {};
/** Giữ bước giải mã lại tới khi gọi go() */
function holdDecode() {
  const d = { go: () => {}, count: 0 }; const gate = new Promise<void>(r => { d.go = r; });
  const proto = (globalThis as any).AudioContext.prototype; const old = proto.decodeAudioData; undecode = () => { proto.decodeAudioData = old; };
  proto.decodeAudioData = async () => { d.count++; await gate; return { sampleRate: RATE, numberOfChannels: 1, length: LEN, duration: 50, getChannelData: () => new Float32Array(LEN).fill(0.1) }; };
  return d;
}
afterEach(() => { undecode(); delete (window as any).tawny; models.list = null as any; });
const oldFile = (edited: boolean) => {
  n.audio = { id: 'a-cu', mime: 'audio/webm', size: 1, duration: 50, createdAt: Date.now() }; h.db.set('a-cu', new Blob(['cu']));
  n.transcript = [['me', 'mot', 2, 4, ...(edited ? [1] : [])], ['me', 'hai', 40, 42, ...(edited ? [1] : [])]]; n.tsource = 'whisper-local'; n.whisperQueue = { redo: 'a-cu', at: 1 };
};

it('ghi đè lúc đang giải mã file cũ, mọi đoạn đều giữ lời thoại trực tiếp, chọn Chỉ giữ lời thoại: file mới còn nguyên', async () => {
  const d = holdDecode(); oldFile(true);
  const job = whisperTranscribe(n.id, { confirmed: true, bg: true, drop: true }); await wait(() => d.count > 0);
  void recStart(n.id); await wait(() => !!document.querySelector('#modal-root [data-action="confirm-ok"]'));
  document.querySelector<HTMLElement>('#modal-root [data-action="confirm-ok"]')!.click();
  await wait(() => rec.active); recStop('user'); await saved(); await wait(() => !!modalTitle());
  const id = n.audio.id; expect(id).not.toBe('a-cu'); expect(h.db.has(id)).toBe(true);
  d.go(); await job; await new Promise(r => setTimeout(r, 100));
  expect(n.audio?.id).toBe(id); expect(h.db.has(id)).toBe(true);
});
it('xoá ghi chú rồi Hoàn tác khi lượt chép cũ chưa dừng hẳn: app vẫn chép lại', async () => {
  const d = holdDecode(); oldFile(false); const EP = 'http://127.0.0.1:8/main';
  (window as any).tawny = { platform: 'darwin', whisper: { endpoint: EP }, whisperStart: async () => true }; aiCfg().stt.endpoint = EP; models.list = { ready: true, models: [] } as any;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ language: 'vi', segments: [{ start: 0, end: 5, text: ' chép lại' }] }), { status: 200 })));
  const job = whisperTranscribe(n.id, { confirmed: true, bg: true }); await wait(() => d.count > 0);
  deleteNote(n); [...document.querySelectorAll<HTMLElement>('#toast-root button')].find(b => /undo/i.test(b.textContent || ''))!.click();
  d.go(); await job; await wait(() => !n.whisperQueue);
  expect(n.transcript.map((l: any) => l[1]).join(' ')).toContain('chép lại');
});
