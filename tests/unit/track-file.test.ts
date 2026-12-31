import { mem, mountApp, toasts } from './helpers/env';
import { hears, hiss, leak, mix, RATE, SLOT, voice, wordAt } from './helpers/voices';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #287: chép lại cả file (sau khi dừng ghi, hay nút Chép lại) cũng theo từng track. Server giả trả lời theo ngôn ngữ của giọng nó nghe được. */
const h = vi.hoisted(() => ({ db: new Map<string, Blob>(), desktop: true }));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => h.desktop }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async (id: string, b: Blob) => { h.db.set(id, b); }, get: async (id: string) => h.db.get(id), delPrefix: async () => {}, del: async (id: string) => { h.db.delete(id); } } }));

import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { lockTrackLang, setTrackLang, trackLang, trackLangAuto } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { TranscriptLine } from '../../src/data/types';
import { media, setRecLang } from '../../src/recording/capture';
import { closeMenu } from '../../src/overlays/menu';
import { noteMenu, recCaptureMenu } from '../../src/screens/editor';
import { closeModal } from '../../src/overlays/modal';
import { render } from '../../src/router';
import { t } from '../../src/i18n';
import { OTHER_SPEAKER } from '../../src/transcript/channels';
import { startEdit, editField, commitEdit } from '../../src/transcript/edit';
import { Segmenter } from '../../src/transcript/segmenter';
import { whisperCancel, whisperTranscribe } from '../../src/transcript/whisper';

const LEN = 80; const words = (prefix: string, from: number, to: number) => Array.from({ length: Math.round((to - from) / SLOT) }, (_, i) => wordAt(prefix, Math.round(from / SLOT) + i));
let mic: Float32Array, sys: Float32Array; let voices: Parameters<typeof hears>[2]; let n: any; let sent: { lang: string; name: string; seconds: number }[]; let real: Record<string, 'vi' | 'en'>;

/** Đoạn WAV gửi tới nằm ở đâu trong file: khớp 60 mẫu liền nhau có tiếng với một trong hai kênh gốc. Chữ v là của Bạn (vi), e của người khác (en) */
function find(pcm: Float32Array): { start: number; text: ReturnType<typeof hears> } {
  const loud = Math.min(0.05, pcm.reduce((a, x) => Math.max(a, Math.abs(x)), 0) / 2); const p = pcm.findIndex((x, i) => Math.abs(x) > loud && i > 0 && i < pcm.length - 60); if (p < 0) return { start: 0, text: [] };
  for (const src of [mic, sys]) for (let s = 0; s + pcm.length <= src.length; s++) {
    let i = 0; while (i < 60 && Math.abs(src[s + p + i] - pcm[p + i]) < 5e-5) i++;
    if (i === 60) return { start: s / RATE, text: hears(pcm, s / RATE, voices) };
  }
  throw new Error('không tìm thấy đoạn này trong file');
}
const settleTimers = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
  mem.clear(); mountApp(); replaceState(fresh()); state.settings.onboarded = true; state.settings.languageFollowsUi = false; state.settings.language = 'vi'; h.db.clear(); sent = []; ui.tEdit = null; real = { v: 'vi', e: 'en' };
  aiCfg().stt.provider = 'local-stt'; if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x });
  const me = voice(LEN, [[2, 12], [40, 50]], 1), them = voice(LEN, [[14, 34], [44, 60]], 2);
  mic = hiss(me); sys = them; voices = [{ ref: me, prefix: 'v' }, { ref: them, prefix: 'e' }];
  vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 2, length: mic.length, duration: LEN, getChannelData: (c: number) => (c ? sys : mic) }); } close() { return Promise.resolve(); } });
  vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => {
    const file: File = o.body.get('file'); const lang = o.body.get('language'); const v = new DataView(await file.arrayBuffer());
    const pcm = new Float32Array((v.byteLength - 44) / 2); for (let i = 0; i < pcm.length; i++) pcm[i] = v.getInt16(44 + i * 2, true) / 32768;
    sent.push({ lang, name: file.name, seconds: pcm.length / RATE });
    const { text } = find(pcm); const own = real[text[0]?.text.trim()[0] || 'v'];
    return new Response(JSON.stringify({ language: lang === 'auto' ? own : lang, language_probabilities: { vi: own === 'vi' ? 0.98 : 0.001, en: own === 'en' ? 0.98 : 0.001 }, segments: text }), { status: 200 });
  }));
  n = blankNote('Họp'); n.tsource = 'whisper-pending'; n.audio = { id: 'a-1', mime: 'audio/webm', size: 10, duration: LEN, createdAt: Date.now(), channels: 'mic+system' }; h.db.set('a-1', new Blob(['x'])); state.notes.unshift(n);
});
afterEach(async () => { await whisperCancel(n.id); Object.assign(rec, { active: false, noteId: null, mode: null }); media.live = null; media.channels = ''; });
const run = (opts = {}) => whisperTranscribe(n.id, { confirmed: true, bg: true, ...opts });
const said = (who: string) => n.transcript.filter((l: TranscriptLine) => l[0] === who).flatMap((l: TranscriptLine) => l[1].replace(/[.]/g, '').split(' '));
const ordered = () => n.transcript.every((l: TranscriptLine, i: number) => !i || n.transcript[i - 1][2]! <= l[2]!);
const chunks = () => sent.filter(s => s.name !== 'tawny-lang.wav');

