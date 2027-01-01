// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* Ngôn ngữ của tiến trình chính (electron/i18n.ts): đọc và ghi userData/ui-locale.json, bỏ giá trị lạ,
   báo các nơi đăng ký (main.ts: refreshTray, refreshPopup, setupMenu) khi đổi. Mỗi test nạp lại module như một lần mở app. */

let userData = '';
let getPath: () => string;
// Ngôn ngữ của máy theo app.getLocale(): rỗng khi app chưa ready
let system = 'en-US';
vi.mock('electron', () => ({ app: { getPath: () => getPath(), getLocale: () => system } }));
const file = () => path.join(userData, 'ui-locale.json');
const open = async () => { vi.resetModules(); return import('../../electron/i18n'); };

beforeEach(() => { userData = mkdtempSync(path.join(tmpdir(), 'tawny-locale-')); getPath = () => userData; system = 'en-US'; });
afterEach(() => { rmSync(userData, { recursive: true, force: true }); });

describe('đọc ui-locale.json lúc mở app', () => {
  it('chưa có file: English', async () => {
    const m = await open();
    expect(m.getMainLocale()).toBe('en');
    expect(m.t('tray.start')).toBe('Start recording');
  });
  // #318: lần mở đầu, menu và hộp thoại theo ngôn ngữ của máy, không chờ renderer báo
  for (const [l, want] of [['vi', 'Bắt đầu ghi'], ['vi-VN', 'Bắt đầu ghi'], ['en-VN', 'Start recording'], ['fr', 'Start recording']]) {
    it(`chưa có file, máy "${l}": ${want}`, async () => { system = l; expect((await open()).t('tray.start')).toBe(want); });
  }
  it("máy tiếng Việt, file ghi 'en' (đã chọn English): English", async () => {
    system = 'vi'; writeFileSync(file(), JSON.stringify({ locale: 'en' }));
    expect((await open()).getMainLocale()).toBe('en');
  });
  it('dữ liệu cũ bằng English trên máy tiếng Việt, chưa có file: renderer báo en thì đổi, ghi file, báo nơi đăng ký', async () => {
    system = 'vi'; const m = await open(); const heard: string[] = []; m.onMainLocaleChange(l => { heard.push(l); });
    expect(m.setMainLocale('en')).toBe(true);
    expect(heard).toEqual(['en']); expect(m.t('tray.start')).toBe('Start recording');
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ locale: 'en' });
  });
  it('hỏi trước khi app ready (getLocale rỗng): không nhớ English, sau ready theo máy', async () => {
    system = ''; const m = await open(); expect(m.getMainLocale()).toBe('en');
    system = 'vi'; expect(m.getMainLocale()).toBe('vi');
  });
  it("file ghi 'vi': Tiếng Việt ngay từ chuỗi đầu tiên", async () => {
    writeFileSync(file(), JSON.stringify({ locale: 'vi' }));
    const m = await open();
    expect(m.getMainLocale()).toBe('vi');
    expect(m.t('tray.start')).toBe('Bắt đầu ghi');
    expect(m.t('closeRec.message')).not.toBe('Tawny is recording');
  });
  for (const [name, body] of [['ngôn ngữ lạ', '{"locale":"fr"}'], ['JSON hỏng', '{"locale":'], ['không phải object', '"vi"'], ['thiếu locale', '{}'], ['locale viết hoa', '{"locale":"VI"}']]) {
    it(`${name}: English, không lỗi`, async () => {
      writeFileSync(file(), body);
      const m = await open();
      expect(m.getMainLocale()).toBe('en');
      expect(m.t('tray.start')).toBe('Start recording');
    });
  }
  it('không lấy được thư mục userData: English, đổi ngôn ngữ vẫn chạy trong bộ nhớ và báo listener', async () => {
    getPath = () => { throw new Error('no app'); };
    const m = await open();
    const seen: string[] = [];
    m.onMainLocaleChange(l => seen.push(l));
    expect(m.getMainLocale()).toBe('en');
    expect(m.setMainLocale('vi')).toBe(true);
    expect(m.t('tray.start')).toBe('Bắt đầu ghi');
    expect(seen).toEqual(['vi']);
  });
});

