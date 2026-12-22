import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { startLiveTap } from '../../src/recording/live-tap';
import { whisperGate } from '../../src/transcript/whisper-gate';

/* #61: dòng xám (xem trước) của lời thoại trực tiếp chỉ gửi khi whisper-server rảnh. live-tap.ts truyền 'preview' cho
   whisperSegment; thiếu đối số đó thì xem trước xếp hàng như đoạn live đã đóng, chen trước đoạn của lượt chép cả file. */
class FakeWorkletNode {
  static last: FakeWorkletNode | null = null;
  port: { postMessage: () => void; onmessage: ((e: MessageEvent) => void) | null } = { postMessage: () => {}, onmessage: null };
  constructor() { FakeWorkletNode.last = this; }
  disconnect() {}
}
const ctx = { audioWorklet: { addModule: async () => {} } } as unknown as AudioContext;
const src = { connect() {} } as unknown as AudioNode;
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
let fetches = 0; let langs: string[] = [];

beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; fetches = 0; langs = [];
  aiCfg().stt.provider = 'local-stt';
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
  vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => { fetches++; langs.push(String(o.body.get('language'))); return new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: ' Xin chào mọi người.' }] }), { status: 200 }); }));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** Bắt đầu chép trực tiếp, đưa 1 giây tiếng nói (đoạn còn mở, chưa đóng): LiveSession xin xem trước */
async function speakOneSecond() {
  const partials: string[] = [];
  const tap = await startLiveTap(ctx, src, false, { onLine: () => {}, onPartial: t => { if (t) partials.push(t); }, lang: () => 'vi' });
  expect(tap).toBeTruthy();
  const mic = Float32Array.from({ length: 16000 }, (_, i) => 0.3 * Math.sin(i / 3));
  FakeWorkletNode.last!.port.onmessage!({ data: { mic } } as MessageEvent);
  return { tap: tap!, partials };
}

describe('live-tap: xem trước chỉ khi whisper-server rảnh (#61)', () => {
  it('rảnh: gửi xem trước, hiện dòng xám', async () => {
    const { tap, partials } = await speakOneSecond();
    await flush();
    expect(fetches).toBe(1); expect(langs).toEqual(['vi']); expect(partials).toEqual(['Xin chào mọi người.']);
    tap.session.abort();
  });

  it('đoạn đã đóng (dừng ghi) cũng gửi ngôn ngữ của bản ghi, không theo Cài đặt', async () => {
    const { tap } = await speakOneSecond();
    await flush(); langs = [];
    expect(state.settings.language).toBe('en');
    await tap.session.finish(); expect(langs).toEqual(['vi']);
  });

  it('đang có request khác (lượt chép cả file): bỏ lượt xem trước, không xếp hàng, nhả lượt thì cũng không gửi', async () => {
    const release = await whisperGate.acquire('file');
    const { tap, partials } = await speakOneSecond();
    await flush();
    expect(whisperGate.busy).toBe(true);
    release();
    await flush();
    expect(fetches).toBe(0); expect(partials).toEqual([]);
    expect(whisperGate.busy).toBe(false);
    tap.session.abort();
  });
});
