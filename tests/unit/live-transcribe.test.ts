import './helpers/env';
import { describe, expect, it } from 'vitest';
import type { TranscriptLine } from '../../src/data/types';
import { Downsampler } from '../../src/recording/live-tap-worklet';
import { LiveSession, liveTailBusy, markLiveTail, mergeTurns } from '../../src/transcript/live';
import { CLOSE_HOPS, HOP, MAX_HOPS, PRE_HOPS, type Segment, Segmenter, SEG_RATE } from '../../src/transcript/segmenter';
import { whisperLines } from '../../src/transcript/whisper';

/* Lời thoại trực tiếp (#61): chia đoạn theo luật Minuta, hàng đợi gửi whisper-server, tạm dừng, dừng, lọc câu lặp qua hai đoạn. */
const tone = (sec: number, amp = 0.2) => { const n = Math.round(sec * SEG_RATE); const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = amp * Math.sin(2 * Math.PI * 220 * i / SEG_RATE); return a; };
const quiet = (sec: number) => new Float32Array(Math.round(sec * SEG_RATE));
/** Đưa mẫu theo khối 100 ms như worklet gửi */
function feed(seg: Segmenter, a: Float32Array, sys?: Float32Array) { const out: Segment[] = []; for (let i = 0; i < a.length; i += 1600) out.push(...seg.push(a.slice(i, i + 1600), sys ? sys.slice(i, i + 1600) : null)); return out; }

describe('Segmenter', () => {
  it('tiếng nói giữa hai khoảng im thành đúng một đoạn, mở lùi 256 ms, đóng sau 800 ms im', () => {
    const s = new Segmenter();
    const got = [...feed(s, quiet(1)), ...feed(s, tone(1.5)), ...feed(s, quiet(1.5))];
    expect(got).toHaveLength(1);
    const startHop = Math.floor(SEG_RATE / HOP); // bước đầu có tiếng (1 giây)
    expect(got[0].start).toBeCloseTo((startHop - PRE_HOPS) * HOP / SEG_RATE, 3);
    // Dài: phần lùi + 1,5 s tiếng + tối đa 256 ms im giữ ở cuối
    expect(got[0].pcm.length / SEG_RATE).toBeGreaterThan(1.5);
    expect(got[0].pcm.length / SEG_RATE).toBeLessThan(1.5 + 0.256 * 2 + 0.05);
    expect(got[0].track).toBeUndefined();
  });
  it('chưa im đủ 800 ms thì chưa đóng: hai câu cách 0,5 s là một đoạn', () => {
    const s = new Segmenter();
    const got = [...feed(s, tone(1)), ...feed(s, quiet(0.5)), ...feed(s, tone(1)), ...feed(s, quiet((CLOSE_HOPS + 2) * HOP / SEG_RATE))];
    expect(got).toHaveLength(1);
  });
  it('tiếng ngắn (dưới 192 ms) bị bỏ', () => {
    const s = new Segmenter();
    expect([...feed(s, quiet(0.5)), ...feed(s, tone(0.1)), ...feed(s, quiet(1.5))]).toHaveLength(0);
    expect(s.isOpen).toBe(false);
  });
  it('nói liền 60 giây không nghỉ: đoạn nào cũng ≤ 7,5 giây, đoạn sau lặp lại đúng phần cuối đoạn trước (#330)', () => {
    const s = new Segmenter();
    const got = [...feed(s, tone(60)), ...feed(s, quiet(1.5))];
    expect(got.length).toBeGreaterThanOrEqual(8);
    got.forEach((g, i) => {
      expect(g.pcm.length).toBeLessThanOrEqual(MAX_HOPS * HOP);
      if (i) expect(g.start + g.overlap!).toBeCloseTo(got[i - 1].start + got[i - 1].pcm.length / SEG_RATE, 3);
    });
  });
  it('tiếng ồn nền đều (quạt) không thành tiếng nói; nói to hơn nền thì có', () => {
    const s = new Segmenter();
    expect(feed(s, tone(5, 0.004))).toHaveLength(0);
    expect(s.isOpen).toBe(false);
    feed(s, tone(1, 0.2));
    expect(s.isOpen).toBe(true);
  });
  it('flush đóng đoạn đang mở', () => {
    const s = new Segmenter();
    feed(s, quiet(0.3)); feed(s, tone(1));
    expect(s.flush()!.pcm.length).toBeGreaterThan(SEG_RATE);
    expect(s.flush()).toBeNull();
  });
});

describe('Downsampler', () => {
  it('48 kHz → 16 kHz: mỗi 3 mẫu thành 1, qua nhiều khối không mất mẫu', () => {
    const d = new Downsampler(3); let n = 0;
    for (let k = 0; k < 10; k++) n += d.push(new Float32Array(128).fill(0.5)).length;
    expect(n).toBe(Math.floor(1280 / 3));
  });
});

