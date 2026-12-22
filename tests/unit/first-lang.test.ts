import { mem, mountApp } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeUiLang, followUiLang } from '../../src/core/locale';
import { rec, replaceState, state } from '../../src/core/state';
import { blankNote } from '../../src/data/query';
import { blank, fresh, load, STORE_KEY } from '../../src/data/store';
import { onChange } from '../../src/events/forms';
import { getLocale, setLocale, systemLocale, t } from '../../src/i18n';
import { recStop } from '../../src/recording/capture';
import { renderSettings } from '../../src/screens/settings';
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
    const sent = () => whisperForm(new Blob(['x'])).get('language');
    let n: any;
    beforeEach(() => {
      setLocale('vi'); replaceState(blank()); state.settings.onboarded = true; state.settings.autoEnhance = false;
      n = blankNote('Họp'); state.notes.unshift(n);
      Object.assign(rec, { active: true, noteId: n.id, mode: 'sample' });
    });
    afterEach(() => { Object.assign(rec, { active: false, noteId: null, mode: null }); });

    it('các đoạn sau vẫn gửi vi; dừng ghi thì đổi sang en', () => {
      changeUiLang('en');
      expect(getLocale()).toBe('en'); expect(sent()).toBe('vi');
      recStop({ silentReview: true });
      expect(state.settings.language).toBe('en'); expect(state.settings.languageHeld).toBeUndefined();
    });
    it('dừng mà còn chờ chép lời: giữ vi tới khi có lời thoại, kể cả khi mở lại app', () => {
      n.tsource = 'whisper-pending'; changeUiLang('en'); recStop({ silentReview: true });
      expect(sent()).toBe('vi');
      replaceState(load()); followUiLang(); expect(sent()).toBe('vi');
      state.notes.find(x => x.id === n.id)!.tsource = 'whisper-local'; followUiLang();
      expect(sent()).toBe('en');
    });
    it('lần lưu trong lúc đang ghi không làm đổi sớm', () => {
      changeUiLang('en'); followUiLang(); expect(sent()).toBe('vi');
    });
    it('đã dừng, còn chờ chép lời, đổi giao diện thêm lần nữa: vẫn giữ', () => {
      n.tsource = 'whisper-pending'; changeUiLang('en'); recStop({ silentReview: true });
      changeUiLang('vi'); changeUiLang('en'); expect(sent()).toBe('vi');
    });
    it('còn chờ chép lời mà bắt đầu bản ghi mới: bản mới theo ngôn ngữ mới', () => {
      n.tsource = 'whisper-pending'; changeUiLang('en'); recStop({ silentReview: true });
      followUiLang({ newRecording: true }); expect(sent()).toBe('en');
    });
    it('đổi qua rồi đổi lại trong lúc ghi: vẫn vi', () => {
      changeUiLang('en'); changeUiLang('vi'); recStop({ silentReview: true }); expect(state.settings).toMatchObject({ uiLang: 'vi', language: 'vi' });
    });
    it('tự chọn trong lúc còn hoãn: lựa chọn thắng', () => {
      changeUiLang('en'); pick('auto'); recStop({ silentReview: true }); expect(state.settings.language).toBe('auto');
    });
    it('xoá ghi chú còn hoãn: đổi theo giao diện', () => {
      n.tsource = 'whisper-pending'; changeUiLang('en'); recStop({ silentReview: true });
      state.notes = []; followUiLang(); expect(state.settings.language).toBe('en');
    });
  });
  it('giá trị lạ: không đổi gì', () => {
    changeUiLang('fr'); expect(state.settings).toMatchObject({ uiLang: 'en', language: 'en' });
  });
});
