import { mem, mountApp, toasts } from './helpers/env';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replaceState, state } from '../../src/core/state';
import { AVATAR_MAX_BYTES, AvatarError, fitSize, getAvatar, isAvatarData, removeAvatar, resizeAvatar, saveAvatar, validateAvatarFile } from '../../src/data/avatar';
import { DATA_VERSION, migrate } from '../../src/data/migrate';
import { PEOPLE } from '../../src/data/sample';
import { fresh, STORE_KEY } from '../../src/data/store';
import { avatarCancel, avatarPick, avatarRemove, avatarSave, renderSettings } from '../../src/screens/settings';
import { renderSidebar } from '../../src/shell';
import { avatar } from '../../src/shell/widgets';

// Ảnh đại diện (data/avatar.ts): kiểm file, thu nhỏ bằng canvas, lưu/xoá trong settings.avatar, hiện ở thanh bên.
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const WEBP = 'data:image/webp;base64,UklGRg==';
const file = (type: string, size: number) => ({ type, size });
const el = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild as HTMLElement; };
const stored = () => JSON.parse(mem.get(STORE_KEY)!).settings.avatar;

/** Giả createImageBitmap + canvas (jsdom không vẽ được): ghi lại kích thước canvas lúc vẽ */
function fakeCanvas(img: { width: number; height: number }, webp = true) {
  const sizes: { w: number; h: number }[] = [];
  const close = vi.fn();
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ ...img, close })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const c = this;
    return { drawImage: () => { sizes.push({ w: c.width, h: c.height }); }, imageSmoothingQuality: 'low' } as any;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((t?: string) => (t === 'image/webp' && webp ? WEBP : PNG));
  return { sizes, close };
}

beforeEach(() => { mem.clear(); mountApp(); replaceState(fresh()); });
// Không dùng vi.unstubAllGlobals(): nó gỡ luôn localStorage giả của helpers/env làm save() không ghi được
const realGlobals = { createImageBitmap: globalThis.createImageBitmap, fetch: globalThis.fetch };
afterEach(() => { vi.restoreAllMocks(); Object.assign(globalThis, realGlobals); });

describe('validateAvatarFile', () => {
  it.each(['image/png', 'image/jpeg', 'image/webp'])('nhận %s', t => {
    expect(() => validateAvatarFile(file(t, 1000))).not.toThrow();
  });

  it.each([
    [null, 'Bạn chưa chọn ảnh.'],
    [file('image/gif', 1000), 'Chỉ dùng được ảnh PNG, JPG hoặc WebP.'],
    [file('image/svg+xml', 1000), 'Chỉ dùng được ảnh PNG, JPG hoặc WebP.'],
    [file('', 1000), 'Chỉ dùng được ảnh PNG, JPG hoặc WebP.'],
    [file('image/png', 0), 'File ảnh trống, hãy chọn ảnh khác.'],
    [file('image/png', AVATAR_MAX_BYTES + 1), 'Ảnh lớn hơn 5 MB, hãy chọn ảnh nhỏ hơn.'],
  ])('từ chối %j với lỗi tiếng Việt', (f, msg) => {
    expect(() => validateAvatarFile(f)).toThrow(AvatarError);
    expect(() => validateAvatarFile(f)).toThrow(msg);
  });

  it('đúng 5 MB vẫn nhận', () => { expect(() => validateAvatarFile(file('image/jpeg', AVATAR_MAX_BYTES))).not.toThrow(); });
});

describe('isAvatarData', () => {
  it('chỉ nhận data URL ảnh png/jpeg/webp base64', () => {
    expect(isAvatarData(PNG)).toBe(true);
    expect(isAvatarData('data:image/jpeg;base64,/9j/4A==')).toBe(true);
    for (const v of ['', 'https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,ab" onerror="x', 'javascript:alert(1)', 42, null, undefined])
      expect(isAvatarData(v), String(v)).toBe(false);
  });

  it('quá dài coi như hỏng', () => { expect(isAvatarData('data:image/png;base64,' + 'A'.repeat(500 * 1024))).toBe(false); });
});

describe('fitSize / resizeAvatar', () => {
  it('thu về cạnh dài ≤256 giữ tỉ lệ, ảnh nhỏ giữ nguyên', () => {
    expect(fitSize(1024, 512)).toEqual({ w: 256, h: 128 });
    expect(fitSize(300, 1200)).toEqual({ w: 64, h: 256 });
    expect(fitSize(100, 80)).toEqual({ w: 100, h: 80 });
    expect(fitSize(5000, 1)).toEqual({ w: 256, h: 1 });
  });

  it('vẽ canvas ≤256px, ra data URL webp và giải phóng ảnh', async () => {
    const c = fakeCanvas({ width: 2000, height: 1000 });
    await expect(resizeAvatar(new Blob(['x']))).resolves.toBe(WEBP);
    expect(c.sizes).toEqual([{ w: 256, h: 128 }]);
    expect(c.close).toHaveBeenCalled();
  });

  it('trình duyệt không mã hoá được webp thì dùng png', async () => {
    fakeCanvas({ width: 50, height: 50 }, false);
    await expect(resizeAvatar(new Blob(['x']))).resolves.toBe(PNG);
  });

  it('ảnh không đọc được báo lỗi tiếng Việt', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('bad'); }));
    await expect(resizeAvatar(new Blob(['x']))).rejects.toThrow('Không đọc được ảnh này, hãy chọn ảnh khác.');
  });
});

