import { mem, mountApp } from './helpers/env';
import { hears, hiss, RATE, SLOT, voice, wordAt } from './helpers/voices';
import { times, webm } from './helpers/webm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Lượt chép cả file sau khi dừng, và "Chép lại": thứ tự câu (#389), ngôn ngữ từng phần (#393), mốc khi file mất âm thanh (#404).
   Server giả làm như whisper-server có VAD: bỏ im lặng rồi mới nghe, nên một segment chứa lời ở cả hai bên một khoảng im, và mốc của token là mốc trong
   âm thanh đã bỏ im lặng. */
const h = vi.hoisted(() => ({ db: new Map<string, Blob>() }));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => true }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async (id: string, b: Blob) => { h.db.set(id, b); }, get: async (id: string) => h.db.get(id), delPrefix: async () => {}, del: async (id: string) => { h.db.delete(id); } } }));

import { aiCfg } from '../../src/config/ai';
import { replaceState, state, ui } from '../../src/core/state';
import { lockTrackLang, setTrackLang, trackLang } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { TranscriptLine } from '../../src/data/types';
import { OTHER_SPEAKER } from '../../src/transcript/channels';
import { splitTurns, Turns } from '../../src/transcript/turns';
import { whisperLines } from '../../src/transcript/whisper-lines';
import { systemTrack, whisperTranscribe } from '../../src/transcript/whisper';

type Parts = [number, number][];
const words = (p: string, from: number, to: number) => Array.from({ length: Math.round((to - from) / SLOT) }, (_, i) => wordAt(p, Math.round(from / SLOT) + i));
let n: any; let sent: { lang: string; seconds: number }[]; let speaks: (who: string, at: number) => 'vi' | 'en'; let bare = false;
/** Câu mà whisper nghe không rõ khi hỏi riêng: xác suất thật của một câu Việt 2,8 giây */
let faint: (at: number) => boolean = () => false;
/** Chữ của mỗi track mà file có, và mẫu đã giải mã (có thể thiếu các khoảng gone) */
function recording(seconds: number, me: Parts, them: Parts, gone: Parts = []) {
  const a = voice(seconds, me, 1), b = voice(seconds, them, 2); const voices = [{ ref: a, prefix: 'v' }, { ref: b, prefix: 'e' }]; const mic = hiss(a);
  const cut = (x: Float32Array) => { const keep = new Float32Array(x.length); let k = 0; for (let i = 0; i < x.length; i++) if (!gone.some(([f, t]) => i >= f * RATE && i < t * RATE)) keep[k++] = x[i]; return keep.slice(0, k); };
  const ch = [cut(mic), cut(b)]; const full = [mic, b];
  vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 2, length: ch[0].length, duration: ch[0].length / RATE, getChannelData: (c: number) => ch[c] }); } close() { return Promise.resolve(); } });
  vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => {
    const lang = o.body.get('language'); const v = new Int16Array(await o.body.get('file').slice(44).arrayBuffer()); const pcm = Float32Array.from(v, x => x / 32768); sent.push({ lang, seconds: pcm.length / RATE });
    const p = pcm.findIndex((x, i) => Math.abs(x) > 0.05 && i + 60 < pcm.length); let start = -1;
    for (const src of full) for (let s = -RATE; s <= src.length && start < 0 && p >= 0; s++) { let i = 0; while (i < 60 && Math.abs((src[s + p + i] ?? 9) - pcm[p + i]) < 5e-5) i++; if (i === 60) start = s / RATE; }
    const got = p < 0 ? [] : hears(pcm, start, voices); const tongue = (g: { text: string; start: number }) => speaks(g.text.trim()[0], start + g.start); const langs = new Set(got.map(tongue)); const real = langs.has('vi') || !langs.size ? 'vi' : 'en';
    // Xác suất đo với whisper small: âm thanh lẫn hai thứ tiếng nghiêng hẳn về tiếng Việt
    const probs = got.length && got.every(g => faint(start + g.start)) ? { vi: 0.07, en: 0.21 } : langs.size > 1 ? { vi: 0.955, en: 0.041 } : { vi: real === 'vi' ? 0.99 : 0.001, en: real === 'en' ? 0.99 : 0.001 }; const said = (g: { text: string; start: number }) => ((lang === 'auto' ? real : lang) === tongue(g) ? g.text : ' sai');
    // Segment tám chữ một, không kể im lặng; mốc token liền nhau
    const segments: any[] = []; for (let i = 0; i < got.length; i += 8) { const g = got.slice(i, i + 8); segments.push({ start: g[0].start, end: g[g.length - 1].end, text: g.map(said).join(''), ...(bare ? {} : { words: g.map((x, k) => ({ word: said(x), start: (i + k) * 0.4, end: (i + k + 1) * 0.4 })) }) }); }
    return new Response(JSON.stringify({ language: lang === 'auto' ? real : lang, language_probabilities: probs, segments }), { status: 200 });
  }));
  n = blankNote('Họp'); n.tsource = 'whisper-pending'; n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: seconds, createdAt: Date.now(), channels: 'mic+system' }; h.db.set('a-1', new Blob([webm(times(seconds, gone))])); state.notes.unshift(n);
}
beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.languageFollowsUi = false; state.settings.language = 'vi'; h.db.clear(); sent = []; ui.tEdit = null; bare = false; faint = () => false; speaks = () => 'vi'; aiCfg().stt.provider = 'local-stt'; if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x }); });
afterEach(() => { vi.unstubAllGlobals(); });
const run = (opts = {}) => whisperTranscribe(n.id, { confirmed: true, bg: true, ...opts });
const text = (who: string) => n.transcript.filter((l: TranscriptLine) => l[0] === who).flatMap((l: TranscriptLine) => l[1].split(' '));
/** Dòng có chữ của hai lượt nằm hai bên một lượt của người kia; và dòng kéo dài qua lượt đó */
function mixed(mine: Parts, others: Parts, who: string, prefix: string) {
  const out: string[] = []; const turn = (w: string) => mine.findIndex(([a, b]) => words(prefix, a, b).includes(w));
  for (const l of n.transcript as TranscriptLine[]) { if (l[0] !== who) continue; const t = new Set(l[1].split(' ').map(turn)); if (t.size > 1) out.push(l.join(' ')); if (others.some(([a, b]) => l[2]! < a && l[3]! > b)) out.push('dài qua lượt: ' + l.join(' ')); }
  return out;
}

