import { mem, mountApp } from './helpers/env';
import { hears, hiss, leak, mix, RATE, SLOT, voice, wordAt } from './helpers/voices';
import { beforeEach, describe, expect, it } from 'vitest';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { lockTrackLang, mainLang, setTrackLang, trackLang, trackLangAuto, trackLangCuts } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { TranscriptLine } from '../../src/data/types';
import { appendLine, dropLine, fixLine, newLines } from '../../src/recording/live';
import { finishLive, LiveLangs } from '../../src/recording/live-tap';
import { render } from '../../src/router';
import { OTHER_SPEAKER, speakerOf } from '../../src/transcript/channels';
import { ensureLine } from '../../src/transcript/window';
import { barCurLine, speakerMenu, startEdit } from '../../src/transcript/edit';
import { Bleed, trackMutes } from '../../src/transcript/bleed';
import { LiveSession } from '../../src/transcript/live';
import { type Segment, Segmenter, type Track } from '../../src/transcript/segmenter';
import { whisperLines } from '../../src/transcript/whisper';

/* #287: "Bạn" (micro) và "Người khác" (âm thanh của máy) được chép riêng, mỗi track một ngôn ngữ. Server giả (helpers/voices.ts) nghe lại đúng các
   chữ có trong âm thanh nó nhận: chữ "v…" là lời của Bạn, "e…" là lời của người khác. */
const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
const range = (from: number, to: number) => Array.from({ length: Math.round((to - from) / SLOT) }, (_, i) => Math.round(from / SLOT) + i);
const words = (prefix: string, from: number, to: number) => range(from, to).map(k => wordAt(prefix, k));

/** Ghi giả: đưa hai kênh vào LiveSession từng 0,1 giây. langs: ngôn ngữ của mỗi track; hold: request chờ tới lúc được thả */
async function record(mic: Float32Array, sys: Float32Array | null, voices: Parameters<typeof hears>[2], opts: { lines?: (l: TranscriptLine) => void; onChunk?: (t: number, s: LiveSession) => void } = {}) {
  const out: TranscriptLine[] = []; const sent: Segment[] = [];
  const s = new LiveSession({
    async transcribe(seg, prev) { sent.push(seg); return whisperLines({ segments: hears(seg.pcm, seg.start, voices) }, speakerOf(seg.track), prev); },
    onLine: l => { out.push(l); opts.lines?.(l); },
  });
  for (let i = 0; i < mic.length; i += 1600) { s.feed(mic.slice(i, i + 1600), sys && sys.slice(i, i + 1600)); opts.onChunk?.(i / RATE, s); await flush(); }
  const r = await s.finish();
  const said = (who: string) => out.filter(l => l[0] === who).flatMap(l => l[1].replace(/[.]/g, '').split(' '));
  return { out, sent, r, me: said('me'), them: said(OTHER_SPEAKER) };
}

describe('hai track, hai người nói', { timeout: 30_000 }, () => {
  it('nói lần lượt: mỗi câu đúng người, không thiếu và không lặp chữ', async () => {
    const me = voice(24, [[1, 5], [13, 17]], 1); const them = voice(24, [[7, 11], [19, 22]], 2);
    const { me: a, them: b, sent, r } = await record(hiss(me), them, [{ ref: me, prefix: 'v' }, { ref: them, prefix: 'e' }]);
    expect(r).toMatchObject({ ok: true });
    expect(a).toEqual([...words('v', 1, 5), ...words('v', 13, 17)]); expect(b).toEqual([...words('e', 7, 11), ...words('e', 19, 22)]);
    expect(sent.map(s => s.track)).toEqual(['me', 'them', 'me', 'them']);
  });
  it('hai người nói cùng lúc (tai nghe): cả hai có đủ chữ, không câu nào sang người kia', async () => {
    const me = voice(20, [[2, 14]], 1); const them = voice(20, [[1, 16]], 2);
    const { me: a, them: b, sent } = await record(hiss(me), them, [{ ref: me, prefix: 'v' }, { ref: them, prefix: 'e' }]);
    expect(a).toEqual(words('v', 2, 14)); expect(b).toEqual(words('e', 1, 16));
    // Hai track lần lượt được chép: không track nào chờ track kia nói hết
    expect(new Set(sent.slice(0, 2).map(s => s.track)).size).toBe(2);
  });
  it('còn đoạn của người kia đang chờ: không gửi kèm câu trước, để hàng chờ không dài thêm (#330)', async () => {
    const them = voice(12, [[0.5, 3], [3.5, 6]], 2), me = hiss(voice(12, [[3.2, 5.7]], 1)); const sent: Segment[] = []; let open: (() => void) | null = null;
    const run = async (hold: boolean) => {
      sent.length = 0; const s = new LiveSession({ async transcribe(g) { sent.push(g); if (hold && sent.length === 1) await new Promise<void>(r => { open = r; }); return [[speakerOf(g.track), g.track === 'me' ? 'Mình đồng ý.' : `Câu ${'một hai ba'.split(' ')[sent.length - 1]} của họ.`, 0, g.pcm.length / RATE]]; }, onLine: () => {} });
      for (let i = 0; i < me.length; i += 1600) { if (i / RATE === 8) open?.(); s.feed(me.slice(i, i + 1600), them.slice(i, i + 1600)); await flush(); } await s.finish();
    };
    await run(true); expect(sent.map(g => g.track)).toEqual(['them', 'them', 'me']); expect(sent[1].joined).toBe(true); expect(sent[1].overlap).toBeUndefined();
    await run(false); expect(sent.find(g => g.overlap)?.track).toBe('them');
  });
  it('chỉ có micro: một track không tên, mọi dòng là của Bạn', async () => {
    const me = voice(12, [[1, 9]], 1); const { me: a, sent } = await record(hiss(me), null, [{ ref: me, prefix: 'v' }]);
    expect(a).toEqual(words('v', 1, 9)); expect(sent.every(s => s.track === undefined)).toBe(true);
  });
});

