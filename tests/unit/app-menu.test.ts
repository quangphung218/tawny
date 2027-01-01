// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { MenuItemConstructorOptions } from 'electron';

/* Menu ứng dụng và menu chuột phải (electron/app-menu.ts, #90, #73): hàm thuần, không cần Electron. */

vi.mock('electron', () => ({ app: {} }));
const { appMenuTemplate, contextMenuTemplate, isMenuAction, MENU_ACTIONS } = await import('../../electron/app-menu');
const { en } = await import('../../electron/i18n/en');
const { vi: viDict } = await import('../../electron/i18n/vi');

type Dict = Record<string, string>;
const tOf = (d: Dict) => (k: string, p?: Record<string, string | number>) => d[k].replace(/\{(\w+)\}/g, (m, x) => (p && x in p ? String(p[x]) : m));
const IDLE = { active: false, paused: false };
function build(d: Dict, o: Partial<Parameters<typeof appMenuTemplate>[0]> = {}) {
  const run = vi.fn();
  const tpl = appMenuTemplate({ mac: true, dev: false, rec: IDLE, note: true, t: tOf(d) as any, run, openGuide: vi.fn(), ...o });
  return { tpl, run };
}
/** Mọi item không phải dấu ngăn, kể cả menu con */
function flat(items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return items.flatMap(i => (i.type === 'separator' ? [] : [i, ...flat((i.submenu as MenuItemConstructorOptions[]) || [])]));
}
const top = (tpl: MenuItemConstructorOptions[], label: string) => (tpl.find(i => i.label === label)!.submenu as MenuItemConstructorOptions[]);
const byId = (tpl: MenuItemConstructorOptions[], id: string) => flat(tpl).find(i => i.id === id)!;

// Chữ giống nhau ở hai ngôn ngữ (tên định dạng file, tên app)
const SAME = new Set(['Markdown (.md)', 'Tawny']);

describe('appMenuTemplate: chữ theo ngôn ngữ (#90)', () => {
  for (const mac of [true, false]) for (const dev of [false, true]) {
    it(`mac=${mac} dev=${dev}: mọi item có label; tiếng Việt không còn chữ tiếng Anh nào`, () => {
      const vi = flat(build(viDict, { mac, dev }).tpl);
      const enLabels = new Set(flat(build(en, { mac, dev }).tpl).map(i => i.label));
      for (const i of vi) {
        // role không có label thì Electron hiện chữ tiếng Anh
        expect(i.label, JSON.stringify({ role: i.role, id: i.id })).toBeTruthy();
        if (!SAME.has(i.label!)) expect(enLabels.has(i.label), i.label).toBe(false);
      }
    });
  }
  it('menu app trên macOS: Giới thiệu/Ẩn/Thoát Tawny bằng tiếng Việt', () => {
    const { tpl } = build(viDict);
    expect(tpl.map(i => i.label)).toEqual(['Tawny', 'Tệp', 'Sửa', 'Xem', 'Đi tới', 'Ghi âm', 'Cửa sổ', 'Trợ giúp']);
    expect(top(tpl, 'Tawny').filter(i => i.label).map(i => i.label)).toEqual(['Giới thiệu Tawny', 'Cài đặt…', 'Ẩn Tawny', 'Ẩn app khác', 'Hiện tất cả', 'Thoát Tawny']);
    expect(top(tpl, 'Sửa').slice(0, 9).filter(i => i.label).map(i => [i.role, i.label])).toEqual([
      ['undo', 'Hoàn tác'], ['redo', 'Làm lại'], ['cut', 'Cắt'], ['copy', 'Sao chép'], ['paste', 'Dán'], ['pasteAndMatchStyle', 'Dán và khớp kiểu chữ'], ['delete', 'Xoá'], ['selectAll', 'Chọn tất cả'],
    ]);
  });
  it('bản build không có Tải lại, DevTools; electron:dev có', () => {
    const roles = (dev: boolean) => flat(build(en, { dev }).tpl).map(i => i.role).filter(Boolean);
    expect(roles(false)).not.toContain('reload');
    expect(roles(false)).not.toContain('toggleDevTools');
    expect(roles(true)).toEqual(expect.arrayContaining(['reload', 'forceReload', 'toggleDevTools']));
  });
});