describe('chép cả file hai kênh', { timeout: 60_000 }, () => {
  it('Bạn nói tiếng Việt, người khác nói tiếng Anh, có lúc nói cùng nhau: đúng người, đúng ngôn ngữ, đúng thứ tự', async () => {
    state.settings.language = 'auto'; await run();
    expect(said('me')).toEqual([...words('v', 2, 12), ...words('v', 40, 50)]); expect(said(OTHER_SPEAKER)).toEqual([...words('e', 14, 34), ...words('e', 44, 60)]); expect(ordered()).toBe(true);
    expect([trackLang(n, 'me'), trackLang(n, 'them')]).toEqual(['vi', 'en']); expect(n.whisper).toMatchObject({ lang: 'vi', auto: true });
    expect(sent.some(s => s.name === 'tawny-lang.wav')).toBe(false);
    // Lần sau dùng lại ngôn ngữ đã khoá, không dò lại
    sent = []; await run({ redo: true }); expect(sent.some(s => s.lang === 'auto')).toBe(false);
  });
  /** Server thật: đoạn không có lời thì segments rỗng, ngôn ngữ và xác suất là của request trước (last) */
  const stale = (last: 'vi' | 'en', wrongFirst = false) => { const real = fetch; let first = true; vi.stubGlobal('fetch', async (u: string, o: any) => { const d = await (await real(u, o)).json(); const auto = o.body.get('language') === 'auto';
    if (!d.segments.length) return new Response(JSON.stringify({ ...d, language: auto ? last : d.language, language_probabilities: { vi: last === 'vi' ? 0.98 : 0.01, en: last === 'en' ? 0.98 : 0.01 } }), { status: 200 });
    if (wrongFirst && auto && first && d.segments[0].text.includes('v')) { first = false; d.language = 'en'; d.language_probabilities = { vi: 0.4, en: 0.5 }; d.segments = [{ start: 2, end: 12, text: ' wrong' }]; }
    return new Response(JSON.stringify(d), { status: 200 }); }); };
  /** Tiếng gõ phím của Bạn: có tiếng (hasSound) nhưng server không nghe ra lời */
  const keys = (from: number, to: number) => { const a = voice(LEN, [[from, to]], 7); return a; };
  it('Tự nhận, 30 giây đầu của Bạn chỉ có tiếng gõ phím: Bạn vẫn được nhận ra là tiếng Việt', async () => {
    const me = voice(LEN, [[40, 50]], 1); mic = mix(keys(1, 28), me); voices[0].ref = me; stale('en'); state.settings.language = 'auto'; await run();
    expect(said('me')).toEqual(words('v', 40, 50)); expect([trackLang(n, 'me'), trackLang(n, 'them')]).toEqual(['vi', 'en']); expect(n.whisper.lang).toBe('vi');
  });
  it('Tự nhận, Bạn không nói câu nào: Bạn không bị khoá, ngôn ngữ ghi chú là của người khác', async () => {
    mic = keys(1, 70); stale('en'); real.e = 'vi'; state.settings.language = 'auto'; await run();
    expect([trackLang(n, 'me'), trackLang(n, 'them')]).toEqual(['auto', 'vi']); expect(n.whisper.lang).toBe('vi');
  });
  it('Tự nhận, đoạn đầu server nghe nhầm thứ tiếng: đoạn đó được chép lại bằng ngôn ngữ nghe được ở cả track', async () => {
    stale('en', true); state.settings.language = 'auto'; await run();
    expect(said('me')).toEqual([...words('v', 2, 12), ...words('v', 40, 50)]); expect(trackLang(n, 'me')).toBe('vi'); expect(chunks().filter(s => s.lang === 'vi')).toHaveLength(1);
  });
  it('ghi chú cũ đã khoá ngôn ngữ ở n.whisper, chưa có trackLang: Tạo lại lời thoại dùng ngôn ngữ đó, cả các lần sau', async () => {
    state.settings.language = 'auto'; real = { v: 'en', e: 'en' }; n.whisper = { at: 1, lang: 'vi', auto: true, chosen: true };
    for (let i = 0; i < 2; i++) { sent = []; await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi'])); expect(n.whisper).toMatchObject({ lang: 'vi', auto: true }); }
  });
  it('cuộc họp có ngôn ngữ: cả hai track dùng ngôn ngữ đó, không dò; phần một track im không được gửi', async () => {
    await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi']));
    // Ba đoạn mỗi track; đoạn cuối của Bạn (60–80 giây) và của người khác không có tiếng
    expect(sent.length).toBeLessThan(6);
  });
  it('người khác đổi thứ tiếng giữa chừng: phần trước và sau chỗ đổi được gửi riêng bằng ngôn ngữ của nó', async () => {
    n.trackLang = { them: [{ from: 40, lang: 'en' }] }; await run();
    expect(said(OTHER_SPEAKER)).toEqual([...words('e', 14, 34), ...words('e', 44, 60)]);
    expect(chunks().filter(s => s.lang === 'en').length).toBeGreaterThan(0); expect(chunks().filter(s => s.lang === 'vi').length).toBeGreaterThan(1); expect(trackLang(n, 'me')).toBe('vi');
  });
  /** Đầu câu đang nói ở giây `at` của "Người khác", như LiveSession.turnStart lúc ghi */
  const turnStart = (at: number) => { const s = new Segmenter('them'); s.push(sys.slice(0, at * RATE)); return s.openStart!; };
  const themLangs = () => chunks().filter(s => s.seconds > 1).map(s => s.lang);
  it('chỗ đổi là chỗ cắt giữa lời nói liền, giây cộng dồn bằng số thực: phần sau dùng ngôn ngữ mới', async () => {
    sys = voice(LEN, [[3, 78]], 2); mic = new Float32Array(LEN * RATE); voices = [{ ref: sys, prefix: 'e' }];
    // Giây lớn hơn giây tính từ chỉ số mẫu gần nhất: chỗ cutChunks cắt nằm trước nó
    const seg = new Segmenter('them'); const starts: number[] = []; for (let i = 0; i < sys.length; i += 1600) { seg.push(sys.slice(i, i + 1600)); if (seg.openStart) starts.push(seg.openStart); }
    const at = starts.find(x => x > 10 && Math.round(x * RATE) / RATE < x)!; expect(at).toBeGreaterThan(10);
    setTrackLang(n, 'them', 'en', at); await run(); const before = chunks().filter(s => s.lang === 'vi').reduce((a, s) => a + s.seconds, 0);
    expect(before).toBeCloseTo(at, 1); expect(chunks().filter(s => s.lang === 'en').reduce((a, s) => a + s.seconds, 0)).toBeCloseTo(LEN - at, 1);
  });
  it('chỗ đổi nằm sát sau mép một đoạn 30 giây: cả đoạn đó dùng ngôn ngữ mới', async () => {
    sys = voice(LEN, [[14, 28], [30.5, 58]], 2); mic = new Float32Array(LEN * RATE); voices = [{ ref: sys, prefix: 'e' }];
    const at = turnStart(31.5); expect(at).toBeGreaterThan(30); expect(at).toBeLessThan(30.3); setTrackLang(n, 'them', 'en', at); await run();
    expect(themLangs().slice(0, 2)).toEqual(['vi', 'en']);
  });
  describe('câu lặp mà bleed.ts chưa đo được mức lọt (người khác chỉ nói 1 giây)', () => {
    const line = 'Phát hành vào thứ sáu tuần này';
    beforeEach(() => {
      sys = voice(LEN, [[2, 3]], 2); mic = hiss(mix(leak(sys, 0.4), voice(LEN, [[40, 42]], 1)));
      vi.stubGlobal('fetch', vi.fn(async (_u: string, o: any) => { const v = new Int16Array(await o.body.get('file').slice(44).arrayBuffer()); const at = v.findIndex(x => Math.abs(x) > 600) / RATE; return new Response(JSON.stringify({ language: 'vi', segments: [{ start: at, end: at + 1, text: ' ' + (at > 5 ? 'Câu của Bạn.' : line) }] }), { status: 200 }); }));
    });
    it('chép lại cả file bỏ câu lặp, giữ câu của Bạn', async () => { await run(); expect(n.transcript.map((l: TranscriptLine) => [l[0], l[1]])).toEqual([[OTHER_SPEAKER, line], ['me', 'Câu của Bạn.']]); });
    it('câu gốc là dòng người dùng đã sửa nên được giữ, không chép lại: câu lặp vẫn bị bỏ', async () => {
      n.tsource = 'whisper-local'; n.whisper = { at: 1, live: true, lang: 'vi' }; n.whisperQueue = { redo: 'a-1', at: 1 }; n.transcript = [[OTHER_SPEAKER, line + '.', 2, 3, 1]] as any;
      await run({ redo: true }); expect(n.transcript.map((l: TranscriptLine) => [l[0], l[1]])).toEqual([[OTHER_SPEAKER, line + '.'], ['me', 'Câu của Bạn.']]);
    });
  });
  it('server tự chạy báo ngôn ngữ khác ngôn ngữ được gửi: ghi chú (và bản tóm tắt) theo ngôn ngữ server báo ở lời của Bạn, như bản ghi một kênh', async () => {
    const real = fetch; vi.stubGlobal('fetch', async (u: string, o: any) => { const d = await (await real(u, o)).json(); return new Response(JSON.stringify({ ...d, language: d.segments[0]?.text.includes('v') ? 'english' : 'vietnamese' }), { status: 200 }); });
    await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi'])); expect(n.whisper.lang).toBe('en');
  });
  it('nút Chép lại bằng ngôn ngữ kia: áp dụng cho cả hai track và được nhớ', async () => {
    await run({ lang: 'en' }); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['en'])); expect([trackLang(n, 'me'), trackLang(n, 'them')]).toEqual(['en', 'en']); expect(n.whisper).toMatchObject({ lang: 'en', chosen: true });
  });
  it('tiếng người khác lọt vào micro: không thành câu của Bạn', async () => {
    const them = sys; const me = voice(LEN, [[62, 72]], 1); const echo = leak(them, 0.4); mic = hiss(mix(me, echo)); voices = [{ ref: me, prefix: 'v' }, { ref: echo, prefix: 'e' }, { ref: them, prefix: 'e' }];
    await run(); expect(said('me')).toEqual(words('v', 62, 72)); expect(said(OTHER_SPEAKER)).toEqual([...words('e', 14, 34), ...words('e', 44, 60)]);
  });
  it('Bạn nói nhỏ (RMS khoảng 0,005) vẫn được gửi và đủ chữ', async () => {
    const me = voice(LEN, [[2, 12]], 1, 0.005); mic = me; voices[0].ref = me;
    await run(); expect(said('me')).toEqual(words('v', 2, 12));
  });
  it('lời thoại trực tiếp dừng vì lỗi khi hai track tới hai mốc khác nhau: track chậm hơn không mất chữ', async () => {
    n.transcript = [...words('v', 2, 12).map((w, i) => ['me', w, 2 + i * SLOT, 2.4 + i * SLOT]), [OTHER_SPEAKER, 'eac.', 60, 74, 1]] as any;
    await run(); expect(said('me')).toEqual([...words('v', 2, 12), ...words('v', 40, 50)]);
  });
  it('dòng của người khác đã xoá không trở lại; lời của Bạn cùng lúc vẫn được chép lại', async () => {
    n.tsource = 'whisper-local'; n.whisper = { at: 1, live: true, lang: 'vi' }; n.whisperQueue = { redo: 'a-1', at: 1 };
    n.transcript = [['me', 'nhanh', 40, 50]] as any; n.tGone = [[44, 59.9, OTHER_SPEAKER]]; await run({ redo: true });
    expect(said('me')).toEqual([...words('v', 2, 12), ...words('v', 40, 50)]); expect(said(OTHER_SPEAKER)).not.toContain(wordAt('e', 100));
  });
  it('dòng đã sửa của một track được giữ, dòng của track kia ở cùng lúc vẫn được chép lại', async () => {
    n.tsource = 'whisper-local'; n.whisper = { at: 1, live: true, lang: 'vi' }; n.whisperQueue = { redo: 'a-1', at: 1 };
    n.transcript = [['me', 'nhanh', 40, 50], [OTHER_SPEAKER, 'fast', 44, 59.9]] as any; location.hash = '#/note/' + n.id; render();
    startEdit(n.id, 0); editField()!.textContent = 'Câu Bạn đã sửa.'; commitEdit();
    await run({ redo: true }); await settleTimers();
    expect(n.transcript.some((l: TranscriptLine) => l[1] === 'Câu Bạn đã sửa.')).toBe(true); expect(said(OTHER_SPEAKER)).toEqual([...words('e', 14, 34), ...words('e', 44, 60)]); expect(said('me').filter((x: string) => x.startsWith('v') && x >= wordAt('v', 80))).toEqual([]);
  });
});

