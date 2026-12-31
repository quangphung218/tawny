import { mem, mountApp } from './helpers/env';
import { beforeEach, describe, expect, it } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { lockTrackLang, setTrackLang, trackLang, trackLangAuto, trackLangCuts, usedTrackLang } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { finishLive, LiveLangs } from '../../src/recording/live-tap';
import { switchAt } from '../../src/transcript/lang-cut';
import { SEG_RATE, type Segment, type Track } from '../../src/transcript/segmenter';

/* #393: người khác đổi tiếng giữa cuộc họp. Chữ trực tiếp đúng thứ tiếng của từng câu, và lượt chép lại sau khi dừng không đổi phần đang đúng thành câu sai. */
type L = 'vi' | 'en' | 'ja';
const P: Record<string, Record<string, number>> = { vi: { vi: 0.95, en: 0.01 }, en: { en: 0.95, vi: 0.01 }, ja: { ja: 0.9, en: 0.04, vi: 0.005 }, heavy: { vi: 0.45, en: 0.2 }, unsure: { vi: 0.4, en: 0.35 }, faint: { vi: 0.07, en: 0.2 } };
let n: any; let sent: string[];
const app = (language: string, follows = true) => { state.settings.language = language; state.settings.languageFollowsUi = follows; n = blankNote('Họp'); n.recLang = language; n.audio = { channels: 'mic+system' }; sent = []; };
const live = () => new LiveLangs({ lang: (t, at) => trackLang(n, t!, at), auto: (t, at) => trackLangAuto(n, t, at), lock: (t, l, from) => lockTrackLang(n, t, l, from) });
const seg = (start: number, seconds: number, more: Partial<Segment> = {}, track: Track = 'them'): Segment => ({ track, start, pcm: new Float32Array(seconds * SEG_RATE), ...more });
/** Một câu: nói tiếng gì, dài mấy giây. Trả ngôn ngữ đã dùng cho chữ hiện ra */
const say = async (l: LiveLangs, s: Segment, real: string) => (await l.ask(s, async lang => { sent.push(lang); return { language: lang === 'auto' ? real : lang, language_probabilities: P[real], segments: [{ start: 0, end: 1, text: lang }] }; })).segments[0].text as string;
async function talk(l: LiveLangs, list: [real: string, seconds: number][], from = 0) { const out: string[] = []; let at = from; for (const [real, sec] of list) { out.push(await say(l, seg(at, sec), real)); at += sec + 1; } return out; }
const many = (real: string, count: number, sec = 4): [string, number][] => Array.from({ length: count }, () => [real, sec]);
const stop = (l: LiveLangs) => finishLive({ session: { finish: async () => ({ ok: true, lines: 2 }), maybeEcho: () => false }, langs: l, model: { used: false } } as any);
beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; });

