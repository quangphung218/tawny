import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiCfg } from '../../src/config/ai';
import { replaceState, state } from '../../src/core/state';
import { fresh } from '../../src/data/store';
import type { TranscriptLine } from '../../src/data/types';
import { finishLive, startLiveTap, stopLiveTap } from '../../src/recording/live-tap';
import { HOLD_MS, LostSound } from '../../src/recording/lost-sound';
import { Segmenter } from '../../src/transcript/segmenter';
import { hiss, RATE, voice } from './helpers/voices';

/* #404: Chromium bỏ vài khối âm thanh khi máy bận. File ghi lấy mốc theo đồng hồ, còn lời thoại trực tiếp đếm mẫu nên mọi câu sau đó bị sớm đi. */
const B = 1600; // 100 ms
/** Các khối mà worklet gửi đi. gone(giây): khối này bị mất. late(giây): khối tới trễ chừng này mili giây rồi được phát bù */
function blocks(mic: Float32Array, sys: Float32Array | null, gone: (t: number) => boolean, late: (t: number) => number = () => 0) {
  const out: { mic: Float32Array; sys: Float32Array | null; late: number }[] = []; let got = 0;
  for (let i = 0; i < mic.length; i += B) { const t = i / RATE; if (gone(t)) continue; out.push({ mic: mic.slice(i, i + B), sys: sys && sys.slice(i, i + B), late: 1e6 + t * 1000 + late(t) - got * 1000 }); got += B / RATE; }
  return out;
}
const during = (...spans: [number, number][]) => (t: number) => spans.some(([a, b]) => t >= a - 1e-6 && t < b - 1e-6);