describe('tiếng người khác lọt vào micro (không đeo tai nghe)', { timeout: 30_000 }, () => {
  for (const gain of [0.7, 0.18]) it(`chỉ người khác nói, lọt vào ×${gain}: không có dòng nào của Bạn`, async () => {
    const them = voice(40, [[1, 9], [10, 19], [20, 28], [29, 38]], 2); const echo = leak(them, gain);
    const { me, them: b } = await record(hiss(echo), them, [{ ref: echo, prefix: 'e' }, { ref: them, prefix: 'e' }]);
    expect(b.length).toBeGreaterThan(60); expect(me).toEqual([]);
  });
  it('câu lặp của Bạn ra trước câu gốc: gỡ khi câu gốc tới; câu trả lời thật còn lại', async () => {
    const texts: Record<string, string[]> = { me: ['Phát hành bản beta vào thứ sáu.', 'Mình thấy hơi gấp đó.'], them: ['Chúng ta sẽ phát hành bản beta vào thứ sáu tuần này.'] }; const dropped: string[] = []; const out: string[] = [];
    const s = new LiveSession({ transcribe: async g => [[speakerOf(g.track), texts[g.track!].shift()!, 0, g.pcm.length / RATE]], onLine: l => { out.push(l[1]); }, onDrop: l => { dropped.push(l[1]); } });
    // Lọt vào lúc chưa đo được mức lọt: 1 giây đầu câu của người khác to hơn phần còn lại, và đoạn của Bạn đóng trước
    const them = voice(12, [[1, 6]], 2); const me = mix(voice(12, [[8, 10]], 1), leak(them, 0.4).map((x, i) => (i < 2 * RATE ? x : x * 0.02))); for (let i = 0; i < me.length; i += 1600) { s.feed(me.slice(i, i + 1600), them.slice(i, i + 1600)); await flush(); } await s.finish();
    expect(out).toHaveLength(3); expect(out[0]).toBe('Phát hành bản beta vào thứ sáu.'); expect(dropped).toEqual(['Phát hành bản beta vào thứ sáu.']);
  });
  /** Đeo tai nghe: micro chỉ có giọng Bạn. Mỗi track một câu */
  async function headset(mine: [number, number], theirs: [number, number], me: string, them: string) {
    const out: string[] = []; const dropped: string[] = [];
    const s = new LiveSession({ transcribe: async g => [[speakerOf(g.track), g.track === 'me' ? me : them, 0, g.pcm.length / RATE]], onLine: l => { out.push(l[1]); }, onDrop: l => { dropped.push(l[1]); } });
    const a = hiss(voice(12, [mine], 1)), b = voice(12, [theirs], 2); for (let i = 0; i < a.length; i += 1600) { s.feed(a.slice(i, i + 1600), b.slice(i, i + 1600)); await flush(); } await s.finish(); return { out, dropped };
  }
  it('đeo tai nghe, câu trả lời nhắc lại chữ của câu hỏi: còn nguyên, cả khi nói chồng lên câu hỏi', async () => {
    const q = 'Phương án này có làm được trong tuần này không?', r = 'Làm được trong tuần này.';
    expect(await headset([7, 9], [2, 6], r, q)).toEqual({ out: [q, r], dropped: [] });
    const over = await headset([3, 5], [2, 7], r, q); expect(over.dropped).toEqual([]); expect(over.out.sort()).toEqual([r, q].sort());
  });
  it('kênh máy kêu đều, bộ nén để lẫn một chút tiếng của micro vào đó: tiếng ngắn của Bạn còn nguyên', async () => {
    const n = 4 * RATE; const noise = (seed: number) => { let x = seed; return () => ((x = (x * 16807) % 2147483647) / 2147483647) * 2 - 1; }; const a = noise(3), b = noise(5);
    const tap = (i: number, fade: number) => { const p = i % 8000; return p < 500 ? 1 : Math.exp(-(p - 500) / fade); };
    const mic = Float32Array.from({ length: n }, (_, i) => 0.4 * a() * tap(i, 250)), sys = Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / RATE) + 0.003 * b() * tap(i, 1500));
    const m = await trackMutes(i => mic[i], i => sys[i], n);
    expect(m.echo.found).toBe(false); expect([...mic].some((x, i) => Math.abs(x) > 0.01 && m.me[Math.floor(i / 512)])).toBe(false);
  });
  it('Bleed.maybe: tiếng lọt, giọng khác, kênh máy im, chưa đủ dữ liệu', () => {
    const them = voice(20, [[1, 9]], 2); const run = (mic: Float32Array, sys = them) => { const b = new Bleed(); for (let i = 0; i + 512 <= mic.length; i += 512) b.push(mic.subarray(i, i + 512), sys.subarray(i, i + 512)); return b; };
    expect(run(hiss(leak(them, 0.4))).maybe(3, 6)).toBe(true);
    const own = run(hiss(voice(20, [[1, 16]], 1))); expect(own.maybe(3, 6)).toBe(false); expect(own.maybe(11, 14)).toBe(false);
    // Bạn nói chen ngay sau khoảng lọt: khoảng lọt đã nhận ra thì vẫn là tiếng lọt
    const echo = leak(them, 0.4); expect(run(hiss(mix(echo.map((x, i) => (i < 4 * RATE ? x : 0)), voice(20, [[4, 9]], 1)))).maybe(3.7, 3.9)).toBe(true);
    // Người khác chỉ nói 1 giây: chưa đủ để nói là khác nhau
    expect(run(hiss(voice(20, [[1, 2]], 1)), voice(20, [[1, 2]], 2)).maybe(1, 2)).toBe(true);
  });
  it('Bạn trả lời sau khi họ nói: lời của Bạn còn đủ, không lẫn chữ lọt vào', async () => {
    const them = voice(40, [[1, 9], [10, 19], [28, 34]], 2); const me = voice(40, [[21, 26], [35, 38]], 1); const echo = leak(them, 0.4);
    const got = await record(hiss(mix(me, echo)), them, [{ ref: me, prefix: 'v' }, { ref: echo, prefix: 'e' }, { ref: them, prefix: 'e' }]);
    expect(got.me).toEqual([...words('v', 21, 26), ...words('v', 35, 38)]);
  });
});