describe('đổi tiếng giữa cuộc họp', () => {
  for (const [ui, a, b] of [['vi', 'en', 'vi'], ['vi', 'vi', 'en'], ['en', 'vi', 'en'], ['vi', 'en', 'ja']] as [L, L, L][]) for (const [name, count] of [['sau khi đã khoá', 10], ['trước 30 giây', 5]] as const) it(`app ${ui}, ${a} rồi ${b}, ${name}: mọi câu đúng tiếng, không cần chép lại`, async () => {
    app(ui); const l = live(); expect(await talk(l, [...many(a, count), ...many(b, 5)])).toEqual([...Array(count).fill(a), ...Array(5).fill(b)]);
    expect(await stop(l)).toEqual({ ok: true, lines: 2 }); const turn = count * 5; expect([trackLang(n, 'them', 0), trackLang(n, 'them', turn - 0.5), trackLang(n, 'them', turn), trackLang(n, 'them')]).toEqual([a, a, b, b]); expect(trackLangCuts(n, 'them')).toEqual([turn]);
    // Chỉ câu ở chỗ đổi, và câu đầu khi chưa biết tiếng, phải gửi hai lần
    expect(sent.length).toBeLessThanOrEqual(count + 5 + 2);
  });
  it('đổi qua rồi đổi lại', async () => { app('vi'); const l = live(); expect(await talk(l, [...many('en', 9), ...many('vi', 3), ...many('en', 3)])).toEqual([...Array(9).fill('en'), ...Array(3).fill('vi'), ...Array(3).fill('en')]); expect(n.trackLang.them.map((x: any) => [x.from, x.lang])).toEqual([[0, 'en'], [45, 'vi'], [60, 'en']]); expect((await stop(l)).redo).toBeUndefined(); });
  it('mở đầu một câu 4 giây rồi đổi tiếng: câu đó giữ tiếng của nó, không chép lại', async () => { app('vi'); const l = live(); expect(await talk(l, [['en', 4], ...many('vi', 6)])).toEqual(['en', ...Array(6).fill('vi')]); expect((await stop(l)).redo).toBeUndefined(); expect([trackLang(n, 'them', 1), trackLang(n, 'them', 6)]).toEqual(['en', 'vi']); });
  it('câu nghe không rõ ngay trước chỗ đổi: ở lại phần trước', async () => { app('vi'); const l = live(); await talk(l, [...many('en', 8), ['unsure', 4], ...many('vi', 3)]); expect(trackLangCuts(n, 'them')).toEqual([45]); expect((await stop(l)).redo).toBeUndefined(); });
  it('câu đầu của phần mới quá ngắn: chép lại sau khi dừng, chỗ đổi nằm ở câu ngắn đó', async () => {
    app('vi'); const l = live(); expect(await talk(l, [...many('en', 8), ['vi', 1.5], ['vi', 4], ['vi', 4]])).toEqual([...Array(8).fill('en'), 'en', 'vi', 'vi']); expect(await stop(l)).toMatchObject({ redo: true }); expect(trackLang(n, 'them', 40)).toBe('vi'); expect(trackLang(n, 'them', 39)).toBe('en');
  });
  it('dịch và lượt chép lại lấy đúng ngôn ngữ của từng dòng', async () => { app('vi'); const l = live(); await talk(l, [...many('en', 8), ...many('vi', 3)]); expect([usedTrackLang(n, 'them', 3), usedTrackLang(n, 'them', 45), l.usedFor('them')]).toEqual(['en', 'vi', 'vi']); });
  it('"Bạn" khi cuộc họp để Tự nhận diện cũng vậy', async () => { app('auto', false); const l = live(); for (let i = 0; i < 12; i++) await say(l, seg(i * 5, 4, {}, 'me'), i < 8 ? 'vi' : 'en'); await stop(l); expect([trackLang(n, 'me', 5), trackLang(n, 'me', 45)]).toEqual(['vi', 'en']); });
});

