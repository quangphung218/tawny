import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import { startLiveTap } from '../../src/recording/live-tap';
import { voice } from './helpers/voices';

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

describe('live-tap: đoạn gửi kèm câu trước phải gửi lại riêng (#330)', () => {
  it('chỉ tính một lần vào tốc độ của model: một câu gửi lại không làm app chuyển sang model nhỏ', async () => {
    let now = 0; const clock = vi.spyOn(performance, 'now').mockImplementation(() => now); const texts = ['Câu một của họ.', 'chữ khác hẳn không liên quan', 'Câu hai của họ.']; const timed: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => { now += 3000; return new Response(JSON.stringify({ segments: [{ start: 0, end: 1, text: ` ${texts[fetches++]}` }] }), { status: 200 }); }));
    const tap = (await startLiveTap(ctx, src, false, { onLine() {}, lang: () => 'vi' }))!; vi.spyOn(tap.model, 'timed').mockImplementation(ms => { timed.push(ms); });
    const mic = Float32Array.from({ length: 16000 * 8 }, (_, i) => { const t = i / 16000; return (t > 0.5 && t < 3) || (t > 3.45 && t < 6) ? 0.3 * Math.sin(i / 3) : 0; });
    for (let i = 0; i < mic.length; i += 1600) { FakeWorkletNode.last!.port.onmessage!({ data: { mic: mic.slice(i, i + 1600) } } as MessageEvent); await flush(); }
    await tap.session.finish(); clock.mockRestore(); expect(fetches).toBe(3); expect(timed).toHaveLength(2);
  });
});

describe('live-tap: con số nằm hai bên khoảng nghỉ (#330)', () => {
  it('dòng trước được đổi qua onFix, không gửi lại', async () => {
    const texts = ['Ngân sách là 100.', 'Ngân sách là 120 triệu đồng.']; const out: any[] = []; const fixed: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => new Response(JSON.stringify({ segments: [{ start: 0, end: (o.body.get('file').size - 44) / 32000, text: ` ${texts[fetches++]}` }] }), { status: 200 })));
    const tap = (await startLiveTap(ctx, src, false, { onLine: l => { out.push(l); }, onFix: (l, text, end) => { fixed.push(text); l[1] = text; l[3] = end; return true; }, lang: () => 'vi' }))!;
    const mic = Float32Array.from({ length: 16000 * 8 }, (_, i) => { const t = i / 16000; return (t > 0.5 && t < 3) || (t > 3.45 && t < 6) ? 0.3 * Math.sin(i / 3) : 0; });
    for (let i = 0; i < mic.length; i += 1600) { FakeWorkletNode.last!.port.onmessage!({ data: { mic: mic.slice(i, i + 1600) } } as MessageEvent); await flush(); }
    await tap.session.finish(); expect(fetches).toBe(2); expect(fixed).toEqual(['Ngân sách là']); expect(out.map(l => l[1])).toEqual(['Ngân sách là', '120 triệu đồng.']);
  });
});

describe('live-tap: hai track (#287)', () => {
  it('server chậm, người dùng đổi ngôn ngữ giữa câu dài: phần trước và sau chỗ đổi không ghép vào một request', async () => {
    const run = async (cut: number) => {
      const secs: number[] = []; let go!: () => void; const gate = new Promise<void>(r => { go = r; }); langs = [];
      vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => { langs.push(String(o.body.get('language'))); secs.push((o.body.get('file').size - 44) / 32000); await gate; return new Response(JSON.stringify({ segments: [] }), { status: 200 }); }));
      const tap = (await startLiveTap(ctx, src, true, { onLine() {}, lang: (_t, at) => (at! < cut ? 'vi' : 'en') }))!; const sys = voice(24, [[1, 22]], 2);
      for (let i = 0; i < sys.length; i += 16000) FakeWorkletNode.last!.port.onmessage!({ data: { mic: new Float32Array(16000), sys: sys.slice(i, i + 16000) } } as MessageEvent);
      go(); await tap.session.finish(); return langs.slice(1);
    };
    // Đoạn đầu đã gửi; phần còn lại chờ trong hàng: cùng ngôn ngữ thì một request, đổi ở giây 12 thì hai
    expect(await run(99)).toEqual(['vi']); expect(await run(12)).toEqual(['vi', 'en']);
  });
});
