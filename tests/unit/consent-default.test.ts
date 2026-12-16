// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { consentShown, isDefaultConsent } from '../../src/config/defaults';
import { setLocale } from '../../src/i18n';

/* #281: câu xin phép ghi âm mặc định bỏ câu "File chỉ lưu trên máy mình". Người dùng còn giữ câu mặc định cũ (dữ liệu cũ lưu
   nguyên câu) thấy câu mới; câu người dùng tự sửa thì giữ nguyên. */

const OLD_VI = 'Mình xin phép ghi âm cuộc họp này để ghi chú cho chính xác. File chỉ lưu trên máy mình. Ai không đồng ý cứ báo nhé.';
const OLD_EN = "We'd like to record this meeting so our notes are accurate. The file stays on this computer. Let us know if you'd rather we didn't.";
const NEW_VI = 'Mình xin phép ghi âm cuộc họp này để ghi chú cho chính xác. Ai không đồng ý cứ báo nhé.';
const NEW_EN = "We'd like to record this meeting so our notes are accurate. Let us know if you'd rather we didn't.";

afterEach(() => setLocale('en'));

describe('câu xin phép ghi âm mặc định (#281)', () => {
  it('câu mặc định mới không còn nói file nằm trên máy', () => {
    setLocale('vi'); expect(consentShown('')).toBe(NEW_VI);
    setLocale('en'); expect(consentShown('')).toBe(NEW_EN);
  });
  it.each([['vi', OLD_VI], ['en', OLD_EN], ['vi', OLD_EN], ['en', OLD_VI]] as const)('giao diện %s, đã lưu câu mặc định cũ: coi là mặc định, hiện câu mới', (lang, saved) => {
    setLocale(lang);
    expect(isDefaultConsent(saved)).toBe(true);
    expect(isDefaultConsent(`  ${saved}\n`)).toBe(true);
    expect(consentShown(saved)).toBe(lang === 'vi' ? NEW_VI : NEW_EN);
  });
  it('câu người dùng tự sửa (kể cả gần giống câu cũ) giữ nguyên', () => {
    setLocale('vi');
    const own = OLD_VI.replace('Ai không đồng ý cứ báo nhé.', 'Ai không đồng ý thì nhắn mình.');
    expect(isDefaultConsent(own)).toBe(false);
    expect(consentShown(own)).toBe(own);
    expect(consentShown('Xin phép ghi âm nhé.')).toBe('Xin phép ghi âm nhé.');
  });
});