describe('đoạn gửi kèm câu trước có một bộ xác suất chung', () => {
  /** Tiếng của từng khoảng nói; server nghe đoạn lẫn là tiếng Việt, như whisper small (0,955 và 0,041) */
  const sound = (parts: [sec: number, lang: 'vi' | 'en' | 'faint'][]) => { const out: Float32Array[] = []; for (const [sec, lang] of parts) { out.push(Float32Array.from({ length: sec * SEG_RATE }, (_, i) => ({ vi: 0.2, en: -0.2, faint: 0.04 })[lang] * (i % 2 ? 1 : 0.5)), new Float32Array(0.5 * SEG_RATE)); } const all = new Float32Array(out.reduce((k, x) => k + x.length, 0)); let o = 0; for (const x of out) { all.set(x, o); o += x.length; } return all; };
  const server = async (l: LiveLangs, s: Segment, down = () => false) => { const text = (await l.ask(s, async (lang, pcm) => { if (down()) throw new Error('down'); const a = pcm || s.pcm; const vi = a.some(x => x > 0.05), en = a.some(x => x < -0.05); const p = vi && en ? { vi: 0.955, en: 0.041 } : vi ? P.vi : en ? P.en : P.faint; sent.push(lang); return { language: lang, language_probabilities: p, segments: [{ start: 0, end: 1, text: lang }] }; })).segments[0].text; return text as string; };
  const run = async (down = () => false) => {
    app('vi'); const l = live(); let at = 0; const put = async (parts: [number, 'vi' | 'en'][], own: number) => { const pcm = sound(parts); const overlap = pcm.length / SEG_RATE - own; await server(l, { track: 'them', start: at - overlap, pcm, ...(overlap ? { overlap, joined: true } : {}) }, down); at += own; };
    for (let i = 0; i < 8; i++) await put([[4, 'vi']], 4.5);
    // Tiếng Anh bắt đầu ở giây 36, nối liền câu Việt: hai đoạn đầu gửi kèm câu Việt nên bị nghe là tiếng Việt
    await put([[4, 'vi'], [3, 'en']], 3.5); await put([[4, 'vi'], [3, 'en'], [3, 'en']], 3.5); await put([[3, 'en'], [3, 'en'], [3, 'en']], 3.5); await put([[4, 'en']], 4.5); return l;
  };
  it('dừng ghi: chỗ đổi lùi về đúng câu đầu của tiếng mới, và cả file được chép lại', async () => { const l = await run(); expect(trackLang(n, 'them', 37)).toBe('vi'); expect(await stop(l)).toMatchObject({ redo: true }); expect(Math.abs(trackLangCuts(n, 'them')[0] - 36)).toBeLessThan(0.2); expect([trackLang(n, 'them', 35), trackLang(n, 'them', 37), trackLang(n, 'them')]).toEqual(['vi', 'en', 'en']); });
  it('một câu tiếng Anh nằm giữa hai câu Việt ngay trước chỗ đổi: không kéo câu Việt sau nó sang tiếng Anh', async () => {
    app('vi'); const l = live(); let at = 0; const put = async (parts: [number, 'vi' | 'en'][], own: number) => { const pcm = sound(parts); const overlap = pcm.length / SEG_RATE - own; await server(l, { track: 'them', start: at - overlap, pcm, ...(overlap ? { overlap, joined: true } : {}) }); at += own; };
    for (let i = 0; i < 8; i++) await put([[4, 'vi']], 4.5);
    // Giây 36: Việt 4, Anh 2, Việt 4 trong các đoạn gửi kèm; tiếng Anh thật sự bắt đầu ở giây 47,5
    await put([[4, 'vi'], [4, 'vi']], 4.5); await put([[4, 'vi'], [2, 'en']], 2.5); await put([[2, 'en'], [4, 'vi']], 4.5); const turn = at;
    for (let i = 0; i < 4; i++) await put([[4, 'en']], 4.5);
    await stop(l); expect(trackLangCuts(n, 'them')).toHaveLength(1); expect(Math.abs(trackLangCuts(n, 'them')[0] - turn)).toBeLessThan(0.2);
  });
  it('câu cuối của tiếng cũ nghe không rõ (whisper thật: vi 0,07, en 0,2): chỗ đổi không dời, không chép lại', async () => {
    app('vi'); const l = live(); let at = 0; const put = async (parts: [number, 'vi' | 'en' | 'faint'][], own: number) => { const pcm = sound(parts); const overlap = pcm.length / SEG_RATE - own; await server(l, { track: 'them', start: at - overlap, pcm, ...(overlap ? { overlap, joined: true } : {}) }); at += own; };
    for (let i = 0; i < 8; i++) await put([[4, 'vi']], 4.5);
    // Câu ở giây 36 gửi kèm câu trước nên nghe ra tiếng Việt; hỏi riêng câu đó thì không rõ
    await put([[4, 'vi'], [3, 'faint']], 3.5); const asked = sent.length; for (let i = 0; i < 3; i++) await put([[4, 'en']], 4.5); const before = sent.length; expect(trackLangCuts(n, 'them')).toEqual([39.5]);
    expect((await stop(l)).redo).toBeUndefined(); expect(trackLangCuts(n, 'them')).toEqual([39.5]); expect(sent.length).toBeGreaterThan(before); expect(asked).toBeLessThan(before);
  });
  it('server không trả lời lúc dò: giữ chỗ đổi đã biết, dừng ghi vẫn xong', async () => { let down = false; const l = await run(() => down); down = true; expect((await stop(l)).ok).toBe(true); expect(trackLangCuts(n, 'them')).toEqual([43]); });
});