describe('#389: mỗi dòng là lời của một lượt', { timeout: 60_000 }, () => {
  const ME: Parts = [[1, 4], [10, 13], [20, 22], [31, 34]], THEM: Parts = [[5, 9], [14, 19], [23, 30], [35, 38]];
  const check = () => {
    expect(mixed(ME, THEM, 'me', 'v')).toEqual([]); expect(mixed(THEM, ME, OTHER_SPEAKER, 'e')).toEqual([]);
    // Không mất, không lặp, không đổi chỗ chữ nào
    expect(text('me')).toEqual(ME.flatMap(([a, b]) => words('v', a, b))); expect(text(OTHER_SPEAKER)).toEqual(THEM.flatMap(([a, b]) => words('e', a, b)));
    const all = [...ME.map(([a, b]) => ({ a, w: words('v', a, b) })), ...THEM.map(([a, b]) => ({ a, w: words('e', a, b) }))].sort((x, y) => x.a - y.a).flatMap(x => x.w); expect(n.transcript.flatMap((l: TranscriptLine) => l[1].split(' '))).toEqual(all);
  };
  it('nói lần lượt', async () => { recording(40, ME, THEM); await run(); check(); });
  it('server không trả mốc của token', async () => { bare = true; recording(40, ME, THEM); await run(); check(); });
  it('hai người nói chồng lên nhau ở chỗ đổi lượt', async () => { const me: Parts = [[1, 5], [9, 13]], them: Parts = [[4, 10], [12, 16]]; recording(18, me, them); await run(); expect(mixed(me, them, 'me', 'v')).toEqual([]); expect(mixed(them, [[5, 9]], OTHER_SPEAKER, 'e')).toEqual([]); expect(text('me')).toEqual(me.flatMap(([a, b]) => words('v', a, b))); });
  it('nghỉ lâu mà người kia không nói: segment không bị chia', async () => { recording(30, [[1, 3], [6, 8]], [[20, 24]]); await run(); expect(n.transcript.filter((l: TranscriptLine) => l[0] === 'me')).toHaveLength(1); });
  it('nói liền trong lúc người kia nói chồng: không bị chia', async () => { recording(20, [[2, 6]], [[1, 8]]); await run(); expect(n.transcript.filter((l: TranscriptLine) => l[0] === 'me')).toHaveLength(1); });
});