describe('appMenuTemplate: lệnh và phím tắt (#73)', () => {
  it('⌘, Cài đặt, ⌘N, ⇧⌘R, ⌘O, ⌘F, ⌘1–3, ⌘[ ⌘], ⌘K', () => {
    const { tpl } = build(en);
    const acc = Object.fromEntries(flat(tpl).filter(i => i.id).map(i => [i.id, i.accelerator]));
    expect(acc).toMatchObject({
      settings: 'CmdOrCtrl+,', 'new-note': 'CmdOrCtrl+N', 'new-recording': 'Shift+CmdOrCtrl+R', import: 'CmdOrCtrl+O', find: 'CmdOrCtrl+F',
      'go-home': 'CmdOrCtrl+1', 'go-notes': 'CmdOrCtrl+2', 'go-tasks': 'CmdOrCtrl+3', 'go-ai': undefined, 'toggle-theme': undefined,
      back: 'CmdOrCtrl+[', forward: 'CmdOrCtrl+]', palette: 'CmdOrCtrl+K', summarize: 'CmdOrCtrl+Enter', jump: 'CmdOrCtrl+J',
    });
  });
  it('bấm item gửi đúng lệnh; mọi lệnh renderer biết đều có trong menu', () => {
    const { tpl, run } = build(en);
    const ids = flat(tpl).filter(i => i.id).map(i => i.id!);
    expect(new Set(ids)).toEqual(new Set(MENU_ACTIONS));
    for (const id of ids) (byId(tpl, id).click as any)();
    expect(run.mock.calls.map(c => c[0])).toEqual(ids);
    expect(isMenuAction('new-note')).toBe(true);
    expect(isMenuAction('rm -rf')).toBe(false);
  });
  it('Windows/Linux: Cài đặt và Thoát nằm trong menu Tệp', () => {
    const { tpl } = build(viDict, { mac: false });
    expect(tpl[0].label).toBe('Tệp');
    expect(top(tpl, 'Tệp').map(i => i.label).filter(Boolean)).toEqual(expect.arrayContaining(['Cài đặt…', 'Thoát Tawny']));
  });
  it('menu Ghi âm đổi nhãn và trạng thái theo bản ghi', () => {
    const rec = (active: boolean, paused: boolean) => top(build(viDict, { rec: { active, paused } }).tpl, 'Ghi âm').slice(0, 3).map(i => [i.label, i.enabled ?? true]);
    expect(rec(false, false)).toEqual([['Bắt đầu ghi', true], ['Tạm dừng', false], ['Đánh dấu', false]]);
    expect(rec(true, false)).toEqual([['Dừng ghi', true], ['Tạm dừng', true], ['Đánh dấu', true]]);
    expect(rec(true, true)).toEqual([['Dừng ghi', true], ['Ghi tiếp', true], ['Đánh dấu', false]]);
  });
  it('#177 không mở ghi chú: Xuất, Tóm tắt, Hỏi về ghi chú, Chuyển ghi chú/lời thoại tắt; mở ghi chú thì bật; lệnh khác không đổi', () => {
    const state = (note: boolean) => { const { tpl } = build(en, { note }); return Object.fromEntries(flat(tpl).filter(i => i.label).map(i => [i.id || i.label, i.enabled ?? true])); };
    const off = state(false); const on = state(true);
    for (const k of ['Export Note', 'summarize', 'chat', 'jump']) { expect(off[k], k).toBe(false); expect(on[k], k).toBe(true); }
    // Lệnh không cần ghi chú giữ nguyên
    const changed = Object.keys(on).filter(k => on[k] !== off[k]).sort();
    expect(changed).toEqual(['Export Note', 'chat', 'jump', 'summarize']);
  });
  it('Trợ giúp: Phím tắt và Hướng dẫn sử dụng', () => {
    const openGuide = vi.fn();
    const { tpl } = build(viDict, { openGuide });
    const help = top(tpl, 'Trợ giúp');
    expect(help.map(i => i.label)).toEqual(['Phím tắt', 'Hướng dẫn sử dụng']);
    (help[1].click as any)();
    expect(openGuide).toHaveBeenCalledOnce();
  });
});

describe('contextMenuTemplate (#90)', () => {
  const flags = { canUndo: true, canRedo: false, canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
  const p = (o: Partial<Parameters<typeof contextMenuTemplate>[0]>) => ({ isEditable: true, selectionText: '', misspelledWord: '', dictionarySuggestions: [], editFlags: flags, ...o });
  const wc = () => ({ undo: vi.fn(), redo: vi.fn(), cut: vi.fn(), copy: vi.fn(), paste: vi.fn(), selectAll: vi.fn(), replaceMisspelling: vi.fn() });
  const t = tOf(viDict) as any;
  const labels = (items: MenuItemConstructorOptions[]) => items.map(i => (i.type === 'separator' ? '---' : `${i.label}${i.enabled === false ? ' (mờ)' : ''}`));

  it('ô nhập: Hoàn tác…Chọn tất cả tiếng Việt, trạng thái theo editFlags; Dán gọi webContents.paste', () => {
    const w = wc(); const items = contextMenuTemplate(p({}), w, t);
    expect(labels(items)).toEqual(['Hoàn tác', 'Làm lại (mờ)', '---', 'Cắt', 'Sao chép', 'Dán', '---', 'Chọn tất cả']);
    (items.find(i => i.label === 'Dán')!.click as any)();
    expect(w.paste).toHaveBeenCalledOnce();
  });
  it('từ sai chính tả: gợi ý lên đầu (tối đa 5), bấm thì thay từ; không có gợi ý thì một dòng mờ', () => {
    const w = wc();
    const items = contextMenuTemplate(p({ misspelledWord: 'chaof', dictionarySuggestions: ['chào', 'cháo', 'chao', 'chảo', 'chạo', 'chão'] }), w, t);
    expect(labels(items).slice(0, 6)).toEqual(['chào', 'cháo', 'chao', 'chảo', 'chạo', '---']);
    (items[0].click as any)();
    expect(w.replaceMisspelling).toHaveBeenCalledWith('chào');
    expect(labels(contextMenuTemplate(p({ misspelledWord: 'xyzq' }), w, t)).slice(0, 2)).toEqual(['Không có gợi ý chính tả (mờ)', '---']);
  });
  it('ngoài ô nhập: có chữ chọn thì chỉ Sao chép, không có thì không hiện menu', () => {
    const w = wc();
    const items = contextMenuTemplate(p({ isEditable: false, selectionText: 'Kế hoạch quý' }), w, t);
    expect(labels(items)).toEqual(['Sao chép']);
    (items[0].click as any)();
    expect(w.copy).toHaveBeenCalledOnce();
    expect(contextMenuTemplate(p({ isEditable: false, selectionText: '  ' }), w, t)).toEqual([]);
  });
});