/** whisper-server giả: mỗi đoạn trả một dòng "câu k" kéo dài cả đoạn; gate: chờ tới khi test mở */
function fakeDeps() {
  const log: string[] = []; const lines: TranscriptLine[] = [];
  let k = 0; let gate: (() => void) | null = null; let hold = false; let fail = false; let inflight = 0; let maxInflight = 0;
  const wait = () => hold ? new Promise<void>(r => { gate = r; }) : Promise.resolve();
  const deps = {
    async transcribe(seg: Segment, prev: TranscriptLine | null) {
      inflight++; maxInflight = Math.max(maxInflight, inflight); log.push('final'); await wait(); inflight--;
      if (fail) throw new Error('http 500');
      k++; return whisperLines({ segments: [{ start: 0, end: seg.pcm.length / SEG_RATE, text: `Sentence ${WORDS[k - 1]} for the test.` }] }, undefined, prev);
    },
    onLine: (l: TranscriptLine) => { lines.push(l); },
  };
  const clock = { t: 0 };
  return { deps, log, lines, clock, open() { const g = gate; gate = null; g?.(); }, set hold(v: boolean) { hold = v; }, set fail(v: boolean) { fail = v; }, get maxInflight() { return maxInflight; } };
}
/** Chữ số bị bỏ khi so câu lặp (whisper.ts dupKey): mỗi đoạn dùng một chữ khác hẳn */
const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function speak(s: LiveSession, f: ReturnType<typeof fakeDeps>, sec: number) { const a = tone(sec); for (let i = 0; i < a.length; i += 1600) { f.clock.t += 100; s.feed(a.slice(i, i + 1600)); } }
function pause(s: LiveSession, f: ReturnType<typeof fakeDeps>, sec: number) { const a = quiet(sec); for (let i = 0; i < a.length; i += 1600) { f.clock.t += 100; s.feed(a.slice(i, i + 1600)); } }

describe('LiveSession', () => {
  it('dòng hiện khi đoạn đóng, trước khi dừng; mốc là giây trong file ghi', async () => {
    const f = fakeDeps(); const s = new LiveSession(f.deps);
    pause(s, f, 2); speak(s, f, 1.5); pause(s, f, 1.2); await settle();
    expect(f.lines).toHaveLength(1);
    expect(f.lines[0][2]).toBeCloseTo(2 - PRE_HOPS * HOP / SEG_RATE, 1);
    expect(f.lines[0][3]).toBeGreaterThan(3.4);
  });
  it('một request một lúc, theo thứ tự; đang nói thì không gửi gì (#330: không có dòng xem trước)', async () => {
    const f = fakeDeps(); f.hold = true; const s = new LiveSession(f.deps);
    speak(s, f, 4); expect(f.log).toEqual([]);
    pause(s, f, 1.2); speak(s, f, 1.5); pause(s, f, 1.2); // đoạn sau đóng trong lúc đoạn đầu còn chạy
    expect(f.log).toEqual(['final']);
    for (let i = 0; i < 4; i++) { f.open(); await settle(); }
    expect(f.log).toEqual(['final', 'final']);
    expect(f.maxInflight).toBe(1);
    expect(f.lines.map(l => l[1])).toEqual(['Sentence alpha for the test.', 'Sentence bravo for the test.']);
  });
  it('pending: từ lúc nghe thấy tiếng tới khi có chữ; im lặng, chép xong hay server lỗi thì không (#328 "Đang chép…")', async () => {
    const f = fakeDeps(); f.hold = true; const s = new LiveSession(f.deps);
    pause(s, f, 2); expect(s.pending).toBe(false);
    speak(s, f, 1); expect(s.pending).toBe(true);
    pause(s, f, 1.2); expect(s.pending).toBe(true); // đoạn đã đóng, request đang chạy
    f.open(); await settle(); expect(s.pending).toBe(false);
    f.fail = true; speak(s, f, 1); pause(s, f, 1.2); f.open(); await settle(); expect([s.ok, s.pending]).toEqual([false, false]);
  });
  it('server lỗi khi đang nói câu sau: dừng ghi thì xong ngay, không chờ 60 giây (#328)', async () => {
    const f = fakeDeps(); f.hold = true; f.fail = true; const s = new LiveSession(f.deps);
    speak(s, f, 1); pause(s, f, 1.2); speak(s, f, 1); f.open(); await settle(); expect(s.ok).toBe(false);
    const r = await Promise.race([s.finish(), new Promise(res => setTimeout(() => res('còn chờ'), 300))]); expect(r).toEqual({ ok: false, lines: 0 });
  });
  it('tạm dừng đóng đoạn đang nói và bỏ mẫu lúc dừng; tiếp tục thì mốc nối tiếp (file ghi không có phần tạm dừng)', async () => {
    const f = fakeDeps(); const s = new LiveSession(f.deps);
    speak(s, f, 1.5); s.pause(); await settle();
    expect(f.lines).toHaveLength(1);
    speak(s, f, 30); // đang tạm dừng: bỏ
    s.resume(); pause(s, f, 1); speak(s, f, 1); const r = await s.finish();
    expect(r).toEqual({ ok: true, lines: 2 });
    // Đoạn sau bắt đầu ở ~1,5 + 1 giây, không phải sau 30 giây lúc tạm dừng
    expect(f.lines[1][2]).toBeGreaterThan(2.2);
    expect(f.lines[1][2]).toBeLessThan(2.6);
  });
  it('dừng: đóng đoạn cuối, chờ chép xong rồi mới trả kết quả', async () => {
    const f = fakeDeps(); f.hold = true; const s = new LiveSession(f.deps);
    speak(s, f, 0.5);
    let done = false; const p = s.finish().then(r => { done = true; return r; });
    await settle(); expect(done).toBe(false);
    f.open(); const r = await p;
    expect(r).toEqual({ ok: true, lines: 1 });
  });
  it('server lỗi: ngừng chép, kết quả ok=false để chạy lại cả file; không thêm dòng nào nữa', async () => {
    const f = fakeDeps(); const s = new LiveSession(f.deps);
    speak(s, f, 1.5); pause(s, f, 1.2); await settle();
    f.fail = true; speak(s, f, 1.5); pause(s, f, 1.2); await settle();
    speak(s, f, 1.5); pause(s, f, 1.2); await settle();
    const r = await s.finish();
    expect(r.ok).toBe(false);
    expect(f.lines).toHaveLength(1);
  });
  it('dừng quá hạn: huỷ, ok=false', async () => {
    const f = fakeDeps(); f.hold = true; const s = new LiveSession(f.deps);
    speak(s, f, 0.5);
    const r = await s.finish(10);
    expect(r.ok).toBe(false);
  });
  it('huỷ (xoá dữ liệu): request đang chạy trả về sau cũng không thêm dòng', async () => {
    const f = fakeDeps(); f.hold = true; const s = new LiveSession(f.deps);
    speak(s, f, 1.5); pause(s, f, 1.2); await settle(); // đoạn đang chép
    s.abort(); f.open(); await settle();
    expect(f.lines).toHaveLength(0);
  });
});

