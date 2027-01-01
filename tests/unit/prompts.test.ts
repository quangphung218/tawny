// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { effectivePrompt, guessLang, isDefaultPrompt, meetingLang, outputRule } from '../../src/ai/prompts';
import { state } from '../../src/core/state';
import { setLocale, tIn } from '../../src/i18n';

/* Prompt theo ngôn ngữ cuộc họp, không theo ngôn ngữ giao diện (plan-review 🔴): prompt mặc định đã lưu ở dữ liệu cũ
   là câu tiếng Việt; họp tiếng Anh vẫn phải nhận yêu cầu viết tiếng Anh, còn prompt tự viết giữ nguyên chữ. */

const LEGACY_VI = 'Bạn là trợ lý ghi chú cuộc họp. Dựa trên ghi chú tay và lời thoại, viết bằng tiếng Việt: tổng quan 3 câu, các điểm chính, quyết định, việc cần làm kèm hạn chót, câu hỏi còn mở. Ngắn gọn, không bịa thông tin.';
const EN_LINES: [string, string][] = [['me', 'We agreed to ship the export feature next Tuesday after the review.'], ['minh', 'I will write the release notes and send them to the team tomorrow.']];
const VI_LINES: [string, string][] = [['me', 'Chúng ta thống nhất phát hành tính năng xuất file vào thứ Ba tuần sau.'], ['minh', 'Mình sẽ viết ghi chú phát hành và gửi cả nhóm vào ngày mai.']];
const CUSTOM = 'Summarise like a pirate.';

afterEach(() => { setLocale('en'); state.settings.language = 'vi'; });

describe('guessLang', () => {
  it('đủ chữ thì đoán theo tỉ lệ chữ có dấu, ít chữ thì null', () => {
    expect(guessLang(EN_LINES.map(l => l[1]).join(' '))).toBe('en');
    expect(guessLang(VI_LINES.map(l => l[1]).join(' '))).toBe('vi');
    expect(guessLang('ok')).toBeNull();
  });
});

describe('meetingLang × uiLang × language × prompt đã lưu', () => {
  const cases: { lines: [string, string][]; lang: 'en' | 'vi' }[] = [{ lines: EN_LINES, lang: 'en' }, { lines: VI_LINES, lang: 'vi' }];
  for (const ui of ['en', 'vi'] as const) for (const setting of ['vi', 'en', 'auto']) for (const c of cases) for (const stored of [LEGACY_VI, tIn('en', 'prompts.default'), '', CUSTOM]) {
    it(`ui=${ui} language=${setting} lời thoại ${c.lang} prompt=${stored === CUSTOM ? 'tự viết' : stored ? stored.slice(0, 12) : 'trống'}`, () => {
      setLocale(ui); state.settings.language = setting;
      const l = meetingLang({ transcript: c.lines, raw: '' });
      expect(l).toBe(c.lang);
      const sys = `${effectivePrompt(stored, l)}\n${outputRule(l)}`;
      if (stored === CUSTOM) expect(sys.startsWith(CUSTOM)).toBe(true);
      else expect(sys.startsWith(tIn(c.lang, 'prompts.default'))).toBe(true);
      expect(sys.endsWith(tIn(c.lang, 'prompts.outputLang'))).toBe(true);
    });
  }
  it('ngôn ngữ whisper đã nhận ra thắng phần đoán', () => {
    expect(meetingLang({ transcript: VI_LINES, raw: '', whisper: { lang: 'en' } })).toBe('en');
  });
  it('whisper.cpp thật trả tên đầy đủ ("vietnamese" như fixture whisper-verbose-ke-hoach.json): vẫn nhận ra', () => {
    state.settings.language = 'en'; setLocale('en');
    expect(meetingLang({ transcript: [], raw: '', whisper: { lang: 'vietnamese' } })).toBe('vi');
    expect(meetingLang({ transcript: [], raw: '', whisper: { lang: 'English' } })).toBe('en');
  });
  it('chưa có lời thoại: theo Ngôn ngữ cuộc họp, auto thì theo giao diện', () => {
    state.settings.language = 'en'; setLocale('vi');
    expect(meetingLang({ transcript: [], raw: '' })).toBe('en');
    state.settings.language = 'auto';
    expect(meetingLang({ transcript: [], raw: '' })).toBe('vi');
  });
  it('isDefaultPrompt: trống, mặc định cũ, mặc định mới là mặc định; tự viết thì không', () => {
    expect(isDefaultPrompt('')).toBe(true);
    expect(isDefaultPrompt(LEGACY_VI)).toBe(true);
    expect(isDefaultPrompt(` ${tIn('en', 'prompts.default')} `)).toBe(true);
    expect(isDefaultPrompt(CUSTOM)).toBe(false);
  });
});

describe('quyết định ngắn cho dòng kết quả ở Trang chủ (#352)', () => {
  it.each([['en', /quyet_dinh as one short sentence.*15 words at most.*keep every number, name and date.*Split.*drop none/], ['vi', /quyet_dinh thành một câu ngắn.*tối đa 15 từ.*giữ đủ con số, tên và ngày.*tách thành nhiều mục, không bỏ ý nào/]] as const)('%s: xin câu ngắn, không bỏ ý; khuôn JSON giữ nguyên', (lang, rule) => {
    expect(tIn(lang, 'prompts.timeRule')).toMatch(rule);
    const shape = JSON.parse(tIn(lang, 'prompts.schema')); expect(Object.keys(shape)).toEqual(['tong_quan', 'diem_chinh', 'quyet_dinh', 'viec_can_lam', 'cau_hoi', 'thu_muc']); expect(shape.quyet_dinh).toEqual(['...']);
  });
});