describe('splitTurns', () => {
  const hops = (sec: number, parts: Parts) => Uint8Array.from({ length: Math.round(sec / 0.032) }, (_, i) => (parts.some(([a, b]) => i * 0.032 >= a && i * 0.032 < b) ? 1 : 0));
  const turns = (own: Parts, other: Parts, sec = 30) => new Turns(hops(sec, own), hops(sec, other));
  const seg = (start: number, end: number, w: string[], each = 0.3) => ({ start, end, text: w.join(''), words: w.map((word, i) => ({ word, start: 50 + i * each, end: 50 + (i + 1) * each })) });
  const cut = (s: any, t: Turns) => splitTurns({ segments: [s] }, t).segments.map((x: any) => [x.text.trim(), +x.start.toFixed(1), +x.end.toFixed(1)]);
  it('chia gần chỗ có dấu câu, dù tỉ lệ tiếng nói lệch một chữ', () => { expect(cut(seg(1, 12, [' một', ' hai', ' ba.', ' Bốn', ' năm', ' sáu', ' bảy']), turns([[1, 2.3], [10.8, 12]], [[3, 10]]))).toEqual([['một hai ba.', 1, 2.4], ['Bốn năm sáu bảy', 10.7, 12]]); });
  it('không cắt giữa một chữ có nhiều token; chữ Nhật thì cắt được giữa hai chữ', () => {
    expect(cut(seg(1, 12, [' qu', 'ảng', ' cá', 'o', ' đ', 'ồng', ' ý']), turns([[1, 2.4], [11.2, 12]], [[3, 10]])).map((x: any) => x[0])).toEqual(['quảng cáo', 'đồng ý']);
    expect(cut(seg(1, 12, ['は', 'い', '。', 'そ', 'う', 'で', 'す']), turns([[1, 2], [10.8, 12]], [[3, 10]])).map((x: any) => x[0])).toEqual(['はい。', 'そうです']);
  });
  it('nghỉ 0,4 giây lúc hai người nói chồng: chia ở dấu câu, không có dấu câu thì giữ nguyên cả mốc; nghỉ 0,2 giây thì không phải hết lượt', () => {
    const own = (quiet: number): Parts => [[1, 3], [3 + quiet, 5 + quiet]]; const other: Parts = [[2.5, 4]]; const say = (mark: string) => seg(1, 5.4, [' một', ' hai', ' ba', ' bốn' + mark, ' năm', ' sáu', ' bảy', ' tám']);
    expect(cut(say('.'), turns(own(0.4), other)).map((x: any) => x[0])).toEqual(['một hai ba bốn.', 'năm sáu bảy tám']);
    expect(splitTurns({ segments: [say('')] }, turns(own(0.4), other)).segments).toEqual([say('')]); expect(splitTurns({ segments: [say('.')] }, turns(own(0.2), other)).segments).toEqual([say('.')]);
  });
  it('tỉ lệ tiếng nói rơi đúng giữa một chữ: cắt ở đầu chữ gần nhất', () => { expect(cut(seg(1, 12, [' ngh', 'iê', 'ng', ' ngh', 'iê', 'ng']), turns([[1, 1.6], [11, 12]], [[3, 10]])).map((x: any) => x[0])).toEqual(['nghiêng', 'nghiêng']); });
  it('một segment vắt qua hai lượt của người kia: ba phần', () => { expect(cut(seg(1, 21, [' a', ' b', ' c', ' d', ' e', ' f']), turns([[1, 2], [10, 11], [20, 21]], [[3, 9], [12, 19]])).map((x: any) => x[0])).toEqual(['a b', 'c d', 'e f']); });
  it('segment chỉ có lời ở một bên: kẹp mốc, không chia', () => {
    expect(cut(seg(1, 8, [' một', ' hai']), turns([[1, 2]], [[3, 10]]))).toEqual([['một hai', 1, 2.1]]); expect(cut(seg(5, 12, [' một', ' hai']), turns([[1, 2], [11, 12]], [[3, 10]]))).toEqual([['một hai', 10.9, 12]]);
  });
  it('người kia chỉ gõ một tiếng rất ngắn, hay segment nằm trọn trong khoảng im: giữ nguyên', () => {
    const s = seg(1, 12, [' một', ' hai']); expect(splitTurns({ segments: [s] }, turns([[1, 2], [11, 12]], [[5, 5.1]])).segments).toEqual([s]); const quiet = seg(4, 6, [' một']); expect(splitTurns({ segments: [quiet] }, turns([[1, 2], [11, 12]], [[3, 10]])).segments).toEqual([quiet]);
  });
  it('phần sau không bị ghép vào dòng trước như chữ bị cắt đôi', () => { const d = splitTurns({ segments: [seg(1, 12, [' một', ' hai', ' ba', ' bốn'])] }, turns([[1, 2], [11, 12]], [[3, 10]])); expect(whisperLines(d).map(l => l[1])).toEqual(['một hai', 'ba bốn']); });
});

