import { mem, mountApp } from './helpers/env';
import { hiss, leak, mix, RATE, voice } from './helpers/voices';
import { beforeEach, describe, expect, it } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { lockTrackLang, mainLang, setTrackLang, trackLang, trackLangAuto } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import { finishLive, LiveLangs } from '../../src/recording/live-tap';
import { LiveSession } from '../../src/transcript/live';
import { SEG_RATE, type Segment, type Track } from '../../src/transcript/segmenter';

/* #363: cài đặt mặc định (languageFollowsUi). "Người khác" được tự nhận ngôn ngữ trong 30 giây có lời đầu tiên rồi khoá, "Bạn" theo ngôn ngữ app. */
type L = 'vi' | 'en' | 'ja';
const seg = (track: Track | undefined, start: number, seconds: number): Segment => ({ track, start, pcm: new Float32Array(seconds * SEG_RATE) });
/** whisper-server giả: xác suất ngôn ngữ là của âm thanh, không theo ngôn ngữ được gửi; câu trả về kèm ngôn ngữ đã dùng để chép */
const server = (probs: Record<string, number>, name = Object.entries(probs).sort((a, b) => b[1] - a[1])[0][0]) => {
  const langs: string[] = [];
  return { langs, send: async (lang: string) => { langs.push(lang); const used = lang === 'auto' ? name : lang; return { language: used, detected_language: name, language_probabilities: probs, segments: [{ start: 0, end: 1, text: ' ' + used }] }; } };
};
const VI = { vi: 0.95, en: 0.01 }, EN = { en: 0.95, vi: 0.01 }, JA = { ja: 0.9, en: 0.04, vi: 0.005 }, ZH = { zh: 0.9, en: 0.04, ja: 0.03, vi: 0.005 };
let n: any;
const app = (language: string, follows = true) => { state.settings.language = language; if (follows) state.settings.languageFollowsUi = true; else delete state.settings.languageFollowsUi; n = blankNote('Họp'); n.recLang = language; n.audio = { channels: 'mic+system' }; };
const live = () => new LiveLangs({ lang: (t, at) => trackLang(n, t!, at), lock: (t, l) => lockTrackLang(n, t, l) });
const stop = (l: LiveLangs, r = { ok: true, lines: 2 }) => finishLive({ session: { finish: async () => r }, langs: l, model: { used: false } } as any);
const text = (d: any) => d.segments[0].text.trim();
beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; });

describe('mặc định, bên kia nói thứ tiếng khác ngôn ngữ app', () => {
  for (const [ui, other, probs] of [['vi', 'en', EN], ['en', 'vi', VI], ['vi', 'ja', JA], ['en', 'ja', JA]] as [L, L, Record<string, number>][]) it(`app ${ui}, bên kia ${other}: chữ ra đúng tiếng từ đoạn đầu, khoá sau 30 giây; Bạn giữ ngôn ngữ app`, async () => {
    app(ui); const l = live(); const them = server(probs), me = server(ui === 'vi' ? VI : EN); const out: string[] = [];
    for (let i = 0; i < 5; i++) { await l.ask(seg('me', i * 10, 4), me.send); out.push(text(await l.ask(seg('them', i * 10 + 4, 6), them.send))); if (i === 3) expect(trackLang(n, 'them')).toBe('auto'); }
    expect(out).toEqual(Array(5).fill(other)); expect(trackLang(n, 'them')).toBe(other); expect(trackLangAuto(n, 'them')).toBe(true);
    // Bạn: một request mỗi đoạn, đúng ngôn ngữ app, không dò
    expect(me.langs).toEqual(Array(5).fill(ui)); expect(trackLang(n, 'me')).toBe(ui); expect(trackLangAuto(n, 'me')).toBe(false); expect(mainLang(n)).toBe(ui);
    // Khoá rồi thì gửi thẳng
    them.langs.length = 0; await l.ask(seg('them', 60, 6), them.send); expect(them.langs).toEqual([other]);
    expect(await stop(l)).toEqual({ ok: true, lines: 2 });
  });
  for (const ui of ['vi', 'en'] as L[]) it(`cả hai bên nói ngôn ngữ app (${ui}): vẫn một request mỗi đoạn như trước, không chép lại`, async () => {
    app(ui); const l = live(); const s = server(ui === 'vi' ? VI : EN);
    for (let i = 0; i < 6; i++) await l.ask(seg('them', i * 8, 6), s.send);
    expect(s.langs).toEqual(Array(6).fill(ui)); expect(trackLang(n, 'them')).toBe(ui); expect(await stop(l)).toEqual({ ok: true, lines: 2 });
  });
  it('câu đầu quá ngắn nên chép bằng ngôn ngữ app, sau đó nghe ra tiếng khác: chép lại cả file sau khi dừng', async () => {
    app('vi'); const l = live(); const s = server(EN);
    expect(text(await l.ask(seg('them', 0, 1), s.send))).toBe('vi'); expect(text(await l.ask(seg('them', 3, 6), s.send))).toBe('en');
    expect(await stop(l)).toMatchObject({ redo: true }); expect(trackLang(n, 'them')).toBe('en');
  });
  it('tiếng Anh giọng nặng: xác suất nghiêng một chút về tiếng Việt thì vẫn là tiếng Anh khi app dùng tiếng Anh', async () => {
    app('en'); const l = live(); const s = server({ vi: 0.45, en: 0.3 }); for (let i = 0; i < 6; i++) await l.ask(seg('them', i * 8, 6), s.send);
    expect(new Set(s.langs)).toEqual(new Set(['en'])); expect(trackLang(n, 'them')).toBe('en');
  });
});

