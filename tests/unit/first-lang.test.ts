import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { meetingLang } from '../../src/ai/prompts';
import { changeUiLang } from '../../src/core/locale';
import { rec, replaceState, state } from '../../src/core/state';
import { noteLang } from '../../src/data/meeting-lang';
import { blankNote } from '../../src/data/query';
import { blank, fresh, load, STORE_KEY } from '../../src/data/store';
import { onChange } from '../../src/events/forms';
import { getLocale, setLocale, systemLocale, t } from '../../src/i18n';
import { beginRec, liveDone, recStop } from '../../src/recording/capture';
import { renderSettings } from '../../src/screens/settings';
import { speechLang } from '../../src/transcript/speech';
import { whisperForm } from '../../src/transcript/whisper';

/* #318: bản cài mới theo ngôn ngữ của máy (giao diện, ngôn ngữ cuộc họp, dữ liệu mẫu); dữ liệu đã có giữ thiết lập.
   Đổi ngôn ngữ giao diện thì ngôn ngữ cuộc họp đổi theo, trừ khi người dùng đã tự chọn hoặc dữ liệu cũ không biết đã chọn chưa. */

const machine = (l: string) => vi.spyOn(navigator, 'language', 'get').mockReturnValue(l);
beforeEach(() => { mem.clear(); setLocale('en'); });
afterEach(() => { vi.restoreAllMocks(); mem.clear(); setLocale('en'); });

describe('ngôn ngữ của máy', () => {
  for (const [l, want] of [['vi', 'vi'], ['vi-VN', 'vi'], ['VI-vn', 'vi'], ['en-US', 'en'], ['en-VN', 'en'], ['fr', 'en'], ['vie', 'en'], ['', 'en']]) {
    it(`"${l}" → ${want}`, () => { machine(l); expect(systemLocale()).toBe(want); });
  }
});

describe('mở app lần đầu', () => {
  it('máy tiếng Việt: giao diện, ngôn ngữ cuộc họp, dữ liệu mẫu, mẫu ghi chú đều tiếng Việt, đã lưu xuống kho', () => {
    machine('vi-VN');
    const s = load();
    setLocale('vi'); const want = fresh(); setLocale('en');
    expect(s.settings).toMatchObject({ uiLang: 'vi', language: 'vi', sampleLang: 'vi', name: want.settings.name });
    expect(s.notes.map(n => n.title)).toEqual(want.notes.map(n => n.title));
    expect(s.templates.map(x => x.name)).toEqual(want.templates.map(x => x.name));
    expect(JSON.parse(mem.get(STORE_KEY)!).settings).toMatchObject({ uiLang: 'vi', language: 'vi' });
  });
  it('máy tiếng Việt: chữ giao diện là tiếng Việt ngay sau load()', () => {
    machine('vi'); load();
    expect(getLocale()).toBe('vi'); expect(t('common.close')).toBe('Đóng');
  });
  for (const l of ['en-US', 'fr-FR']) it(`máy ${l}: English`, () => {
    machine(l);
    expect(load().settings).toMatchObject({ uiLang: 'en', language: 'en', sampleLang: 'en' });
    expect(getLocale()).toBe('en');
  });
});

describe('dữ liệu đã có trên máy tiếng Việt: giữ thiết lập', () => {
  const stored = (settings: object) => { mem.set(STORE_KEY, JSON.stringify({ ...blank(), settings })); machine('vi-VN'); return load().settings; };
  it('English vẫn là English', () => { expect(stored({ ...blank().settings, uiLang: 'en', language: 'en' })).toMatchObject({ uiLang: 'en', language: 'en' }); expect(getLocale()).toBe('en'); });
  it('cặp uiLang en, cuộc họp vi giữ nguyên', () => { expect(stored({ ...blank().settings, uiLang: 'en', language: 'vi' })).toMatchObject({ uiLang: 'en', language: 'vi' }); });
  it('dữ liệu cũ chưa có uiLang: English như trước', () => {
    const { uiLang: _u, languageFollowsUi: _f, ...old } = blank().settings;
    const s = stored({ ...old, language: 'auto' });
    expect(getLocale()).toBe('en'); expect(s.language).toBe('auto'); expect(s.languageFollowsUi).toBeUndefined();
  });
});