it('switchAt: đúng như xét lần lượt từng mẩu, với mọi dãy có một chỗ đổi và mẩu không rõ ở bất cứ đâu', async () => {
  for (let count = 0; count <= 7; count++) for (let turn = 0; turn <= count; turn++) for (let mask = 0; mask < 2 ** count; mask++) {
    const list = Array.from({ length: count }, (_, i) => (mask >> i & 1 ? (i % 2 ? 'faint' : 'unsure') : i < turn ? 'vi' : 'en')); const probe = async (i: number) => ({ language_probabilities: P[list[i]!] });
    const first = list.indexOf('en'); const end = first < 0 ? count : first;
    expect([list, await switchAt(count, probe, 'vi', 'en')]).toEqual([list, end]);
  }
  let asked = 0; expect(await switchAt(8, async i => { asked++; return { language_probabilities: i < 5 ? P.vi : P.en }; }, 'vi', 'en')).toBe(5); expect(asked).toBeLessThanOrEqual(4);
});
it('switchAt: trước đó còn một câu của tiếng mới thì vẫn lấy chỗ đổi cuối', async () => {
  for (const [list, want] of [['vveve', 4], ['vevvee', 4], ['evvvve', 5], ['vevev', 5], ['ve?ve?e', 4], ['eevee', 3]] as [string, number][])
    expect([list, await switchAt(list.length, async i => ({ language_probabilities: ({ v: P.vi, e: P.en } as any)[list[i]!] || P.unsure }), 'vi', 'en')]).toEqual([list, want]);
});

describe('không đổi khi không chắc (#363)', () => {
  it('bên kia chỉ nói một thứ tiếng, câu đầu server nghe nhầm: cả track một ngôn ngữ, chép lại cả file', async () => { app('vi'); const l = live(); await talk(l, [['vi', 2], ...many('en', 10)]); expect(await stop(l)).toMatchObject({ redo: true }); expect(n.trackLang).toEqual({ them: [{ from: 0, lang: 'en', auto: true }] }); });
  it('"OK", "yeah" bằng thứ tiếng kia, hay giọng nặng làm xác suất nghiêng đi: giữ nguyên, mỗi đoạn một request', async () => {
    app('en'); const l = live(); const list: [string, number][] = [...many('en', 8), ['vi', 1.5], ...many('en', 2), ['vi', 0.6], ['vi', 0.6], ['vi', 0.6], ['vi', 0.6], ['vi', 0.6], ['vi', 0.6], ...many('heavy', 4), ...many('en', 2)];
    expect(new Set(await talk(l, list))).toEqual(new Set(['en'])); expect(sent).toHaveLength(list.length); expect((await stop(l)).redo).toBeUndefined(); expect(trackLangCuts(n, 'them')).toEqual([]);
  });
  it('đoạn gửi lại (again) không được tính hai lần', async () => { app('vi'); const l = live(); await talk(l, many('en', 8)); await say(l, seg(40, 2), 'vi'); await say(l, seg(40, 2, { again: true }), 'vi'); expect(trackLang(n, 'them')).toBe('en'); });
  it('người dùng đã tự chọn, trước hay sau khi app khoá: app không đổi nữa', async () => {
    app('vi'); setTrackLang(n, 'them', 'en', 0); const a = live(); expect(new Set(await talk(a, many('vi', 6)))).toEqual(new Set(['en'])); expect(n.trackLang.them).toEqual([{ from: 0, lang: 'en' }]);
    app('vi'); const b = live(); await talk(b, many('en', 8)); setTrackLang(n, 'them', 'en', 40); expect(new Set(await talk(b, many('vi', 4), 40))).toEqual(new Set(['en'])); await stop(b); expect(trackLang(n, 'them')).toBe('en'); expect(trackLangAuto(n, 'them')).toBe(false);
  });
});

it('lockTrackLang: khoá từ một giây giữ các phần trước nó và lựa chọn của người dùng', () => {
  app('vi'); lockTrackLang(n, 'them', 'en'); lockTrackLang(n, 'them', 'vi', 30); setTrackLang(n, 'them', 'ja', 50); expect(n.trackLang.them.map((x: any) => [x.from, x.lang, !!x.auto])).toEqual([[0, 'en', true], [30, 'vi', true], [50, 'ja', false]]);
  // Sau chỗ người dùng chọn: app không ghi gì
  lockTrackLang(n, 'them', 'en', 60); expect(n.trackLang.them).toHaveLength(3);
  // Nhận lại từ đầu: bỏ mọi phần tự nhận cũ
  lockTrackLang(n, 'them', 'vi'); expect(n.trackLang.them.map((x: any) => [x.from, x.lang])).toEqual([[0, 'vi'], [50, 'ja']]);
});
