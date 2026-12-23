import { mem, mountApp, toasts } from './helpers/env';
import { hears, hiss, leak, mix, RATE, SLOT, voice, wordAt } from './helpers/voices';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* #287: chép lại cả file (sau khi dừng ghi, hay nút Chép lại) cũng theo từng track. Server giả trả lời theo ngôn ngữ của giọng nó nghe được. */
const h = vi.hoisted(() => ({ db: new Map<string, Blob>() }));
vi.mock('../../src/config/platform', async orig => ({ ...(await orig<any>()), isDesktop: () => true }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async (id: string, b: Blob) => { h.db.set(id, b); }, get: async (id: string) => h.db.get(id), delPrefix: async () => {}, del: async (id: string) => { h.db.delete(id); } } }));

import { aiCfg } from '../../src/config/ai';
import { rec, replaceState, state, ui } from '../../src/core/state';
import { trackLang } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { fresh } from '../../src/data/store';
import type { TranscriptLine } from '../../src/data/types';
import { media, setRecLang } from '../../src/recording/capture';
import { recCaptureMenu } from '../../src/screens/editor';
import { render } from '../../src/router';
import { t } from '../../src/i18n';
import { OTHER_SPEAKER } from '../../src/transcript/channels';
import { startEdit, editField, commitEdit } from '../../src/transcript/edit';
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
    return new Response(JSON.stringify({ language: lang === 'auto' ? own : lang, language_probabilities: { vi: own === 'vi' ? 0.9 : 0.05, en: own === 'en' ? 0.9 : 0.05 }, segments: text }), { status: 200 });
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
    expect(sent.filter(s => s.name === 'tawny-lang.wav').map(s => s.lang)).toEqual(['auto', 'auto']); expect(new Set(chunks().map(s => s.lang))).toEqual(new Set(['vi', 'en']));
    // Lần sau dùng lại ngôn ngữ đã khoá, không dò lại
    sent = []; await run({ redo: true }); expect(sent.some(s => s.lang === 'auto')).toBe(false);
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

describe('menu "+" trên thanh ghi: ngôn ngữ của từng track', () => {
  const start = (channels: string) => { Object.assign(rec, { active: true, noteId: n.id, mode: 'real', seconds: 90 }); media.channels = channels; location.hash = '#/note/' + n.id; render(); const b = document.querySelector<HTMLElement>('[data-action="rec-capture-menu"]')!; recCaptureMenu(n.id, b); return b; };
  const items = () => [...document.querySelectorAll<HTMLElement>('.menu [role^="menuitem"]')].map(x => x.textContent!.trim());
  it('ghi hai kênh: có hai mục; đổi của người khác không đụng tới Bạn', () => {
    const b = start('mic+system'); expect(items().slice(-2)).toEqual([t('editor.rec.langYou') + t('editor.rec.langName.vi'), t('editor.rec.langOthers') + t('editor.rec.langName.vi')]); expect(b.getAttribute('aria-label')).toBe(t('editor.rec.captureLang'));
    media.live = { session: { ok: true, turnStart: () => 71.5 } } as any; setRecLang(n, 'them', 'en');
    expect(n.trackLang).toEqual({ them: [{ from: 71.5, lang: 'en' }] }); expect(trackLang(n, 'them', 60)).toBe('vi'); expect(trackLang(n, 'me')).toBe('vi'); expect(toasts().join(' ')).toContain(t('editor.lang.name.en'));
  });
  it('chỉ ghi micro: menu như trước', () => { const b = start(''); expect(items().some(x => x.startsWith(t('editor.rec.langYou')))).toBe(false); expect(b.getAttribute('aria-label')).toBe(t('editor.rec.capture')); });
});