describe('setMainLocale', () => {
  it("đổi sang 'vi': ghi file, báo listener một lần, lần mở sau đọc lại đúng", async () => {
    const m = await open();
    const fn = vi.fn();
    m.onMainLocaleChange(fn);
    expect(m.setMainLocale('vi')).toBe(true);
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ locale: 'vi' });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('vi');
    expect(m.t('tray.idle')).toBe('Không ghi');
    const again = await open();
    expect(again.getMainLocale()).toBe('vi');
  });
  it('cùng giá trị đang dùng: không báo listener, trả false', async () => {
    writeFileSync(file(), JSON.stringify({ locale: 'vi' }));
    const m = await open();
    const fn = vi.fn();
    m.onMainLocaleChange(fn);
    expect(m.setMainLocale('vi')).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });
  it('giá trị đã có trong file: không ghi lại file (renderer báo mỗi lần mở app)', async () => {
    const body = '{"locale":"vi","written":"before"}';
    writeFileSync(file(), body);
    const m = await open();
    m.setMainLocale('vi');
    m.setMainLocale('vi');
    expect(readFileSync(file(), 'utf8')).toBe(body);
  });
  it("renderer báo 'en' lúc khởi động khi file đang 'vi': ghi lại 'en' và báo listener", async () => {
    writeFileSync(file(), JSON.stringify({ locale: 'vi' }));
    const m = await open();
    const fn = vi.fn();
    m.onMainLocaleChange(fn);
    expect(m.setMainLocale('en')).toBe(true);
    expect(fn).toHaveBeenCalledWith('en');
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ locale: 'en' });
  });
  it("renderer báo 'en' khi chưa có file: không đổi gì để báo, nhưng ghi file để lần mở sau khỏi đoán", async () => {
    const m = await open();
    const fn = vi.fn();
    m.onMainLocaleChange(fn);
    expect(m.setMainLocale('en')).toBe(false);
    expect(fn).not.toHaveBeenCalled();
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ locale: 'en' });
  });
  for (const bad of ['fr', 'VI', '', null, undefined, 1, { locale: 'vi' }, ['vi']]) {
    it(`giá trị lạ ${JSON.stringify(bad)}: bỏ qua, không ghi file, không báo`, async () => {
      const m = await open();
      const fn = vi.fn();
      m.onMainLocaleChange(fn);
      expect(m.setMainLocale(bad)).toBe(false);
      expect(m.getMainLocale()).toBe('en');
      expect(existsSync(file())).toBe(false);
      expect(fn).not.toHaveBeenCalled();
    });
  }
  it('không ghi được file (thư mục userData đã bị xoá): vẫn đổi trong bộ nhớ, báo listener, không ném lỗi', async () => {
    const m = await open();
    rmSync(userData, { recursive: true, force: true });
    const fn = vi.fn();
    m.onMainLocaleChange(fn);
    expect(m.setMainLocale('vi')).toBe(true);
    expect(fn).toHaveBeenCalledWith('vi');
    expect(m.t('tray.start')).toBe('Bắt đầu ghi');
  });
  it('huỷ đăng ký thì không còn được báo', async () => {
    const m = await open();
    const fn = vi.fn();
    const off = m.onMainLocaleChange(fn);
    off();
    m.setMainLocale('vi');
    expect(fn).not.toHaveBeenCalled();
  });
  it('đổi qua lại: mỗi lần đổi báo đúng một lần, file theo giá trị cuối', async () => {
    const m = await open();
    const seen: string[] = [];
    m.onMainLocaleChange(l => seen.push(l));
    for (const l of ['vi', 'vi', 'en', 'en', 'vi']) m.setMainLocale(l);
    expect(seen).toEqual(['vi', 'en', 'vi']);
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ locale: 'vi' });
  });
});

describe('t()', () => {
  it('thay {name} bằng tham số, giữ nguyên chỗ không có tham số', async () => {
    writeFileSync(file(), JSON.stringify({ locale: 'vi' }));
    const m = await open();
    expect(m.t('tray.recording', { title: 'Họp quý' })).toBe('Đang ghi: Họp quý');
    expect(m.t('tray.recording')).toBe('Đang ghi: {title}');
    expect(m.t('tray.recording', { other: 1 })).toBe('Đang ghi: {title}');
  });
});