describe('#393: người khác đổi tiếng giữa cuộc họp', { timeout: 60_000 }, () => {
  const THEM: Parts = [[1, 27], [31, 57]]; const all = THEM.flatMap(([a, b]) => words('e', a, b));
  beforeEach(() => { state.settings.languageFollowsUi = true; speaks = (_w, at) => (at < 29 ? 'en' : 'vi'); });
  it('chỗ đổi đã biết từ lúc ghi: mỗi phần chép bằng ngôn ngữ của nó, "Chép lại" cũng vậy', async () => {
    recording(60, [], THEM); lockTrackLang(n, 'them', 'en'); lockTrackLang(n, 'them', 'vi', 30); await run(); expect(text(OTHER_SPEAKER)).toEqual(all); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['en', 'vi']));
    const spans = structuredClone(n.trackLang); await run({ editsOk: true }); expect(text(OTHER_SPEAKER)).toEqual(all); expect(n.trackLang).toEqual(spans);
  });
  it('chưa biết gì (lời thoại trực tiếp lỗi): từng đoạn được nhận riêng, ghi chú nhớ chỗ đổi', async () => {
    recording(60, [], THEM); await run(); expect(text(OTHER_SPEAKER)).toEqual(all); expect([trackLang(n, 'them', 5), trackLang(n, 'them', 40)]).toEqual(['en', 'vi']);
  });
  for (const [name, parts, turn, first] of [['ở giữa đoạn 30 giây duy nhất, Anh rồi Việt', [[1, 13], [15, 28]], 14, 'en'], ['ở giữa đoạn 30 giây duy nhất, Việt rồi Anh', [[1, 13], [15, 28]], 14, 'vi'],
    ['ở giữa đoạn thứ hai', [[1, 27], [30, 42], [44, 57], [61, 87]], 43, 'en'], ['ở giữa đoạn thứ hai, Việt rồi Anh', [[1, 27], [30, 42], [44, 57], [61, 87]], 43, 'vi'], ['câu mở đầu 4 giây khác tiếng phần còn lại', [[1, 5], [6, 27]], 5.5, 'en']] as [string, Parts, number, 'vi' | 'en'][])
    it(`chỗ đổi ${name}, chưa biết gì: đúng từng chữ`, async () => {
      speaks = (_w, at) => (at < turn === (first === 'en') ? 'en' : 'vi'); recording(90, [], parts); await run();
      expect(text(OTHER_SPEAKER)).toEqual(parts.flatMap(([a, b]) => words('e', a, b))); expect(n.trackLang.them).toHaveLength(2); expect(Math.abs(n.trackLang.them[1].from - turn)).toBeLessThan(1);
    });
  /** Câu 3 giây, nghỉ 1 giây; mỗi câu một thứ tiếng. Chép cả file khi chưa biết tiếng nào, trả các chữ bị mất hay sai */
  const talk = async (count: number, lang: (at: number) => 'vi' | 'en') => {
    const parts = Array.from({ length: count }, (_, i): [number, number] => [1 + i * 4, 4 + i * 4]); state.notes = []; sent = []; speaks = (_w, t) => lang(t); recording(2 + count * 4, [], parts); await run();
    const got = new Set(text(OTHER_SPEAKER)); return parts.flatMap(([a, b]) => words('e', a, b)).filter(w => !got.has(w));
  };
  const spans = () => JSON.stringify(n.trackLang?.them.map((s: any) => [s.from, s.lang]));
  for (const len of [2, 3]) it(`Anh, ${len} câu Việt, rồi lại Anh: phần giữa ở đâu cũng giữ đúng tiếng của nó`, { timeout: 180_000 }, async () => {
    const bad: string[] = []; for (const at of [6, 7, 8, 11, 12]) { const from = 0.5 + at * 4, to = from + len * 4; const x = await talk(24, t => (t >= from && t < to ? 'vi' : 'en')); if (x.length) bad.push(`từ ${from}: sai ${x.length}, ${spans()}`); }
    expect(bad).toEqual([]);
  });
  for (const [a, b] of [['en', 'vi'], ['vi', 'en']] as const) it(`${a} rồi ${b}: chỗ đổi ở câu nào cũng đúng, kể cả sát đầu và sát cuối`, { timeout: 180_000 }, async () => {
    const bad: string[] = []; for (const at of [2, 6, 7, 8, 13, 14, 15, 17, 18]) { const x = await talk(20, t => (t < 0.5 + at * 4 ? a : b)); if (x.length) bad.push(`ở ${0.5 + at * 4}: sai ${x.length}, ${spans()}`); }
    expect(bad).toEqual([]);
  });
  /* Phần ngắn ở đầu hay cuối bản ghi, khi tiếng đó còn xuất hiện ở chỗ khác gần đó: v, e là câu Việt, Anh; '?' là câu Anh nằm trọn trong một đoạn 30 giây nên app không thấy (giới hạn đã biết) */
  const grid = (list: string, from = 4) => list.split('').map((l, i): [number, number, string] => [from + i * 4, from + i * 4 + 3, l]);
  for (const [name, list, seconds] of [
    ['cuối bản ghi, câu trước nằm vắt qua hai đoạn', grid('vvvvvvveeeeeee'), 59.5], ['cuối bản ghi, đoạn trước cũng có một câu tiếng Anh', grid('vvvvv?vvvee'), 49],
    ['cuối bản ghi, sau một câu tiếng Việt', grid('eeeeeeeeeeevee'), 59.5], ['đầu bản ghi, đoạn sau cũng có tiếng Anh', [[1, 9, 'e'], ...grid('vvvvv??vvvvv', 12)], 60], ['đầu bản ghi, rồi một câu tiếng Việt', [[1, 9, 'e'], ...grid('veeeeeeeeeeee', 12)], 65],
  ] as [string, [number, number, string][], number][]) it(`tiếng Anh ở ${name}: mọi câu khác đúng tiếng`, async () => {
    const at = (t: number) => list.find(([a, b]) => t >= a - 0.2 && t < b + 0.2)?.[2]; speaks = (_w, t) => (at(t) === 'v' ? 'vi' : 'en'); recording(seconds, [], list.map(([a, b]): [number, number] => [a, b])); await run();
    const got = new Set(text(OTHER_SPEAKER)); expect([list.filter(([a, b, l]) => l !== '?' && words('e', a, b).some(w => !got.has(w))), spans()]).toEqual([[], spans()]);
  });
  for (const [name, from, to, unclear, turn] of [['câu cuối của tiếng cũ', 'vi', 'en', 40, 44], ['câu thứ hai của tiếng mới', 'vi', 'en', 48, 44], ['câu cuối của tiếng cũ, Anh rồi Việt', 'en', 'vi', 40, 44], ['câu thứ hai của tiếng mới, Anh rồi Việt', 'en', 'vi', 48, 44], ['câu ngay sau phần mở đầu ngắn', 'en', 'vi', 8, 8]] as [string, 'vi' | 'en', 'vi' | 'en', number, number][])
    it(`${name} nghe không rõ khi hỏi riêng: không câu nào bị chép sai tiếng`, async () => {
      const parts: Parts = Array.from({ length: 22 }, (_, i) => [1 + i * 4, 4 + i * 4]); speaks = (_w, at) => (at < turn + 0.5 ? from : to); faint = at => at >= unclear && at < unclear + 4; recording(90, [], parts); await run();
      expect(text(OTHER_SPEAKER)).toEqual(parts.flatMap(([a, b]) => words('e', a, b)));
    });
  for (const [name, old, now] of [['vi', 4, 4], ['vi', 12, 4], ['vi', 16, 7], ['en', 12, 4], ['en', 22, 4]].map(([l, a, b]) => [`${a} câu ${l} rồi ${b} câu tiếng kia`, [l, a], b]) as [string, ['vi' | 'en', number], number][])
    it(`${name}: đúng từng chữ, cả khi đoạn cuối chỉ có tiếng mới hay chỗ nối cắt ngang câu mới`, { timeout: 120_000 }, async () => {
      const [first, k] = old; const other = first === 'vi' ? 'en' : 'vi'; expect([await talk(k + now, t => (t < 0.5 + k * 4 ? first : other)), n.trackLang.them.map((x: any) => x.lang)]).toEqual([[], [first, other]]);
    });
  it('chỉ một thứ tiếng: không gửi thêm request nào', async () => { speaks = () => 'vi'; recording(60, [], [[1, 8], [9, 17], [18, 27], [31, 40], [41, 57]]); await run(); expect(sent).toHaveLength(2); expect(n.trackLang.them).toEqual([{ from: 0, lang: 'vi', auto: true }]); });
  it('người dùng chọn ngôn ngữ từ giây 40: chép lại không ghi đè', async () => { recording(60, [], THEM); setTrackLang(n, 'them', 'en', 40); await run(); expect(n.trackLang.them.filter((x: any) => x.auto && x.from >= 40)).toEqual([]); expect(trackLang(n, 'them', 45)).toBe('en'); });
  it('người dùng đã tự chọn: không nhận lại', async () => { recording(60, [], THEM); setTrackLang(n, 'them', 'en'); await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['en'])); });
});