describe('ngôn ngữ của từng track', () => {
  const seg = (track: Track | undefined, start: number, seconds: number): Segment => ({ track, start, pcm: new Float32Array(seconds * RATE) });
  /** Server giả: nghe ra `real` khi gửi 'auto', còn lại dùng ngôn ngữ được gửi */
  const server = (real: string, probs = { vi: real === 'vi' ? 0.9 : 0.05, en: real === 'en' ? 0.9 : 0.05 }) => { const langs: string[] = []; return { langs, send: async (lang: string) => { langs.push(lang); return { language: lang === 'auto' ? real : lang, language_probabilities: probs, segments: [{ start: 0, end: 1, text: ' lời' }] }; } }; };
  let n: any;
  beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.languageFollowsUi = false; state.settings.language = 'auto'; n = blankNote('Họp'); n.audio = { channels: 'mic+system' }; });
  const langs = () => new LiveLangs({ lang: (t, at) => trackLang(n, t!, at), lock: (t, l) => lockTrackLang(n, t, l) });

  it('cuộc họp có ngôn ngữ: gửi thẳng ngôn ngữ đó cho cả hai track, một request mỗi đoạn', async () => {
    state.settings.language = 'en'; const l = langs(); const s = server('vi');
    await l.ask(seg('me', 0, 5), s.send); await l.ask(seg('them', 0, 5), s.send); l.close();
    expect(s.langs).toEqual(['en', 'en']); expect(n.trackLang).toBeUndefined(); expect(l.wrong).toBe(false);
  });
  it('đoạn gửi lại riêng không được tính thêm vào 30 giây nghe để khoá ngôn ngữ (#330)', async () => {
    const l = langs(); const s = server('vi');
    for (let i = 0; i < 4; i++) { await l.ask({ ...seg('them', i * 5, 7), overlap: 2 }, s.send); await l.ask({ ...seg('them', i * 5 + 2, 5), again: true }, s.send); }
    expect(trackLang(n, 'them')).toBe('auto'); await l.ask(seg('them', 20, 10), s.send); expect(trackLang(n, 'them')).toBe('vi');
  });
  it('đoạn của Bạn gửi kèm câu trước: chỉ phần của đoạn mới được xét có phải tiếng lọt vào không (#330)', async () => {
    const heard = async (from: number) => { const l = new LiveLangs({ lang: t => (t === 'them' ? 'en' : 'vi') }); await l.ask({ ...seg('me', 10, 7), overlap: 4 }, server('en').send); l.close(a => a < from); return l.wrong; };
    expect(await heard(14)).toBe(false); expect(await heard(14.1)).toBe(true);
  });
  it('Tự nhận: mỗi track khoá ngôn ngữ của nó khi nghe đủ 30 giây, sau đó gửi thẳng', async () => {
    const l = langs(); const vi = server('vi'), en = server('en');
    for (let i = 0; i < 5; i++) { await l.ask(seg('me', i * 10, 7), vi.send); await l.ask(seg('them', i * 10, 7), en.send); }
    expect(trackLang(n, 'me')).toBe('vi'); expect(trackLang(n, 'them')).toBe('en'); expect(trackLangAuto(n, 'them')).toBe(true);
    await l.ask(seg('them', 60, 5), en.send);
    expect(en.langs).toEqual(['auto', 'auto', 'auto', 'auto', 'auto', 'en']); expect(l.wrong).toBe(false); expect(mainLang(n)).toBe('vi');
  });
  it('một đoạn ngắn bị nghe nhầm thứ tiếng khác được gửi lại bằng ngôn ngữ đã nghe từ đầu', async () => {
    const l = langs(); const en = server('en');
    await l.ask(seg('them', 0, 10), en.send);
    const odd = server('vi'); const data = await l.ask(seg('them', 11, 1), odd.send);
    expect(odd.langs).toEqual(['auto', 'en']); expect(data.language).toBe('en');
  });
  it('Bạn chỉ gõ phím: server trả segments rỗng kèm xác suất của người khác, không tính và không khoá', async () => {
    const l = langs(); const sentLangs: string[] = []; const typing = async (lang: string) => { sentLangs.push(lang); return { language: 'en', language_probabilities: { vi: 0.01, en: 0.98 }, segments: [] }; };
    for (let i = 0; i < 6; i++) await l.ask(seg('me', i * 10, 9), typing);
    expect(sentLangs).toEqual(Array(6).fill('auto')); expect(trackLang(n, 'me')).toBe('auto');
    await l.ask(seg('me', 60, 8), server('vi').send); l.close(); expect(trackLang(n, 'me')).toBe('vi'); expect(l.wrong).toBe(false);
    const quiet = langs(); await quiet.ask(seg('them', 0, 40), typing); quiet.close(); expect(trackLang(n, 'them')).toBe('auto');
  });
  it('đoạn đầu chép bằng ngôn ngữ khác ngôn ngữ đã khoá: báo cần chép lại cả file', async () => {
    const l = langs(); await l.ask(seg('them', 0, 2), server('vi').send); await l.ask(seg('them', 3, 15), server('en').send); l.close();
    expect(trackLang(n, 'them')).toBe('en'); expect(l.wrong).toBe(true);
  });
  it('dừng ghi trước 30 giây: khoá theo phần đã nghe', async () => {
    const l = langs(); await l.ask(seg('them', 0, 4), server('en').send); expect(trackLang(n, 'them')).toBe('auto'); l.close();
    expect(trackLang(n, 'them')).toBe('en'); expect(trackLang(n, 'me')).toBe('auto'); expect(mainLang(n)).toBe('en'); expect(l.wrong).toBe(false);
  });
  it('người dùng chọn ngôn ngữ trong lúc chờ server: lựa chọn đó không bị ngôn ngữ tự nhận ghi đè', async () => {
    const l = langs(); await l.ask(seg('them', 0, 40), async lang => { setTrackLang(n, 'them', 'en'); return server('vi').send(lang); }); expect(trackLang(n, 'them')).toBe('en');
  });
  it('finishLive: khoá ngôn ngữ đã nghe; có đoạn chép sai ngôn ngữ thì báo chép lại', async () => {
    const stop = (l: LiveLangs) => finishLive({ session: { finish: async () => ({ ok: true, lines: 2 }) }, langs: l, model: { used: false } } as any);
    const a = langs(); await a.ask(seg('them', 0, 4), server('en').send); expect(await stop(a)).toEqual({ ok: true, lines: 2 }); expect(trackLang(n, 'them')).toBe('en');
    delete n.trackLang; const b = langs(); await b.ask(seg('them', 0, 2), server('vi').send); await b.ask(seg('them', 3, 15), server('en').send); expect(await stop(b)).toMatchObject({ redo: true });
  });
  it('chỉ có micro: vẫn gửi "auto" như trước, một request, không khoá', async () => {
    const l = new LiveLangs({ lang: () => 'auto' }); const s = server('en'); for (let i = 0; i < 8; i++) await l.ask(seg(undefined, i * 6, 5), s.send); l.close();
    expect(s.langs).toEqual(Array(8).fill('auto')); expect(l.wrong).toBe(false);
  });
  it('đổi ngôn ngữ của một track giữa chừng: câu trước đó và track kia giữ nguyên', () => {
    state.settings.language = 'vi'; setTrackLang(n, 'them', 'en', 40);
    expect(trackLang(n, 'them', 39.9)).toBe('vi'); expect(trackLang(n, 'them', 40)).toBe('en'); expect(trackLang(n, 'me', 50)).toBe('vi'); expect(trackLangCuts(n, 'them')).toEqual([40]);
    setTrackLang(n, 'them', 'vi', 20); expect(n.trackLang.them).toEqual([{ from: 20, lang: 'vi' }]); expect(trackLangCuts(n, 'them')).toEqual([]);
  });
  it('người dùng chọn thì app không tự khoá đè lên; phần trước chỗ chọn vẫn được nhận', async () => {
    const l = langs(); await l.ask(seg('them', 0, 10), server('vi').send); setTrackLang(n, 'them', 'en', 12);
    const s = server('vi'); await l.ask(seg('them', 12, 25), s.send); l.close();
    expect(s.langs).toEqual(['en']); expect(trackLang(n, 'them')).toBe('en'); expect(trackLang(n, 'them', 5)).toBe('vi'); expect(trackLangAuto(n, 'them')).toBe(false);
  });
  it('giây đổi cộng dồn bằng số thực, lệch dưới 1 mili giây với giây tính từ chỉ số mẫu: vẫn là ngôn ngữ mới', () => {
    state.settings.language = 'vi'; setTrackLang(n, 'them', 'en', 84.83200000000001); expect(trackLang(n, 'them', 84.832)).toBe('en'); expect(trackLang(n, 'them', 84.8)).toBe('vi');
  });
  it('chọn ngôn ngữ trong lúc đang nói: áp dụng từ đầu câu đó; track chưa có câu nào thì từ đầu file', async () => {
    const them = voice(16, [[1, 4], [7, 12]], 2); const at: Record<string, number> = {};
    await record(new Float32Array(them.length), them, [{ ref: them, prefix: 'e' }], { onChunk: (t, s) => { if (Math.abs(t - 3) < 0.01) at.first = s.turnStart('them'); if (Math.abs(t - 10) < 0.01) at.mid = s.turnStart('them'); if (Math.abs(t - 14.5) < 0.01) at.quiet = s.turnStart('them'); at.me = s.turnStart('me'); } });
    expect(at.first).toBe(0); expect(at.mid).toBeGreaterThan(6); expect(at.mid).toBeLessThan(7.05); expect(at.quiet).toBeGreaterThan(14); expect(at.me).toBe(0);
  });
});