describe('lưu / xoá', () => {
  it('chưa có ảnh thì rỗng', () => { expect(getAvatar()).toBe(''); });

  it('lưu vào settings.avatar và localStorage, xoá thì về rỗng', () => {
    saveAvatar(PNG);
    expect(getAvatar()).toBe(PNG);
    expect(stored()).toBe(PNG);
    removeAvatar();
    expect(getAvatar()).toBe('');
    expect(stored()).toBe('');
  });

  it('không lưu chuỗi lạ', () => {
    expect(() => saveAvatar('https://evil.example/x.png')).toThrow(AvatarError);
    expect(state.settings.avatar).toBe('');
  });

  it('giá trị hỏng trong settings không gắn vào <img>', () => {
    state.settings.avatar = 'x" onerror="alert(1)';
    expect(getAvatar()).toBe('');
    expect(el(avatar('me')).querySelector('img')).toBeNull();
  });

  it('không gọi mạng', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    fakeCanvas({ width: 400, height: 400 });
    saveAvatar(await resizeAvatar(new Blob(['x']))); removeAvatar();
    expect(f).not.toHaveBeenCalled();
  });
});

describe('avatar ở thanh bên', () => {
  it('chưa có ảnh hiện chữ viết tắt, có ảnh hiện <img>', () => {
    state.settings.name = 'Quang Phùng';
    expect(el(avatar('me')).textContent).toBe('QP');
    saveAvatar(PNG);
    const a = el(avatar('me'));
    expect(a.querySelector('img')!.getAttribute('src')).toBe(PNG);
    expect(a.getAttribute('aria-label')).toBe('Quang Phùng');
  });

  it('người khác không dùng ảnh của mình', () => {
    saveAvatar(PNG);
    const other = Object.keys(PEOPLE).find(k => k !== 'me')!;
    expect(el(avatar(other)).querySelector('img')).toBeNull();
  });
});

describe('Cài đặt › Tài khoản', () => {
  const mount = () => { renderSidebar(); document.querySelector('#view')!.innerHTML = renderSettings(); };
  const row = () => document.querySelector('#avatar-row')!;
  const chipImg = () => document.querySelector('#sidebar .user-chip img');
  const pick = (f: File) => { const i = document.querySelector('#avatar-file') as HTMLInputElement; Object.defineProperty(i, 'files', { value: [f], configurable: true }); return avatarPick(i); };

  it('chọn ảnh → xem trước, Lưu → ghi lại và hiện ở thanh bên, Xoá → về chữ viết tắt', async () => {
    mount(); fakeCanvas({ width: 800, height: 600 });
    expect(row().querySelector('img')).toBeNull();
    expect(row().querySelector('[data-action="avatar-remove"]')).toBeNull();
    await pick(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(row().querySelector('#avatar-preview img')!.getAttribute('src')).toBe(WEBP);
    expect(getAvatar()).toBe('');
    avatarSave();
    expect(stored()).toBe(WEBP);
    expect(chipImg()!.getAttribute('src')).toBe(WEBP);
    expect(row().querySelector('[data-action="avatar-remove"]')).not.toBeNull();
    avatarRemove();
    expect(stored()).toBe('');
    expect(chipImg()).toBeNull();
  });

  it('Huỷ bỏ ảnh xem trước, không lưu', async () => {
    mount(); fakeCanvas({ width: 80, height: 80 });
    await pick(new File(['x'], 'a.png', { type: 'image/png' }));
    avatarCancel();
    expect(row().querySelector('img')).toBeNull();
    expect(getAvatar()).toBe('');
  });

  it('file sai loại báo toast tiếng Việt, không đổi ảnh', async () => {
    mount();
    await pick(new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(toasts().join(' ')).toContain('Chỉ dùng được ảnh PNG, JPG hoặc WebP.');
    expect(row().querySelector('img')).toBeNull();
  });
});

describe('migrate v6 → v7: settings.avatar', () => {
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  const v6 = (av?: unknown) => { const s: any = migrate(clone(fresh())); s.schemaVersion = 6; if (av === undefined) delete s.settings.avatar; else s.settings.avatar = av; return s; };

  it('dữ liệu cũ chưa có field thì thêm rỗng, phần khác giữ nguyên', () => {
    const before = v6();
    const s = migrate(clone(before));
    expect(s.schemaVersion).toBe(DATA_VERSION);
    expect(s.settings.avatar).toBe('');
    const { avatar: _a, ...rest } = s.settings;
    expect(rest).toEqual(before.settings);
    expect(s.notes).toEqual(before.notes);
  });

  it('ảnh hợp lệ giữ nguyên', () => { expect(migrate(v6(PNG)).settings.avatar).toBe(PNG); });

  it.each([42, null, 'https://x.example/a.png', 'data:image/svg+xml;base64,AA==', { a: 1 }])('giá trị hỏng %j về rỗng', v => {
    expect(migrate(v6(v)).settings.avatar).toBe('');
  });

  it('thiếu settings thì không lỗi', () => {
    const s: any = v6(); delete s.settings;
    expect(() => migrate(s)).not.toThrow();
  });
});