describe('đổi ngôn ngữ giao diện', () => {
  const pick = (value: string) => {
    const el = document.createElement('select'); el.id = 'lang-select'; el.dataset.action = 'setting-select'; el.dataset.key = 'language';
    el.innerHTML = '<option value="vi"></option><option value="en"></option><option value="auto"></option>'; el.value = value;
    onChange({ target: el });
  };
  beforeEach(() => { mountApp(); replaceState(blank()); state.settings.onboarded = true; });

  it('chưa tự chọn ngôn ngữ cuộc họp: đổi theo, cả hai chiều', () => {
    changeUiLang('vi'); expect(state.settings).toMatchObject({ uiLang: 'vi', language: 'vi' });
    changeUiLang('en'); expect(state.settings).toMatchObject({ uiLang: 'en', language: 'en' });
  });
  it('lúc onboarding cũng đổi theo', () => {
    state.settings.onboarded = false; changeUiLang('vi'); expect(state.settings.language).toBe('vi');
  });
  for (const l of ['en', 'vi', 'auto']) it(`đã tự chọn "${l}": giữ, kể cả sau khi mở lại app`, () => {
    pick(l);
    changeUiLang('vi'); expect(state.settings.language).toBe(l);
    replaceState(load()); changeUiLang('en');
    expect(state.settings).toMatchObject({ uiLang: 'en', language: l });
  });
  it('dữ liệu cũ không biết đã tự chọn hay chưa: giữ', () => {
    delete state.settings.languageFollowsUi; state.settings.language = 'en';
    changeUiLang('vi'); expect(state.settings).toMatchObject({ uiLang: 'vi', language: 'en' });
  });
  it('câu ở ô Ngôn ngữ chỉ nói ngôn ngữ cuộc họp đổi theo khi điều đó còn đúng', () => {
    const text = 'The meeting language changes too';
    expect(renderSettings()).toContain(text); pick('auto'); expect(renderSettings()).not.toContain(text);
  });

  describe('đổi lúc đang ghi: bản đang ghi giữ ngôn ngữ của nó', () => {
    const sent = (n: any) => whisperForm(new Blob(['x']), noteLang(n)).get('language');
    let n: any;
    beforeEach(() => {
      setLocale('vi'); replaceState(blank()); state.settings.onboarded = true; state.settings.autoEnhance = false;
      n = blankNote('Họp'); state.notes.unshift(n);
      beginRec(n, 'sample');
    });
    afterEach(() => { if (rec.active) recStop('user', { silentReview: true }); });

    it('các đoạn sau vẫn gửi vi, cả khi dừng ghi hay mở lại app; bản ghi mới gửi en', () => {
      changeUiLang('en');
      expect(getLocale()).toBe('en'); expect(state.settings.language).toBe('en'); expect(sent(n)).toBe('vi');
      recStop('user', { silentReview: true }); expect(sent(n)).toBe('vi');
      replaceState(load()); expect(sent(state.notes.find(x => x.id === n.id))).toBe('vi');
      const next = blankNote('Mới'); state.notes.unshift(next); beginRec(next, 'sample');
      expect(sent(next)).toBe('en'); expect(sent(state.notes.find(x => x.id === n.id))).toBe('vi');
    });
    it('Web Speech của trình duyệt bật lại sau khi tạm dừng: vẫn vi-VN', () => {
      changeUiLang('en'); expect(speechLang(n)).toBe('vi-VN'); expect(speechLang()).toBe('en-US');
    });
    it('lời thoại quá ngắn để đoán: tóm tắt theo ngôn ngữ lúc ghi', () => {
      changeUiLang('en'); expect(meetingLang({ transcript: [], raw: '', recLang: n.recLang })).toBe('vi');
    });
    it('lời thoại trực tiếp ghi xong: ghi chú ghi nhận tiếng Việt', async () => {
      changeUiLang('en'); recStop('user', { silentReview: true });
      n.tsource = 'whisper-pending'; n.transcript = [['me', 'Chào cả nhóm', 0]];
      await liveDone(n, Promise.resolve({ ok: true, lines: 1 }));
      expect(n.whisper).toMatchObject({ lang: 'vi', live: true });
    });
    it('tự chọn ngôn ngữ cuộc họp trong lúc ghi: lựa chọn thắng', () => {
      changeUiLang('en'); pick('en'); expect(sent(n)).toBe('en'); pick('auto'); expect(sent(n)).toBe('auto');
    });
    it('ghi chú cũ chưa có recLang: theo Cài đặt', () => {
      delete n.recLang; changeUiLang('en'); expect(sent(n)).toBe('en');
    });
    it('câu ở ô Ngôn ngữ nói bản đang ghi vẫn dùng tiếng Việt, hết ghi thì thôi', () => {
      const text = 'The current recording is still transcribed in Vietnamese.';
      expect(renderSettings()).toContain('Ngôn ngữ cuộc họp cũng đổi theo');
      changeUiLang('en'); expect(renderSettings()).toContain(text); expect(renderSettings()).not.toContain('The meeting language changes too');
      changeUiLang('vi'); expect(renderSettings()).toContain('Ngôn ngữ cuộc họp cũng đổi theo');
      changeUiLang('en'); recStop('user', { silentReview: true });
      expect(renderSettings()).not.toContain(text); expect(renderSettings()).toContain('The meeting language changes too');
    });
  });
  it('giá trị lạ: không đổi gì', () => {
    changeUiLang('fr'); expect(state.settings).toMatchObject({ uiLang: 'en', language: 'en' });
  });
});
