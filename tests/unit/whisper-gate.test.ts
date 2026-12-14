import './helpers/env';
import { describe, expect, it } from 'vitest';
import { WhisperGate } from '../../src/transcript/whisper-gate';
import { chunkWav, mergeChunks, wavChunks, wavSamples } from '../../src/transcript/whisper-chunks';
import { wavBlob, whisperLines } from '../../src/transcript/whisper';

/* #61: bộ xếp lượt request whisper (đoạn live trước đoạn của lượt chép cả file) và chia file thành đoạn */

const tick = () => new Promise(r => setTimeout(r, 0));

describe('WhisperGate', () => {
  it('một lượt một lúc; nhả thì live chờ lâu nhất được trước, rồi file theo thứ tự chờ', async () => {
    const g = new WhisperGate(); const order: string[] = [];
    const r0 = await g.acquire('file');
    const wait = (name: string, prio: 'live' | 'file') => g.acquire(prio).then(rel => { order.push(name); return rel; });
    const f1 = wait('f1', 'file'); const l1 = wait('l1', 'live'); const f2 = wait('f2', 'file'); const l2 = wait('l2', 'live');
    await tick(); expect(order).toEqual([]);
    r0(); (await l1)(); (await l2)(); (await f1)(); (await f2)();
    expect(order).toEqual(['l1', 'l2', 'f1', 'f2']);
    expect(g.busy).toBe(false);
  });

  it('đoạn live kế xin lượt ngay sau khi đoạn trước xong (vài microtask): đi trước đoạn file đang chờ, không xen một-một', async () => {
    const g = new WhisperGate(); const order: string[] = [];
    const serve = (name: string) => async () => { order.push(name); await tick(); };
    // Lượt chép cả file 3 đoạn, lời thoại trực tiếp 3 đoạn đã đóng nằm sẵn trong hàng (như LiveSession: gửi lần lượt)
    const file = (async () => { for (let i = 0; i < 3; i++) await g.run('file', undefined, serve('f' + i)); })();
    await Promise.resolve();
    const live = (async () => { for (let i = 0; i < 3; i++) { await g.run('live', undefined, serve('l' + i)); await Promise.resolve(); await Promise.resolve(); } })();
    await Promise.all([file, live]);
    expect(order).toEqual(['f0', 'l0', 'l1', 'l2', 'f1', 'f2']);
    expect(g.busy).toBe(false);
  });

  it('đoạn live xong, không còn đoạn live nào: đoạn file đang chờ vẫn được lượt (không treo)', async () => {
    const g = new WhisperGate();
    const r = await g.acquire('live'); const f = g.acquire('file'); r();
    (await f)(); expect(g.busy).toBe(false);
  });

  it('nhả hai lần chỉ tính một lần', async () => {
    const g = new WhisperGate(); const r = await g.acquire('file');
    const a = g.acquire('file'); const b = g.acquire('file');
    r(); r();
    const ra = await a; let gotB = false; void b.then(() => { gotB = true; });
    await tick(); expect(gotB).toBe(false);
    ra(); await b; expect(gotB).toBe(true);
  });

  it('huỷ lúc đang chờ: rời hàng, ném AbortError, lượt không bị giữ', async () => {
    const g = new WhisperGate(); const r = await g.acquire('file');
    const ctrl = new AbortController(); const p = g.acquire('live', ctrl.signal);
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    r(); expect(g.busy).toBe(false);
    await expect(g.acquire('file', ctrl.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(g.busy).toBe(false);
  });

  it('run nhả lượt cả khi fn lỗi', async () => {
    const g = new WhisperGate();
    await expect(g.run('file', undefined, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(g.busy).toBe(false);
  });

  it('tryRun (xem trước): chỉ chạy khi không ai giữ và không ai chờ', async () => {
    const g = new WhisperGate();
    expect(await g.tryRun(async () => 'a')).toBe('a');
    const r = await g.acquire('file');
    expect(await g.tryRun(async () => 'b')).toBeNull();
    const w = g.acquire('file'); r();
    // Lượt vừa trao cho người chờ: xem trước vẫn không chen vào
    expect(await g.tryRun(async () => 'c')).toBeNull();
    (await w)(); expect(await g.tryRun(async () => 'd')).toBe('d');
  });
});

/** Đo độ trễ đoạn live bằng đồng hồ giả: server xử lý lần lượt, mỗi request `cost` đơn vị */
async function liveLatency(fileChunks: number, opts: { preview?: boolean } = {}) {
  const g = new WhisperGate(); let now = 0; const done: Record<string, number> = {};
  // Server lần lượt: request giữ lượt suốt thời gian xử lý (đồng hồ giả, chờ thật bằng tick)
  const serve = async (name: string, cost: number) => { const end = now + cost; while (now < end) { await tick(); now++; } done[name] = now; };
  const job = (async () => { for (let i = 0; i < fileChunks; i++) await g.run('file', undefined, () => serve('f' + i, 1)); })();
  await tick();
  // Đoạn live đóng khi đoạn file đầu đang gửi; (tuỳ chọn) xem trước tới ngay trước đó
  const t0 = now;
  const preview = opts.preview ? g.tryRun(() => serve('preview', 1)) : null;
  await g.run('live', undefined, () => serve('live', 1));
  await job; await preview;
  return { latency: done.live - t0, done };
}

describe('độ trễ đoạn live khi đang chép cả file (#61)', () => {
  it('không có job khác: 1 đơn vị', async () => {
    expect((await liveLatency(0)).latency).toBe(1);
  });
  it('job 4 đoạn đang chạy: chờ nhiều nhất hết đoạn đang gửi (≤ 2), xong trước các đoạn file còn lại', async () => {
    const { latency, done } = await liveLatency(4);
    expect(latency).toBeLessThanOrEqual(2);
    expect(done.live).toBeLessThan(done.f1);
    expect(Object.keys(done)).toEqual(expect.arrayContaining(['f0', 'f1', 'f2', 'f3']));
  });
  it('xem trước tới khi job file đang chạy: bỏ lượt, đoạn live vẫn ≤ 2', async () => {
    const { latency, done } = await liveLatency(4, { preview: true });
    expect(done.preview).toBeUndefined();
    expect(latency).toBeLessThanOrEqual(2);
  });
});

const RATE = 16000;
/** WAV 16 kHz: tiếng (sin) trừ các khoảng im [từ, tới) giây */
const wav = (seconds: number, quiet: [number, number][] = []) =>
  wavBlob(seconds * RATE, RATE, (i: number) => (quiet.some(([a, b]) => i >= a * RATE && i < b * RATE) ? 0 : 0.3 * Math.sin(i / 5)));

describe('wavChunks / chunkWav / mergeChunks', () => {
  it('file ≤ 30 giây: một đoạn cả file', async () => {
    const w = wav(30);
    expect(await wavChunks(w)).toEqual([{ from: 0, to: 30 * RATE }]);
  });

  it('cắt ở chỗ im trong 8 giây cuối; các đoạn nối liền, phủ cả file, mỗi đoạn ≤ 30 giây', async () => {
    const w = wav(75, [[25, 25.5], [52, 52.5]]);
    const cs = await wavChunks(w);
    expect(cs.length).toBe(3);
    expect(cs[0].from).toBe(0); expect(cs[cs.length - 1].to).toBe(wavSamples(w));
    for (let i = 1; i < cs.length; i++) expect(cs[i].from).toBe(cs[i - 1].to);
    for (const c of cs) expect(c.to - c.from).toBeLessThanOrEqual(30 * RATE);
    expect(cs[0].to / RATE).toBeGreaterThanOrEqual(25); expect(cs[0].to / RATE).toBeLessThan(25.5);
    expect(cs[1].to / RATE).toBeGreaterThanOrEqual(52); expect(cs[1].to / RATE).toBeLessThan(52.5);
  });

  it('không có chỗ im: vẫn cắt trong 8 giây cuối, không quá 30 giây', async () => {
    const cs = await wavChunks(wav(65));
    expect(cs.length).toBe(3);
    for (const c of cs.slice(0, -1)) { expect(c.to - c.from).toBeLessThanOrEqual(30 * RATE); expect(c.to - c.from).toBeGreaterThanOrEqual(22 * RATE); }
  });

  it('chunkWav: header đúng số mẫu, PCM là đúng đoạn đó của file', async () => {
    const w = wav(3); const c = { from: RATE, to: 2 * RATE };
    const b = new Uint8Array(await (await chunkWav(w, c)).arrayBuffer()); const all = new Uint8Array(await w.arrayBuffer());
    const v = new DataView(b.buffer);
    expect(String.fromCharCode(...b.slice(0, 4))).toBe('RIFF'); expect(v.getUint32(40, true)).toBe(RATE * 2); expect(b.length).toBe(44 + RATE * 2);
    expect(b.slice(44)).toEqual(all.slice(44 + RATE * 2, 44 + 2 * RATE * 2));
  });

  it('mergeChunks: mốc cộng đầu đoạn (start/end, offsets, words), language/model của đoạn đầu, đoạn chỉ có text không mất chữ', () => {
    const d = mergeChunks([
      { at: 0, data: { language: 'vi', model: 'm', text: 'Một. Hai.', segments: [{ start: 0, end: 2, text: ' Một.' }, { start: 2, end: 4, text: ' Hai.' }] } },
      { at: 29.5, data: { language: 'en', text: 'Ba bốn năm.', segments: [{ offsets: { from: 1000, to: 3000 }, text: ' Ba bốn năm.', words: [{ word: ' Ba', start: 1, end: 1.2 }] }] } },
      { at: 59, data: { text: 'Sáu bảy tám.' } },
    ]);
    expect(d.language).toBe('vi'); expect(d.model).toBe('m');
    expect(d.segments[2].offsets).toEqual({ from: 30500, to: 32500 }); expect(d.segments[2].words[0]).toMatchObject({ start: 30.5, end: 30.7 });
    const lines = whisperLines(d);
    expect(lines.map(l => [l[1], l[2]])).toEqual([['Một.', 0], ['Hai.', 2], ['Ba bốn năm.', 30.5], ['Sáu bảy tám.', 59]]);
  });

  it('mergeChunks + whisperLines: chữ bị cắt ở mép đoạn nối vào dòng trước, câu lặp qua mép đoạn bị lọc', () => {
    const d = mergeChunks([
      { at: 0, data: { segments: [{ start: 27, end: 30, text: ' Mình bàn về k', words: [{ word: ' Mình' }] }] } },
      { at: 30, data: { segments: [{ start: 0, end: 1, text: 'ế hoạch', words: [{ word: 'ế' }] }, { start: 1, end: 3, text: ' Chốt phương án hai nhé.', words: [{ word: ' Chốt' }] }, { start: 3, end: 5, text: ' Chốt phương án hai nhé.', words: [{ word: ' Chốt' }] }] } },
    ]);
    expect(whisperLines(d).map(l => [l[1], l[2], l[3]])).toEqual([['Mình bàn về kế hoạch', 27, 31], ['Chốt phương án hai nhé.', 31, 33]]);
  });
});