describe('các lượt chưa có chữ (#329)', { timeout: 30_000 }, () => {
  /** Server giữ mọi request tới khi go(). stop: dừng đưa âm thanh ở giây này */
  async function waiting(me: Float32Array, them: Float32Array | null, stop = Infinity) {
    const seen: string[][] = []; let go!: () => void; const gate = new Promise<void>(r => { go = r; });
    const s: LiveSession = new LiveSession({ async transcribe(g) { await gate; return [[speakerOf(g.track), 'Chữ.', 0, 1]]; }, onLine: (_l, track) => { seen.push([track || '', ...s.turns.map(x => x.track)]); } });
    for (let i = 0; i < Math.min(me.length, stop * RATE); i += 1600) { s.feed(me.slice(i, i + 1600), them && them.slice(i, i + 1600)); await flush(); }
    return { s, seen, go };
  }
  it('theo giờ nói, mỗi lượt một dòng kể cả lượt bị cắt nhiều đoạn; chữ của lượt tới thì lượt không còn', async () => {
    const { s, seen, go } = await waiting(hiss(voice(30, [[1, 4], [18, 21]], 1)), voice(30, [[6, 16]], 2)); const t = s.turns;
    expect(t.map(x => x.track)).toEqual(['me', 'them', 'me']); [1, 6, 18].forEach((at, i) => expect(Math.abs(t[i]!.from - at)).toBeLessThan(.6)); expect(t[1]!.to - t[1]!.from).toBeGreaterThan(9);
    go(); await s.finish(); expect(seen[0]).toEqual(['me', 'them', 'me']); expect(s.turns).toEqual([]);
  });
  it('đang nói dở cũng là một lượt; tiếng quá ngắn thì chưa', async () => {
    const them = voice(12, [[2, 10]], 2); const none = hiss(new Float32Array(them.length));
    expect((await waiting(none, them, 2.1)).s.turns).toEqual([]); expect((await waiting(none, them, 5)).s.turns.map(x => x.track)).toEqual(['them']);
  });
  it('tiếng loa lọt vào micro, chưa đo được mức lọt: không có lượt của Bạn', async () => {
    const them = voice(6, [[1, 5]], 2); const { s } = await waiting(hiss(leak(them, .7)), them, 2); expect(s.turns.map(x => x.track)).toEqual(['them']);
  });
  it('chỉ có micro, hay chép trực tiếp đã lỗi: không có lượt nào', async () => {
    const me = hiss(voice(8, [[1, 7]], 1)); expect((await waiting(me, null)).s.turns).toEqual([]);
    const { s } = await waiting(me, new Float32Array(me.length)); expect(s.turns).toHaveLength(1); (s as any).failed = true; expect(s.turns).toEqual([]);
  });
});