describe('không đủ để nhận ra vi hay en: dùng ngôn ngữ cuộc họp', () => {
  for (const ui of ['vi', 'en'] as L[]) it(`bên kia nói tiếng thứ ba, app ${ui}`, async () => {
    app(ui); const l = live(); const s = server(ZH); for (let i = 0; i < 6; i++) await l.ask(seg('them', i * 8, 6), s.send);
    expect(n.trackLang).toEqual({ them: [{ from: 0, lang: ui, auto: true }] }); expect(trackLang(n, 'them')).toBe(ui); expect(new Set(s.langs)).toEqual(new Set([ui])); expect(await stop(l)).toEqual({ ok: true, lines: 2 });
  });
  for (const [ui, probs] of [['vi', EN], ['en', VI]] as [L, Record<string, number>][]) it(`bên kia chỉ nói một câu rất ngắn, app ${ui}: khoá ngôn ngữ cuộc họp khi dừng, không chép lại`, async () => {
    app(ui); const l = live(); const s = server(probs); await l.ask(seg('them', 0, 1.5), s.send);
    expect(await stop(l)).toEqual({ ok: true, lines: 2 }); expect(n.trackLang).toEqual({ them: [{ from: 0, lang: ui, auto: true }] }); expect(trackLang(n, 'them')).toBe(ui); expect(s.langs).toEqual([ui]);
  });
  it('dừng trước 30 giây nhưng đã đủ một câu: khoá theo tiếng nghe được', async () => {
    app('vi'); const l = live(); await l.ask(seg('them', 0, 5), server(EN).send); await stop(l); expect(trackLang(n, 'them')).toBe('en');
  });
  it('chỉ có tiếng động: xác suất trong phản hồi là của request trước, không tính', async () => {
    app('vi'); const l = live(); for (let i = 0; i < 6; i++) await l.ask(seg('them', i * 10, 9), async () => ({ language: 'en', language_probabilities: EN, segments: [] }));
    await stop(l); expect(n.trackLang).toBeUndefined();
  });
  it('lời thoại trực tiếp lỗi giữa chừng: không khoá theo phần nghe dở, lượt chép cả file tự nhận', async () => {
    for (const r of [{ ok: false, lines: 1 }, { ok: true, lines: 0 }]) { app('vi'); const l = live(); await l.ask(seg('them', 0, 1), server(EN).send); await stop(l, r); expect(trackLang(n, 'them')).toBe('auto'); }
  });
});

describe('lựa chọn của người dùng thắng', () => {
  it('tự chọn ngôn ngữ trong Cài đặt: cả hai track dùng ngôn ngữ đó, không dò', async () => {
    for (const ui of ['vi', 'en'] as L[]) { app(ui, false); const l = live(); const s = server(ui === 'vi' ? EN : VI); await l.ask(seg('me', 0, 9), s.send); await l.ask(seg('them', 9, 40), s.send); await stop(l); expect(s.langs).toEqual([ui, ui]); expect(n.trackLang).toBeUndefined(); expect(trackLang(n, 'them')).toBe(ui); }
  });
  it('chọn "Ngôn ngữ của người khác" từ đầu: không dò, không bị khoá đè', async () => {
    app('vi'); setTrackLang(n, 'them', 'vi', 0); const l = live(); const s = server(EN); for (let i = 0; i < 6; i++) await l.ask(seg('them', i * 8, 7), s.send); await stop(l);
    expect(s.langs).toEqual(Array(6).fill('vi')); expect(n.trackLang).toEqual({ them: [{ from: 0, lang: 'vi' }] });
  });
  it('chọn giữa bản ghi: từ đó dùng lựa chọn, phần trước vẫn được nhận', async () => {
    app('vi'); const l = live(); const s = server(EN); await l.ask(seg('them', 0, 10), s.send); setTrackLang(n, 'them', 'vi', 12); s.langs.length = 0;
    await l.ask(seg('them', 12, 25), s.send); await stop(l); expect(s.langs).toEqual(['vi']); expect(trackLang(n, 'them')).toBe('vi'); expect(trackLang(n, 'them', 5)).toBe('en');
  });
  it('chọn sau khi app đã khoá: lựa chọn thắng từ giây đó', async () => {
    app('vi'); const l = live(); await l.ask(seg('them', 0, 40), server(EN).send); expect(trackLang(n, 'them')).toBe('en'); setTrackLang(n, 'them', 'vi', 50);
    expect(trackLang(n, 'them')).toBe('vi'); expect(trackLang(n, 'them', 49)).toBe('en'); expect(trackLangAuto(n, 'them')).toBe(false);
  });
});