describe('lời thoại trực tiếp khi mất khối âm thanh', { timeout: 60_000 }, () => {
  class Node { static last: any; port: any = { postMessage() {}, onmessage: null }; constructor() { Node.last = this; } disconnect() {} }
  beforeEach(() => {
    mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; aiCfg().stt.provider = 'local-stt'; vi.stubGlobal('AudioWorkletNode', Node);
    // Mỗi request: một dòng dài đúng phần có tiếng của đoạn
    vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => {
      const v = new Int16Array(await o.body.get('file').slice(44).arrayBuffer()); const loud = (x: number) => Math.abs(x) > 400; const a = v.findIndex(loud) / RATE, b = (v.length - 1 - [...v].reverse().findIndex(loud)) / RATE;
      return new Response(JSON.stringify({ language: 'vi', segments: [{ start: a, end: b, text: ` Câu ${Math.random().toString(36).slice(2)}.` }] }), { status: 200 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  async function live(mic: Float32Array, sys: Float32Array | null, list: any[], before: (i: number, session: any) => void = () => {}) {
    // Khối tới đúng lúc của nó theo cả hai đồng hồ, không phải theo tốc độ chạy test
    let got = 0; const arrive = (b: any) => {
      const at = 1000 + got + (b.late ?? 0) % 1e6; got += b.mic.length / RATE * 1000; const clocks = [vi.spyOn(performance, 'now').mockReturnValue(at), vi.spyOn(Date, 'now').mockReturnValue(1e6 + at)];
      try { Node.last.port.onmessage({ data: b }); } finally { for (const c of clocks) c.mockRestore(); }
    };
    const lines: TranscriptLine[] = []; const tap = (await startLiveTap({ audioWorklet: { addModule: async () => {} } } as any, { connect() {} } as any, !!sys, { onLine: l => { lines.push(l); }, lang: () => 'vi' }))!;
    for (const [i, b] of list.entries()) { before(i, tap.session); arrive(b); if (i % 5 === 0) await new Promise(r => setTimeout(r, 0)); }
    stopLiveTap(tap); await finishLive(tap); return { starts: (who: string) => lines.filter(l => (l[0] === 'me') === (who === 'me')).map(l => l[2]!).sort((a, b) => a - b), seconds: tap.session.seconds };
  }
  const near = (got: number[], want: number[], off = 0.15) => { expect(got).toHaveLength(want.length); got.forEach((x, i) => expect(Math.abs(x - want[i])).toBeLessThan(off)); };

  it('mất 1 giây ở ba chỗ: mốc của mọi câu vẫn đúng với âm thanh, hai track bằng nhau', async () => {
    const at = [2, 12, 22, 32, 42]; const me = voice(50, at.map(t => [t, t + 2]), 1), them = voice(50, at.map(t => [t + 4, t + 6]), 2);
    const r = await live(me, them, blocks(hiss(me), them, during([10, 11], [20, 21], [30, 31])), () => {});
    near(r.starts('me'), at); near(r.starts('them'), at.map(t => t + 4)); expect(r.seconds).toBeCloseTo(50, 0);
  });
  it('mất nhiều mẩu nhỏ (mỗi giây 100 ms): lệch không cộng dồn', async () => {
    const at = [2, 12, 22, 32]; const me = voice(40, at.map(t => [t, t + 2]), 1); const r = await live(me, null, blocks(hiss(me), null, t => Math.abs(t % 1 - 0.9) < 0.01 && t % 10 > 5)); near(r.starts('me'), at, 0.3);
  });
  it('chỉ có micro: cũng được bù', async () => { const me = voice(24, [[2, 4], [16, 18]], 1); near((await live(me, null, blocks(hiss(me), null, during([8, 11])))).starts('me'), [2, 16]); });
  it('khối tới trễ 2 giây rồi được phát bù: không có gì mất nên không chèn gì', async () => {
    const me = voice(24, [[2, 4], [16, 18]], 1); const r = await live(me, null, blocks(hiss(me), null, () => false, t => (t >= 8 && t < 10 ? (10 - t) * 1000 : 0))); near(r.starts('me'), [2, 16]); expect(r.seconds).toBeCloseTo(24, 1);
  });
  it('mất khối trong lúc tạm dừng: file ghi không có phần đó nên không bù', async () => {
    const me = voice(24, [[2, 4], [16, 18]], 1); const list = blocks(hiss(me), null, during([9, 10]));
    // Tạm dừng từ giây 8 tới giây 12 (3 giây khối tới nơi)
    const r = await live(me, null, list, (i, s) => { if (i === 80) s.pause(); if (i === 110) s.resume(); }); near(r.starts('me'), [2, 12]);
  });
  it('dừng ghi hay tạm dừng đúng lúc đang nghi mất mẫu: tiếng trong các khối đang giữ vẫn được chép, đúng mốc', async () => {
    const me = voice(12, [[2, 4], [9.5, 12]], 1); const r = await live(me, null, blocks(hiss(me), null, during([8, 11.7]))); near([r.seconds], [12], 0.05);
  });
  it('khối không kèm độ trễ: đưa vào như trước', async () => { const me = voice(10, [[2, 4]], 1); near((await live(me, null, blocks(hiss(me), null, () => false).map(({ late: _, ...b }) => b))).starts('me'), [2]); });
});

describe('LostSound', () => {
  const setup = (opts: { speaking?: boolean } = {}) => {
    const log: string[] = []; const out = { speaking: !!opts.speaking, isPaused: false, feed: () => { log.push('.'); }, skip: (s: number) => { log.push(`skip ${Math.round(s * 1000)}`); } };
    let clock = 0; let date = 5e11; const s = new LostSound(out, () => clock, () => date + clock); let got = 0;
    return { log, out, jump: (ms: number) => { date += ms; }, push(late = 0) { const at = got + late; clock = Math.max(clock, at); s.push({ mic: new Float32Array(B), sys: null, late: date + late }); got += 100; }, end: () => s.end() };
  };
  it('không mất gì: khối nào tới đưa vào ngay khối đó, dao động vài chục mili giây không tính', () => {
    const t = setup(); for (let i = 0; i < 50; i++) { t.push((i * 37) % 60); expect(t.log).toHaveLength(i + 1); } expect(t.log.join('')).toBe('.'.repeat(50));
  });
  it('giờ hệ thống của trang đứng yên hay vừa bị chỉnh, khác giờ mà worklet đọc: khối vẫn tới đều thì không bù; mất thật thì vẫn bù đúng', () => {
    for (const page of [() => 5e11 + 2e7, (c: number) => 5e11 + c - (c > 1000 ? 3000 : 0), (c: number) => 5e11 + c + (c > 1000 && c < 1200 ? 3000 : 0)]) {
      const log: string[] = []; let clock = 0; const s = new LostSound({ speaking: false, isPaused: false, feed: () => { log.push('.'); }, skip: x => { log.push(`skip ${Math.round(x * 1000)}`); } }, () => clock, () => page(clock));
      const push = (i: number, lost = 0) => { clock = i * 100 + lost + 5; s.push({ mic: new Float32Array(B), sys: null, late: 5e11 + lost }); };
      for (let i = 0; i < 40; i++) push(i); expect(log.join('')).toBe('.'.repeat(40));
      for (let i = 40; i < 60; i++) push(i, 1000); expect(log.filter(x => x !== '.')).toEqual(['skip 1000']);
    }
  });
  it('giao diện bận nên nhận khối trễ 0,5 giây suốt 1 giây, worklet vẫn nhận đủ mẫu: không bù, không giữ khối nào', () => {
    const log: string[] = []; let clock = 0; const s = new LostSound({ speaking: false, isPaused: false, feed: () => { log.push('.'); }, skip: x => { log.push(`skip ${x}`); } }, () => clock, () => 5e11 + clock);
    for (let i = 0; i < 40; i++) { clock = i * 100 + (i >= 20 && i < 30 ? 500 : 0); s.push({ mic: new Float32Array(B), sys: null, late: 5e11 }); expect(log).toHaveLength(i + 1); } expect(log.join('')).toBe('.'.repeat(40));
  });
  it('mất hẳn: bù trước khối đầu tiên sau chỗ mất, giữ tối đa HOLD_MS', () => {
    const t = setup(); for (let i = 0; i < 5; i++) t.push(); let waited = 0; while (!t.log.some(x => x.startsWith('skip'))) { t.push(1000); if (++waited > 20) throw new Error('không bù'); }
    expect(waited * 100).toBeLessThanOrEqual(HOLD_MS + 100); expect(t.log.slice(0, 7)).toEqual(['.', '.', '.', '.', '.', 'skip 1000', '.']); t.push(1000); expect(t.log.at(-1)).toBe('.'); expect(t.log.filter(x => x !== '.')).toHaveLength(1);
  });
  it('mẩu mất nhỏ giữa lúc đang nói: chờ khoảng nghỉ; mất nhiều thì bù ngay; trong lúc chờ không giữ khối', () => {
    const t = setup({ speaking: true }); t.push(); for (let i = 0; i < 10; i++) t.push(120); expect(t.log.join('')).toBe('.'.repeat(11)); t.out.speaking = false; t.push(120); expect(t.log.slice(-2)).toEqual(['skip 120', '.']);
    t.out.speaking = true; for (let i = 0; i < 6; i++) t.push(900); expect(t.log).toContain('skip 780');
  });
  it('giờ hệ thống bị chỉnh: không phải mất âm thanh', () => { const t = setup(); for (let i = 0; i < 5; i++) t.push(); t.jump(3000); for (let i = 0; i < 10; i++) t.push(); expect(t.log.join('')).toBe('.'.repeat(15)); });
  it('dừng ghi lúc đang giữ khối: đưa hết vào, không mất chữ cuối', () => { const t = setup(); t.push(); t.push(1000); t.push(1000); expect(t.log).toHaveLength(1); t.end(); expect(t.log).toEqual(['.', 'skip 1000', '.', '.']); t.end(); expect(t.log).toHaveLength(4); });
  it('máy ngủ 8 giờ: không chèn 8 giờ im lặng, và chỗ mất sau đó vẫn được bù', () => { const t = setup(); t.push(); const night = 8 * 3600e3; for (let i = 0; i < 10; i++) t.push(night); expect(t.log.join('')).toBe('.'.repeat(11)); for (let i = 0; i < 6; i++) t.push(night + 1000); expect(t.log.filter(x => x !== '.')).toEqual(['skip 1000']); });
});

it('im lặng bù vào không làm sàn tiếng ồn tụt xuống: micro ồn vẫn chia đoạn được', () => {
  const s = new Segmenter(); const noise = (sec: number, a: number) => Float32Array.from({ length: sec * RATE }, (_, i) => a * Math.sin(i * 1.7) * Math.SQRT2);
  // Tiếng ồn tăng dần để segmenter học được sàn
  for (let a = 0.006; a < 0.015; a += 0.0005) s.push(noise(1, a)); expect(s.isOpen).toBe(false);
  s.skip(5 * RATE, false); s.push(noise(3, 0.0148)); expect(s.isOpen).toBe(false);
});

describe('worklet: khối gửi về kèm độ trễ', () => {
  it('đóng khối ngay trước chỗ mất, độ trễ tăng đúng phần đã mất; hai kênh cùng độ dài', async () => {
    let Proc: any; const sent: any[] = []; let now = 1e6; vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.stubGlobal('AudioWorkletProcessor', class { port = { postMessage: (m: any) => { sent.push(m); }, onmessage: null }; }); vi.stubGlobal('registerProcessor', (_: string, c: any) => { Proc = c; }); vi.stubGlobal('sampleRate', 48000);
    vi.resetModules(); await import('../../src/recording/live-tap-worklet'); const p = new Proc({ processorOptions: { stereoIsSys: true } }); const q = () => { p.process([[new Float32Array(128).fill(0.1), new Float32Array(128).fill(0.2)]]); now += 128 / 48; };
    for (let i = 0; i < 60; i++) q(); const count = sent.length; now += 1000; for (let i = 0; i < 60; i++) q();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
    expect(count).toBe(1); expect(sent[1].mic.length).toBeLessThan(1600); expect(sent.every(m => m.mic.length === m.sys.length)).toBe(true);
    expect(sent[1].late - sent[0].late).toBeLessThan(5); expect(sent[2].late - sent[0].late).toBeGreaterThan(995); expect(sent[2].late - sent[0].late).toBeLessThan(1005);
  });
});