describe('lọc câu lặp qua hai đoạn và gộp dòng', () => {
  it('whisperLines với prev: câu y hệt dòng cuối của đoạn trước bị bỏ, câu ngắn giữ', () => {
    const prev: TranscriptLine = ['me', 'We will ship the beta on Friday.', 3, 5];
    expect(whisperLines({ segments: [{ start: 0, end: 2, text: 'We will ship the beta on Friday!' }] }, undefined, prev)).toEqual([]);
    expect(whisperLines({ segments: [{ start: 0, end: 1, text: 'Yes.' }] }, undefined, ['me', 'Yes.', 0, 1])).toHaveLength(1);
    // Đoạn đầu (không có prev) vẫn như cũ
    expect(whisperLines({ segments: [{ start: 0, end: 2, text: 'We will ship the beta on Friday.' }] }, undefined, null)).toHaveLength(1);
  });
  it('mergeTurns: cùng người nói cách ≤ 1,5 s thì gộp, khác người hay cách xa thì giữ', () => {
    const lines: TranscriptLine[] = [['me', 'One.', 0, 1], ['me', 'Two.', 2, 3], ['spk2', 'Three.', 3.5, 4], ['me', 'Four.', 4.2, 5], ['me', 'Five.', 9, 10]];
    expect(mergeTurns(lines)).toEqual([['me', 'One. Two.', 0, 3], ['spk2', 'Three.', 3.5, 4], ['me', 'Four.', 4.2, 5], ['me', 'Five.', 9, 10]]);
  });
  it('liveTailBusy theo ghi chú', () => {
    markLiveTail('n1', true); expect(liveTailBusy('n1')).toBe(true); expect(liveTailBusy('n2')).toBe(false);
    markLiveTail('n1', false); expect(liveTailBusy('n1')).toBe(false);
  });
});

it('onBusy (#287): báo bận khi bắt đầu chép, báo rảnh khi hết hàng đợi, sau khi câu đã hiện; chép lỗi hẳn cũng báo rảnh', async () => {
  const run = async (fail: boolean) => {
    const log: string[] = []; const s = new LiveSession({ transcribe: async g => { if (fail) throw new Error('x'); return [['me', `câu ${g.start}`, 0, 1]]; }, onLine: () => { log.push('line'); }, onBusy: on => { log.push(on ? 'busy' : 'free'); } });
    const all = [quiet(0.5), tone(1.5), quiet(1.5), tone(1.5), quiet(1.5)]; for (const a of all) for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600)); await Promise.resolve(); } await s.finish(5000); return log;
  };
  const ok = await run(false); expect(ok[0]).toBe('busy'); expect(ok.filter(x => x === 'line').length).toBeGreaterThan(0); expect(ok.at(-1)).toBe('free'); const bad = await run(true); expect([bad[0], bad.at(-1)]).toEqual(['busy', 'free']);
});