describe('#363: cài đặt mặc định, chép cả file', { timeout: 60_000 }, () => {
  const follows = (l: 'vi' | 'en') => { state.settings.languageFollowsUi = true; state.settings.language = l; n.recLang = l; };
  const both = () => { expect(said('me')).toEqual([...words('v', 2, 12), ...words('v', 40, 50)]); expect(said(OTHER_SPEAKER)).toEqual([...words('e', 14, 34), ...words('e', 44, 60)]); };
  /** Mục chép lại trong ⋯ (#351) */
  const langMenu = (sel: string) => { closeMenu(false); const b = document.createElement('button'); document.body.append(b); noteMenu(n.id, b); return document.querySelector<HTMLElement>(`.menu [data-action="whisper-run"]${sel}`); };
  const line = () => { location.hash = '#/note/' + n.id; render(); return document.querySelector('.t-lang span')?.textContent; };
  const two = (me: 'vi' | 'en', them: 'vi' | 'en') => t('editor.lang.two', { me: t(`editor.lang.name.${me}`), them: t(`editor.lang.name.${them}`) });
  it('app tiếng Việt, người khác nói tiếng Anh: khoá tiếng Anh cho họ, Bạn giữ tiếng Việt, dòng Ngôn ngữ ghi cả hai', async () => {
    follows('vi'); await run(); both(); expect([trackLang(n, 'me'), trackLang(n, 'them')]).toEqual(['vi', 'en']); expect(n.trackLang.me).toBeUndefined(); expect(n.whisper).toMatchObject({ lang: 'vi' }); expect(n.whisper.auto).toBeUndefined();
    expect(sent.some(s => s.lang === 'auto')).toBe(false); expect(line()).toBe(two('vi', 'en'));
    // Chỉ giữ lời thoại (file ghi âm đã xoá), hay đổi Cài đặt sau đó: dòng này vẫn nói đúng ngôn ngữ đã chép
    delete state.settings.languageFollowsUi; expect(line()).toBe(two('vi', 'en')); delete n.audio; expect(line()).toBe(two('vi', 'en'));
  });
  it('app tiếng Anh, người khác nói tiếng Việt', async () => {
    follows('en'); real = { v: 'en', e: 'vi' }; await run(); both(); expect([trackLang(n, 'me'), trackLang(n, 'them')]).toEqual(['en', 'vi']); expect(line()).toBe(two('en', 'vi'));
  });
  it('hai bên cùng nói ngôn ngữ app: không gửi thêm request nào so với người dùng tự chọn ngôn ngữ đó', async () => {
    real.e = 'vi'; await run(); const before = sent; sent = []; n.tsource = 'whisper-pending'; follows('vi'); await run(); expect(sent).toEqual(before); expect(trackLang(n, 'them')).toBe('vi'); expect(line()).toBe(t('editor.lang.fixed', { lang: t('editor.lang.name.vi') }));
  });
  const probs = (p: Record<string, number>) => { const ask = fetch; vi.stubGlobal('fetch', async (u: string, o: any) => { const d = await (await ask(u, o)).json(); return new Response(JSON.stringify({ ...d, language_probabilities: p }), { status: 200 }); }); };
  it('người khác nói tiếng thứ ba: dùng ngôn ngữ cuộc họp', async () => {
    for (const l of ['vi', 'en'] as const) { n.tsource = 'whisper-pending'; delete n.trackLang; sent = []; follows(l); probs({ zh: 0.9, en: 0.05, vi: 0.01 }); await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set([l])); expect(trackLangAuto(n, 'them')).toBe(true); expect(trackLang(n, 'them')).toBe(l); }
  });
  it('người khác nói tiếng Nhật (#287): tự nhận, chép track đó bằng ja, "Bạn" giữ ngôn ngữ cuộc họp', async () => {
    follows('vi'); probs({ ja: 0.9, en: 0.05, vi: 0.01 }); await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi', 'ja'])); expect(trackLang(n, 'them')).toBe('ja'); expect(trackLangAuto(n, 'them')).toBe(true); expect(trackLang(n, 'me')).toBe('vi');
  });
  it('người khác chỉ nói một câu rất ngắn, hay không nói: ngôn ngữ cuộc họp, không ở trạng thái chưa biết', async () => {
    follows('vi'); sys = voice(LEN, [[14, 15.5]], 2); voices[1].ref = sys; await run(); expect(trackLangAuto(n, 'them')).toBe(true); expect(trackLang(n, 'them')).toBe('vi'); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi']));
    n.tsource = 'whisper-pending'; delete n.trackLang; sys = new Float32Array(LEN * RATE); voices[1].ref = sys; await run(); expect(trackLang(n, 'them')).toBe('vi'); expect(line()).toBe(t('editor.lang.fixed', { lang: t('editor.lang.name.vi') }));
  });
  it('người dùng đã chọn ngôn ngữ của người khác: từ đầu file thì không dò, từ giữa file thì chỉ dò phần trước; lựa chọn còn nguyên', async () => {
    follows('vi'); setTrackLang(n, 'them', 'vi', 0); await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi'])); expect(n.trackLang).toEqual({ them: [{ from: 0, lang: 'vi' }] });
    sent = []; n.tsource = 'whisper-pending'; n.trackLang = { them: [{ from: 40, lang: 'vi' }] }; await run(); expect([trackLang(n, 'them', 20), trackLang(n, 'them')]).toEqual(['en', 'vi']);
  });
  it('sau đó người dùng tự chọn ngôn ngữ trong Cài đặt rồi tạo lại lời thoại: cả hai track dùng ngôn ngữ đó, dòng Ngôn ngữ đổi theo', async () => {
    follows('vi'); await run(); expect(line()).toBe(two('vi', 'en')); delete state.settings.languageFollowsUi; sent = []; await run(); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi'])); expect(line()).toBe(t('editor.lang.fixed', { lang: t('editor.lang.name.vi') }));
  });
  it('ghi chú cũ hai kênh đã có lời thoại, chưa có trackLang: dòng Ngôn ngữ như trước, mở ra không tự chép lại', async () => {
    follows('vi'); n.tsource = 'whisper-local'; n.whisper = { at: 1, lang: 'vi' }; n.transcript = [['me', 'Câu cũ.', 2, 3]]; expect(line()).toBe(t('editor.lang.fixed', { lang: t('editor.lang.name.vi') })); await settleTimers(); expect(sent).toEqual([]);
  });
  it('không đeo tai nghe, tiếng Anh của người khác lọt vào micro: không thành câu tiếng Việt sai của Bạn', async () => {
    follows('vi'); const them = sys; const me = voice(LEN, [[62, 72]], 1); const echo = leak(them, 0.4); mic = hiss(mix(me, echo)); voices = [{ ref: me, prefix: 'v' }, { ref: echo, prefix: 'e' }, { ref: them, prefix: 'e' }];
    await run(); expect(said('me')).toEqual(words('v', 62, 72)); expect(said(OTHER_SPEAKER)).toEqual([...words('e', 14, 34), ...words('e', 44, 60)]);
  });
  it('bản web gửi cả file một lần: dò bằng "auto", không chép cả file hai lần', async () => {
    h.desktop = false; try { follows('vi'); await run(); } finally { h.desktop = true; }
    expect(sent.map(s => s.lang)).toEqual(['auto', 'vi']); expect(trackLang(n, 'them')).toBe('en'); both();
  });
  it('ghi chú vi/en, bấm Chép lại bằng tiếng Việt: người dùng ép một thứ tiếng cho cả hai bên, lần sau vẫn nhớ', async () => {
    follows('vi'); await run(); line(); expect(langMenu('[data-lang]')!.dataset.lang).toBe('vi');
    sent = []; await run({ lang: 'vi' }); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi'])); expect(line()).toBe(t('editor.lang.fixed', { lang: t('editor.lang.name.vi') })); expect(trackLangAuto(n, 'them')).toBe(false);
  });
  it('Chép lại bằng một thứ tiếng rồi Tự nhận lại: hai bên về đúng thứ tiếng của mình; lỗi thì giữ lựa chọn cũ, nút Thử lại vẫn tự nhận', async () => {
    const html = () => { location.hash = '#/note/' + n.id; render(); return langMenu('[data-detect]'); };
    follows('vi'); await run(); expect(html()).toBeNull(); await run({ lang: 'vi' }); expect(html()).not.toBeNull(); await run(); expect(html()?.textContent).toBe(t('editor.lang.redoAuto')); const picked = structuredClone(n.trackLang);
    const ok = fetch; vi.stubGlobal('fetch', async () => new Response('x', { status: 500 })); await run({ detect: true, bg: false }); expect(n.trackLang).toEqual(picked); expect(document.querySelector<HTMLElement>('#modal-root [data-action="whisper-run"]')!.dataset.detect).toBe('1'); closeModal(true);
    vi.stubGlobal('fetch', ok); sent = []; await run({ detect: true }); both(); expect([trackLang(n, 'me'), trackLang(n, 'them')]).toEqual(['vi', 'en']); expect(n.whisper.chosen).toBeUndefined(); expect(line()).toBe(two('vi', 'en')); expect(html()).toBeNull();
    // Đã tự chọn ngôn ngữ trong Cài đặt: app không tự nhận, nên không có nút
    await run({ lang: 'en' }); state.settings.languageFollowsUi = false; expect(html()).toBeNull();
  });
  it('ghi chú một kênh: không dò', async () => {
    follows('vi'); delete n.audio.channels; vi.stubGlobal('AudioContext', class { decodeAudioData() { return Promise.resolve({ sampleRate: RATE, numberOfChannels: 1, length: sys.length, duration: LEN, getChannelData: () => sys }); } close() { return Promise.resolve(); } });
    await run(); expect(sent.length).toBeGreaterThan(0); expect(new Set(sent.map(s => s.lang))).toEqual(new Set(['vi'])); expect(n.trackLang).toBeUndefined();
  });
});