describe('hàng đợi khi server chậm', { timeout: 30_000 }, () => {
  /** Server giữ request đầu tới khi hết âm thanh; trả về các đoạn đã gửi sau đó */
  async function backlog(me: Float32Array, them: Float32Array, sameLang?: (a: Segment, b: Segment) => boolean) {
    const sent: Segment[] = []; let go!: () => void; const gate = new Promise<void>(r => { go = r; });
    const s = new LiveSession({ sameLang, async transcribe(g) { sent.push(g); await gate; return []; }, onLine() {} });
    for (let i = 0; i < me.length; i += 1600) { s.feed(me.slice(i, i + 1600), them.slice(i, i + 1600)); await flush(); }
    go(); await s.finish(); return sent;
  }
  it('hai người nói liền: các đoạn cùng track được ghép lại, không ghép hai track', async () => {
    const sent = await backlog(hiss(voice(24, [[1, 22]], 1)), voice(24, [[1, 22]], 2));
    expect(sent.length).toBeLessThanOrEqual(5); for (const t of ['me', 'them']) expect(sent.some(g => g.track === t && g.pcm.length > 10 * RATE)).toBe(true);
  });
  /** Đưa thẳng các đoạn vào hàng đợi (hai track), trả thứ tự gửi và các dòng ra */
  async function queued(segs: Partial<Segment>[], texts: Record<string, string[]>) {
    const order: string[] = []; const out: string[] = [];
    const s = new LiveSession({ transcribe: async g => { order.push(g.track!); return [[speakerOf(g.track), texts[g.track!].shift()!, 0, g.pcm.length / RATE]]; }, onLine: l => { out.push(l[1]); } });
    const hop = new Float32Array(1600); s.feed(hop, hop); (s as any).queue.push(...segs.map(x => ({ pcm: new Float32Array(3 * RATE), ...x }))); await s.finish(); return { order, out };
  }
  it('đoạn của Bạn nhường đoạn của người khác nói cùng lúc; khác lúc thì không', async () => {
    expect((await queued([{ track: 'me', start: 0 }, { track: 'them', start: 1 }], { me: ['Một.'], them: ['Hai.'] })).order).toEqual(['them', 'me']);
    expect((await queued([{ track: 'me', start: 0 }, { track: 'them', start: 5 }], { me: ['Một.'], them: ['Hai.'] })).order).toEqual(['me', 'them']);
  });
  it('đoạn sau chỗ cắt chỉ là tiếng lọt nên bị bỏ: chữ cuối của đoạn trước vẫn ra, cả khi dừng ghi ngay', async () => {
    const cut = { track: 'me' as const, start: 0, clipped: true };
    expect((await queued([cut], { me: ['Mình chốt phương án hai'] })).out.join(' ')).toBe('Mình chốt phương án hai');
    expect((await queued([cut, { track: 'me', start: 9 }], { me: ['Mình chốt phương án hai', 'Rồi nhé.'] })).out.join(' ')).toBe('Mình chốt phương án hai Rồi nhé.');
  });
  it('tiếng lọt nhỏ kéo dài không đẩy ngưỡng lên che lời của Bạn', () => {
    const s = new Segmenter('me'); let open = false;
    // 20 giây tiếng lọt nhỏ hơn ngưỡng (0,009), rồi Bạn nói nhỏ (0,016). Mỗi 0,5 giây có 0,1 giây im
    const a = Float32Array.from({ length: 24 * RATE }, (_, i) => (i % 8000 < 6400 ? (i < 20 * RATE ? 0.009 : 0.016) * Math.SQRT2 * Math.sin(i / 8) : 0));
    for (let i = 0; i < a.length; i += 1600) { s.push(a.slice(i, i + 1600)); if (i > 20.5 * RATE && s.isOpen) open = true; }
    expect(open).toBe(true);
  });
  it('không ghép hai đoạn ở hai bên chỗ đổi ngôn ngữ', async () => {
    const quiet = new Float32Array(24 * RATE); const them = voice(24, [[1, 22]], 2); const cut = 12;
    const sent = await backlog(quiet, them, (a, b) => (a.start < cut) === (b.start < cut));
    const starts = sent.map(g => g.start); expect(starts.some(x => x >= cut && x < 18)).toBe(true);
    expect(sent.filter(g => g.start < cut).every(g => g.start + g.pcm.length / RATE < cut + 8)).toBe(true);
  });
});