describe('không đeo tai nghe: tiếng Anh của người khác lọt vào micro, chép bằng tiếng Việt thành câu sai của Bạn', { timeout: 30_000 }, () => {
  /** Ghi giả hai kênh qua LiveSession và LiveLangs như startLiveTap; heard: thứ tiếng server nghe được ở mỗi track */
  async function record(mic: Float32Array, sys: Float32Array, heard: Record<Track, Record<string, number>>) {
    const l = live(); const out: string[] = []; const said: Record<Track, string> = { me: 'Phát hành một bài hát.', them: 'We will ship the beta this Friday.' };
    const s = new LiveSession({ async transcribe(g) { const d = await l.ask(g, server(heard[g.track!]).send); return d.segments.map(() => [g.track === 'me' ? 'me' : 'spk2', said[g.track!], 0, g.pcm.length / RATE]); }, onLine: x => { out.push(x[0]); }, onDrop: () => { out.push('drop'); } });
    for (let i = 0; i < mic.length; i += 1600) { s.feed(mic.slice(i, i + 1600), sys.slice(i, i + 1600)); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    return { out, r: await finishLive({ session: s, langs: l, model: { used: false } } as any) };
  }
  const them = voice(12, [[1, 6]], 2);
  // 1 giây đầu câu của người khác lọt vào to hơn phần còn lại, như ca "câu lặp của Bạn ra trước câu gốc" ở live-tracks.test.ts
  const early = leak(them, 0.4).map((x, i) => (i < 2 * RATE ? x : x * 0.02));
  it('chữ hai bên khác thứ tiếng nên không gỡ được lúc ghi: chép lại cả file sau khi dừng', async () => {
    app('vi'); const { out, r } = await record(mix(voice(12, [[8, 10]], 1), early), them, { me: EN, them: EN }); expect(out).toContain('me'); expect(r).toMatchObject({ ok: true, redo: true }); expect(trackLang(n, 'them')).toBe('en');
  });
  it('micro nghe ra tiếng Việt, người khác không nói thứ tiếng micro nghe ra, hay đeo tai nghe mà Bạn nói tiếng Anh chen vào: không chép lại', async () => {
    app('vi'); expect((await record(mix(voice(12, [[8, 10]], 1), early), them, { me: VI, them: EN })).r.redo).toBeUndefined();
    app('vi'); expect((await record(mix(voice(12, [[8, 10]], 1), early), them, { me: EN, them: VI })).r.redo).toBeUndefined();
    app('vi'); const long = voice(20, [[1, 16]], 2); const both = await record(hiss(voice(20, [[3, 14]], 1)), long, { me: EN, them: EN }); expect(both.out).toContain('me'); expect(both.r.redo).toBeUndefined();
  });
  it('Bạn nói tiếng Anh lúc người khác im: không chép lại', async () => {
    app('vi'); const { out, r } = await record(hiss(voice(14, [[8, 12]], 1)), voice(14, [[1, 6]], 2), { me: EN, them: EN }); expect(out).toContain('me'); expect(r.redo).toBeUndefined();
  });
});

it('server tự chạy không trả xác suất ngôn ngữ: gửi "auto" để server tự nhận', async () => {
  app('vi'); const l = live(); const langs: string[] = []; const send = async (lang: string) => { langs.push(lang); return { language: lang === 'auto' ? 'english' : lang, segments: [{ start: 0, end: 1, text: ' x' }] }; };
  for (let i = 0; i < 5; i++) await l.ask(seg('them', i * 8, 7), send); expect(langs).toEqual(['vi', 'auto', 'auto', 'auto', 'auto', 'auto']); expect(trackLang(n, 'them')).toBe('en');
});

it('ngôn ngữ đã dùng cho từng đoạn, để biết câu nào cần dịch (#287): biết ngay từ đầu khi còn tự nhận, đổi theo lựa chọn giữa chừng', async () => {
  app('vi'); const l = live(); expect(l.usedFor('them')).toBeUndefined(); expect(trackLang(n, 'them')).toBe('auto');
  await l.ask(seg('them', 0, 7), server(EN).send); expect(trackLang(n, 'them')).toBe('auto'); expect(l.usedFor('them')).toBe('en');
  await l.ask(seg('me', 7, 3), server(VI).send); expect([l.usedFor('me'), l.usedFor('them'), l.usedFor()]).toEqual(['vi', 'en', undefined]);
  setTrackLang(n, 'them', 'vi', 10); await l.ask(seg('them', 12, 5), server(VI).send); expect(l.usedFor('them')).toBe('vi');
  app('vi'); const v = live(); await v.ask(seg('them', 0, 7), server(VI).send); expect(v.usedFor('them')).toBe('vi');
});