describe('menu "+" trên thanh ghi: ngôn ngữ của từng track', () => {
  const start = (channels: string) => { Object.assign(rec, { active: true, noteId: n.id, mode: 'real', seconds: 90 }); media.channels = channels; location.hash = '#/note/' + n.id; render(); const b = document.querySelector<HTMLElement>('[data-action="rec-capture-menu"]')!; recCaptureMenu(n.id, b); return b; };
  const items = () => [...document.querySelectorAll<HTMLElement>('.menu [role^="menuitem"]')].map(x => x.textContent!.trim());
  it('ghi hai kênh: có hai mục; đổi của người khác không đụng tới Bạn', () => {
    const b = start('mic+system'); expect(items().slice(-2)).toEqual([t('editor.rec.langYou') + t('editor.rec.langName.vi'), t('editor.rec.langOthers') + t('editor.rec.langName.vi')]); expect(b.getAttribute('aria-label')).toBe(t('editor.rec.captureLang'));
    media.live = { session: { ok: true, turnStart: () => 71.5 } } as any; setRecLang(n, 'them', 'en');
    expect(n.trackLang).toEqual({ them: [{ from: 71.5, lang: 'en' }] }); expect(trackLang(n, 'them', 60)).toBe('vi'); expect(trackLang(n, 'me')).toBe('vi'); expect(toasts().join(' ')).toContain(t('editor.lang.name.en'));
  });
  it('#363 mặc định: "Người khác" ghi Tự nhận cho tới khi khoá, sau đó ghi tên ngôn ngữ đã nhận và có dấu chọn ở ngôn ngữ đó', () => {
    state.settings.languageFollowsUi = true; start('mic+system'); const last = () => items().at(-1); expect(last()).toBe(t('editor.rec.langOthers') + t('editor.rec.langAuto')); expect(items().at(-2)).toBe(t('editor.rec.langYou') + t('editor.rec.langName.vi'));
    lockTrackLang(n, 'them', 'en'); start('mic+system'); expect(last()).toBe(t('editor.rec.langOthers') + t('editor.rec.langFound', { lang: t('editor.rec.langName.en') }));
  });
  it('chỉ ghi micro: menu như trước', () => { const b = start(''); expect(items().some(x => x.startsWith(t('editor.rec.langYou')))).toBe(false); expect(b.getAttribute('aria-label')).toBe(t('editor.rec.capture')); });
});
