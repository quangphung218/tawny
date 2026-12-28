import { mem, mountApp } from './helpers/env';
import { installMedia } from './helpers/media';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { privCfg } from '../../src/config/privacy';
import { recCfg } from '../../src/config/recording';
import { changeUiLang } from '../../src/core/locale';
import { rec, replaceState, state } from '../../src/core/state';
import { trackLang } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { blank } from '../../src/data/store';
import { setLocale } from '../../src/i18n';
import { recStop, startCapture } from '../../src/recording/capture';
import { getMic, listMics } from '../../src/recording/devices';
import { speechStart, speechStop } from '../../src/transcript/speech';

/* #318: đổi ngôn ngữ giao diện giữa lúc ghi thì lời thoại trực tiếp vẫn theo ngôn ngữ của bản đang ghi (whisper và Web Speech). */
const h = vi.hoisted(() => {
  const h = { sink: null as any, langs: [] as string[] };
  (globalThis as any).webkitSpeechRecognition = class { lang = ''; start() { h.langs.push(this.lang); } stop() {} };
  return h;
});
vi.mock('../../src/recording/live-tap', () => ({ liveOn: () => true, stopLiveTap: () => {}, startLiveTap: async (_c: unknown, _s: unknown, _st: unknown, sink: unknown) => { h.sink = sink; return null; } }));
vi.mock('../../src/data/audio-db', () => ({ AudioDB: { put: async () => {}, get: async () => undefined, del: async () => {}, delPrefix: async () => {} } }));

let n: any;
beforeEach(async () => {
  mem.clear(); mountApp(); setLocale('vi'); replaceState(blank()); state.settings.onboarded = true; state.settings.autoEnhance = false;
  privCfg().persistAsked = true; privCfg().cloudSpeech = 'never'; recCfg().countdown = false; h.sink = null; h.langs.length = 0;
  installMedia({ default: 0.05 }); await listMics();
  n = blankNote('Họp'); state.notes.unshift(n);
  await startCapture(n, await getMic());
});
afterEach(() => { speechStop(); if (rec.active) recStop('user', { silentReview: true }); setLocale('en'); });

it('whisper: đoạn sau khi đổi giao diện vẫn xin tiếng Việt', () => {
  expect(h.sink.lang()).toBe('vi'); changeUiLang('en'); expect(h.sink.lang()).toBe('vi');
});
it('#287: câu lặp thì gỡ khỏi ghi chú; ngôn ngữ app nhận ra được khoá vào ghi chú và lưu lại', () => {
  const echo = ['me', 'Câu lặp.', 1, 2], own = ['me', 'Câu thật.', 4, 5]; h.sink.onLine(echo); h.sink.onLine(own); h.sink.onDrop(echo); expect(n.transcript).toEqual([own]);
  state.settings.languageFollowsUi = false; state.settings.language = 'auto'; expect(h.sink.lang('them', 3)).toBe('auto'); h.sink.lock('them', 'en');
  expect(h.sink.lang('them', 3)).toBe('en'); expect(h.sink.lang('me', 3)).toBe('auto'); expect(trackLang(n, 'them')).toBe('en');
  expect([...mem.values()].join('')).toContain('"trackLang":{"them":[{"from":0,"lang":"en","auto":true}]}');
  // Ghi chú đã bị xoá: không đụng tới nữa
  state.notes.splice(0); h.sink.onDrop(own); h.sink.lock('me', 'vi'); expect(n.transcript).toEqual([own]); expect(n.trackLang.me).toBeUndefined();
});
it('#363 mặc định: sink hỏi ngôn ngữ của "Người khác" là chưa biết tới khi khoá; "Bạn" và bản một kênh theo ngôn ngữ app', () => {
  expect(state.settings.languageFollowsUi).toBe(true); expect([h.sink.lang('them', 3), h.sink.lang('me', 3), h.sink.lang()]).toEqual(['auto', 'vi', 'vi']);
  h.sink.lock('them', 'en'); expect([h.sink.lang('them', 3), h.sink.lang('me', 3)]).toEqual(['en', 'vi']); changeUiLang('en'); expect([h.sink.lang('them', 3), h.sink.lang('me', 3)]).toEqual(['en', 'vi']);
});
it('Web Speech: ghi tiếp sau khi đổi giao diện vẫn nghe tiếng Việt', () => {
  changeUiLang('en'); speechStart(n, false); expect(h.langs).toEqual(['vi-VN']);
});
