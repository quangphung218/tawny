import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { startLiveTap } from '../../src/recording/live-tap';

/* #330: lời thoại trực tiếp chỉ gửi đoạn đã đóng. Đoạn đang mở không gửi đi để xem trước, kể cả khi whisper-server rảnh. */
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

/** Bắt đầu chép trực tiếp, đưa 1 giây tiếng nói (đoạn còn mở, chưa đóng) */
async function speakOneSecond() {
  const tap = await startLiveTap(ctx, src, false, { onLine: () => {}, lang: () => 'vi' });
  expect(tap).toBeTruthy();
  const mic = Float32Array.from({ length: 16000 }, (_, i) => 0.3 * Math.sin(i / 3));
  FakeWorkletNode.last!.port.onmessage!({ data: { mic } } as MessageEvent);
  return { tap: tap! };
}

describe('live-tap: chỉ gửi đoạn đã đóng (#330)', () => {
  it('đang nói, server rảnh: không có request nào', async () => {
    const { tap } = await speakOneSecond(); await flush();
    expect(fetches).toBe(0); tap.session.abort();
  });

  it('đoạn đã đóng (dừng ghi) gửi ngôn ngữ của bản ghi, không theo Cài đặt', async () => {
    const { tap } = await speakOneSecond(); await flush();
    expect(state.settings.language).toBe('en');
    await tap.session.finish(); expect(langs).toEqual(['vi']);
  });
});