describe('#404: file ghi mất âm thanh', { timeout: 60_000 }, () => {
  const ME: Parts = [[2, 5], [22, 25], [44, 47], [66, 69]], THEM: Parts = [[7, 10], [27, 30], [49, 52], [71, 74]]; const GONE: Parts = [[12, 13.02], [34.02, 35.04], [56.04, 57.06]];
  const starts = (who: string) => n.transcript.filter((l: TranscriptLine) => l[0] === who).map((l: TranscriptLine) => l[2]);
  it('mốc của mọi câu lệch dưới 0,15 giây sau khi chép và sau khi chép lại; hai track bằng nhau', async () => {
    recording(78, ME, THEM, GONE);
    for (let i = 0; i < 2; i++) { await run({ editsOk: true }); for (const [who, want] of [['me', ME], [OTHER_SPEAKER, THEM]] as const) { const got = starts(who); want.forEach(([a]) => expect(got.some((x: number) => Math.abs(x - a) < 0.15)).toBe(true)); expect(got.every((x: number) => want.some(([a, b]) => x > a - 0.15 && x < b))).toBe(true); } }
  });
  it('kênh máy cho Tách người nói cũng dài bằng file', async () => { recording(78, ME, THEM, GONE); const s = await systemTrack(h.db.get('a-1')!); expect(s.seconds).toBeCloseTo(78, 1); });
});