describe('dòng lời thoại theo giờ nói', { timeout: 30_000 }, () => {
  let n: any;
  beforeEach(() => {
    mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; ui.tEdit = null; ui.chatOpen = false;
    n = blankNote('Họp'); n.tsource = 'whisper-pending'; n.transcript = [['minh', 'Từ bản ghi trước.', 900, 901]]; state.notes.unshift(n); newLines(n);
    Object.assign(rec, { active: true, noteId: n.id, paused: false, mode: 'real' }); location.hash = '#/note/' + n.id; render();
  });
  const add = (who: string, text: string, from: number) => appendLine(n, [who, text, from, from + 1]);
  const shown = () => [...document.querySelectorAll<HTMLElement>('#transcript-list .t-line[data-i]')].map(l => [+l.dataset.i!, l.querySelector('.t-text')!.textContent]);

  it('câu nói trước mà chép xong sau thì chen vào đúng chỗ, trong dữ liệu và trên màn hình; không vượt lời thoại có từ trước', () => {
    add('me', 'Một.', 1); add('me', 'Ba.', 6); add('me', 'Bốn.', 9); add(OTHER_SPEAKER, 'Hai.', 3); add(OTHER_SPEAKER, 'Không.', 0.5);
    const want = ['Từ bản ghi trước.', 'Một.', 'Hai.', 'Không.', 'Ba.', 'Bốn.'];
    expect(n.transcript.map((l: any) => l[1])).toEqual(want); expect(shown()).toEqual(want.map((x, i) => [i, x]));
  });
  it('dòng chen vào khi đang sửa: ô sửa, chữ đang gõ và con trỏ còn nguyên, lưu đúng dòng', () => {
    add('me', 'Một.', 1); add('me', 'Ba.', 6); startEdit(n.id, 2);
    const el = document.querySelector<HTMLElement>('#transcript-list [data-tedit]')!; el.textContent = 'Ba sửa'; el.focus();
    add(OTHER_SPEAKER, 'Hai.', 3);
    expect(document.querySelector('#transcript-list [data-tedit]')).toBe(el); expect(document.activeElement).toBe(el); expect(el.textContent).toBe('Ba sửa'); expect(el.dataset.tedit).toBe('3'); expect(el.getAttribute('aria-label')).toContain('4');
    expect(shown().map(x => x[0])).toEqual([0, 1, 2, 3]);
  });
  it('gỡ câu lặp ở giữa: các dòng sau đánh lại số, dòng đang sửa còn nguyên; dòng đã sửa hay đang mở menu thì không gỡ', () => {
    add('me', 'Lặp.', 1); add('me', 'Ba.', 6); add('me', 'Bốn.', 9); const [, a, b, c] = n.transcript; startEdit(n.id, 3);
    const el = document.querySelector<HTMLElement>('#transcript-list [data-tedit]')!; el.focus(); el.textContent = 'Bốn sửa';
    dropLine(n, a); expect(n.transcript.map((l: any) => l[1])).toEqual(['Từ bản ghi trước.', 'Ba.', 'Bốn.']); expect(shown().map(x => x[0])).toEqual([0, 1, 2]); expect(document.activeElement).toBe(el); expect(el.dataset.tedit).toBe('2');
    dropLine(n, c); expect(n.transcript).toContain(c); el.blur(); ui.tEdit = { id: n.id, line: c }; dropLine(n, c); expect(n.transcript).toContain(c); ui.tEdit = null; b[4] = 1; dropLine(n, b); expect(n.transcript).toContain(b); b.length = 4;
    speakerMenu(n.id, 1, document.querySelector<HTMLElement>('.t-spk[data-i="1"]')!); dropLine(n, b); expect(n.transcript).toContain(b);
  });
  it('đổi phần cuối dòng trước (#330): giữ node và mốc đầu; dòng đã sửa, đang sửa, đang focus, đang mở menu, đang chọn chữ hay đã xoá thì giữ nguyên', () => {
    add('me', 'Ngân sách là 100.', 1); add('me', 'Hai.', 6); const [, a, b] = n.transcript; const row = (i: number) => document.querySelector<HTMLElement>(`#transcript-list .t-line[data-i="${i}"]`)!; const node = row(1);
    expect(fixLine(n, a, 'Ngân sách là', 1.6)).toBe(true); expect(a).toEqual(['me', 'Ngân sách là', 1, 1.6]); expect(row(1)).toBe(node); expect(shown()[1]).toEqual([1, 'Ngân sách là']);
    const kept = () => { expect(fixLine(n, b, 'X', 6.5)).toBe(false); expect(b[1]).toBe('Hai.'); expect(b[3]).toBe(7); };
    b[4] = 1; kept(); b.length = 4; ui.tEdit = { id: n.id, line: b }; kept(); ui.tEdit = null;
    row(2).focus(); kept(); row(2).blur();
    const sel = getSelection()!; sel.selectAllChildren(row(2).querySelector('.t-text')!); kept(); sel.removeAllRanges();
    speakerMenu(n.id, 2, document.querySelector<HTMLElement>('.t-spk[data-i="2"]')!); kept();
    expect(fixLine(n, ['me', 'Không còn.', 1, 2], 'X', 2)).toBe(false);
  });
  it('thanh tìm đang mở: dòng chen vào có cùng chữ thì vẫn đứng ở chỗ khớp cũ', () => {
    add('me', 'Beta một.', 1); add('me', 'Beta ba.', 6); ui.tBar = { id: n.id, q: 'beta', rep: '', cur: 1, offer: '' }; expect(barCurLine(n)).toBe(2);
    add(OTHER_SPEAKER, 'Beta hai.', 3); expect(n.transcript[barCurLine(n)][1]).toBe('Beta ba.'); ui.tBar = null;
  });
  it('lời thoại dài đang đọc ở giữa: dòng chen vào sau cửa sổ không kéo cửa sổ đi, số dòng vẫn đúng', () => {
    n.transcript = []; render(); for (let i = 0; i < 320; i++) appendLine(n, ['me', 'Dòng ' + i, i * 4, i * 4 + 2]);
    ensureLine(n, 20); const first = shown()[0][0]; appendLine(n, [OTHER_SPEAKER, 'Chen.', 1201, 1203]);
    expect(shown()[0][0]).toBe(first); expect(n.transcript[301][1]).toBe('Chen.'); expect(shown().every(([i, x]) => n.transcript[i as number][1] === x)).toBe(true);
    ensureLine(n, 301); expect(shown().find(x => x[0] === 301)![1]).toBe('Chen.'); expect(shown().every(([i, x]) => n.transcript[i as number][1] === x)).toBe(true);
  });
  it('lời thoại dài đang đọc ở giữa: dòng chen vào trước cửa sổ thì vẫn thấy đúng các dòng đang đọc', () => {
    n.transcript = []; render(); for (let i = 0; i < 500; i++) appendLine(n, ['me', 'Dòng ' + i, i * 4, i * 4 + 2]);
    ensureLine(n, 200); const before = shown().map(x => x[1]); expect(shown()[0][0]).toBeGreaterThan(20); appendLine(n, [OTHER_SPEAKER, 'Chen.', 41, 43]); expect(n.transcript[11][1]).toBe('Chen.'); expect(shown().map(x => x[1])).toEqual(before);
  });
  it('dòng chen vào khi menu người nói đang mở: menu vẫn sửa đúng dòng đã bấm', () => {
    add('me', 'Một.', 1); add('me', 'Ba.', 6); speakerMenu(n.id, 2, document.querySelector<HTMLElement>('.t-spk[data-i="2"]')!);
    add(OTHER_SPEAKER, 'Hai.', 3);
    const items = [...document.querySelectorAll<HTMLElement>('[data-action="t-spk-set"], [data-action="t-spk-new"]')]; expect(items.length).toBeGreaterThan(1);
    expect(items.every(x => x.dataset.i === '3')).toBe(true);
  });
});
