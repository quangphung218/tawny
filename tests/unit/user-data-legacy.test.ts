import path from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGACY_USER_DATA, legacyUserData } from '../../electron/window-life';

/* Đổi tên Cú Nốt → Tawny: lần đầu mở Tawny trên máy có dữ liệu cũ thì dùng thẳng thư mục cũ (không chép).
   fs giả: exists chỉ trả true cho các thư mục trong tập cho trước. */
const OS = {
  darwin: { appData: '/Users/a/Library/Application Support', p: path.posix },
  linux: { appData: '/home/a/.config', p: path.posix },
  win32: { appData: 'C:\\Users\\a\\AppData\\Roaming', p: path.win32 },
} as const;
const fakeFs = (dirs: string[]) => (d: string) => dirs.includes(d);

describe.each(Object.entries(OS))('legacyUserData trên %s', (platform, { appData, p }) => {
  const current = p.join(appData, 'Tawny');
  const hoot = p.join(appData, 'hootnote');
  const cunot = p.join(appData, 'CuNot');
  const pick = (dirs: string[]) => legacyUserData({ platform: platform as NodeJS.Platform, appData, current, exists: fakeFs(dirs) });

  it('chỉ có thư mục cũ "hootnote" (tên Electron dùng cho bản Cú Nốt): dùng thư mục cũ', () => {
    expect(pick([hoot])).toBe(hoot);
  });
  it('chỉ có thư mục cũ "CuNot": dùng thư mục cũ', () => {
    expect(pick([cunot])).toBe(cunot);
  });
  it('có cả hai thư mục cũ: ưu tiên "hootnote"', () => {
    expect(pick([cunot, hoot])).toBe(hoot);
  });
  it('thư mục mới đã có: giữ thư mục mới, không trộn với thư mục cũ', () => {
    expect(pick([current, hoot, cunot])).toBeNull();
    expect(pick([current])).toBeNull();
  });
  it('cài mới (không có thư mục nào): dùng thư mục mới', () => {
    expect(pick([])).toBeNull();
  });
  it('chỉ đọc exists, không ghi gì', () => {
    const seen: string[] = [];
    legacyUserData({ platform: platform as NodeJS.Platform, appData, current, exists: d => { seen.push(d); return d === hoot; } });
    expect(seen).toEqual([current, hoot]);
  });
});

describe('legacyUserData: hoa thường', () => {
  it('thư mục mới trùng tên cũ khi bỏ qua hoa thường thì không coi là thư mục cũ', () => {
    // Giả sử productName quay lại "Hootnote": macOS, Windows coi "hootnote" và "Hootnote" là một thư mục
    const appData = '/Users/a/Library/Application Support';
    const current = path.posix.join(appData, 'Hootnote');
    expect(legacyUserData({ platform: 'darwin', appData, current, exists: d => d === path.posix.join(appData, 'hootnote') })).toBeNull();
  });
});

describe('main.ts gọi legacyUserData đúng chỗ', () => {
  const main = readFileSync(path.resolve(import.meta.dirname, '../../electron/main.ts'), 'utf8');
  it('trước claimSingleInstance (khoá một instance theo userData), sau CU_NOT_USER_DATA của test', () => {
    const env = main.indexOf("if (USER_DATA) app.setPath('userData', USER_DATA);");
    const legacy = main.indexOf('legacyUserData({');
    const lock = main.indexOf('claimSingleInstance(app');
    expect(env).toBeGreaterThan(0);
    expect(legacy).toBeGreaterThan(env);
    expect(lock).toBeGreaterThan(legacy);
    expect(main).toMatch(/if \(legacy\) app\.setPath\('userData', legacy\);/);
  });
  it('tên cũ đúng thứ tự ưu tiên', () => {
    expect(LEGACY_USER_DATA).toEqual(['hootnote', 'CuNot']);
  });
});
