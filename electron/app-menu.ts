import type { MenuItemConstructorOptions } from 'electron';
import { APP_NAME, type MainKey } from './i18n.js';

/* Menu ứng dụng (menubar macOS, thanh menu Windows/Linux) và menu chuột phải trong cửa sổ chính (#90, #73).
   Mọi item đều có label lấy từ electron/i18n: role của Electron giữ hành vi khi có label, nhưng không có label thì hiện chữ tiếng Anh.
   Lệnh của app gửi sang renderer qua tawny:menu-action (src/desktop/app-menu.ts làm việc thật, như bấm nút trong trang).
   Phím tắt: renderer nhận phím trước, phím renderer đã xử lý (preventDefault) thì menu không chạy lần nữa (⌘K, ⌘J, ⌘↩).
   Hai hàm dưới là hàm thuần để test không cần Electron. */

/** Lệnh menu renderer thực hiện; khớp MenuAction ở src/platform/bridge.ts */
export const MENU_ACTIONS = [
  'settings', 'new-note', 'new-recording', 'import', 'export-md', 'export-txt', 'export-srt', 'find',
  'go-home', 'go-notes', 'go-tasks', 'go-ai', 'back', 'forward', 'palette', 'toggle-theme',
  'rec-toggle', 'rec-pause', 'rec-mark', 'summarize', 'chat', 'jump', 'undo-delete', 'shortcuts',
] as const;
export type MenuAction = typeof MENU_ACTIONS[number];
export const isMenuAction = (v: unknown): v is MenuAction => typeof v === 'string' && (MENU_ACTIONS as readonly string[]).includes(v);

export interface AppMenuOpts {
  mac: boolean;
  /** electron:dev: thêm Reload, DevTools */
  dev: boolean;
  /** Trạng thái ghi (electron/tray.ts) */
  rec: { active: boolean; paused: boolean };
  /** Đang mở một ghi chú (renderer báo qua tawny:menu-context, #177): lệnh cần ghi chú tắt khi không có */
  note: boolean;
  t: (key: MainKey, params?: Record<string, string | number>) => string;
  /** Gửi lệnh cho renderer */
  run: (a: MenuAction) => void;
  /** Mở hướng dẫn sử dụng bằng trình duyệt */
  openGuide: () => void;
}

const SEP: MenuItemConstructorOptions = { type: 'separator' };

export function appMenuTemplate(o: AppMenuOpts): MenuItemConstructorOptions[] {
  const { t, run } = o;
  const cmd = (id: MenuAction, key: MainKey, accelerator?: string, extra: Partial<MenuItemConstructorOptions> = {}): MenuItemConstructorOptions =>
    ({ id, label: t(key), ...(accelerator ? { accelerator } : {}), click: () => run(id), ...extra });
  const settings = cmd('settings', 'menu.settings', 'CmdOrCtrl+,');
  const quit: MenuItemConstructorOptions = { role: 'quit', label: t('menu.quit', { app: APP_NAME }) };
  const template: MenuItemConstructorOptions[] = [];

  if (o.mac) template.push({
    label: APP_NAME,
    submenu: [
      { role: 'about', label: t('menu.about', { app: APP_NAME }) }, SEP,
      settings, SEP,
      { role: 'hide', label: t('menu.hide', { app: APP_NAME }) },
      { role: 'hideOthers', label: t('menu.hideOthers') },
      { role: 'unhide', label: t('menu.showAll') }, SEP,
      quit,
    ],
  });

  template.push({
    label: t('menu.file'),
    submenu: [
      cmd('new-note', 'menu.newNote', 'CmdOrCtrl+N'),
      cmd('new-recording', 'menu.newRecording', 'Shift+CmdOrCtrl+R'),
      cmd('import', 'menu.import', 'CmdOrCtrl+O'),
      { label: t('menu.export'), enabled: o.note, submenu: [cmd('export-md', 'menu.exportMd'), cmd('export-txt', 'menu.exportTxt'), cmd('export-srt', 'menu.exportSrt')] },
      SEP,
      { role: 'close', label: t('menu.closeWindow') },
      ...(o.mac ? [] : [SEP, settings, SEP, quit]),
    ],
  });

  template.push({
    label: t('menu.edit'),
    submenu: [
      { role: 'undo', label: t('menu.undo') }, { role: 'redo', label: t('menu.redo') }, SEP,
      { role: 'cut', label: t('menu.cut') }, { role: 'copy', label: t('menu.copy') }, { role: 'paste', label: t('menu.paste') },
      { role: 'pasteAndMatchStyle', label: t('menu.pasteMatch') }, { role: 'delete', label: t('menu.delete') },
      { role: 'selectAll', label: t('menu.selectAll') }, SEP,
      cmd('undo-delete', 'menu.undoDelete'),
      cmd('find', 'menu.find', 'CmdOrCtrl+F'),
    ],
  });

  template.push({
    label: t('menu.view'),
    submenu: [
      ...(o.dev ? [{ role: 'reload', label: t('menu.reload') }, { role: 'forceReload', label: t('menu.forceReload') }, { role: 'toggleDevTools', label: t('menu.devTools') }, SEP] as MenuItemConstructorOptions[] : []),
      { role: 'resetZoom', label: t('menu.actualSize') }, { role: 'zoomIn', label: t('menu.zoomIn') }, { role: 'zoomOut', label: t('menu.zoomOut') }, SEP,
      // Nút đổi giao diện ở chân thanh bên bỏ (#189): đổi ở đây hoặc Cài đặt › Chung
      cmd('toggle-theme', 'menu.toggleTheme'), SEP,
      { role: 'togglefullscreen', label: t('menu.fullScreen') },
    ],
  });

  template.push({
    label: t('menu.go'),
    submenu: [
      // #189: thanh bên còn Trang chủ, Ghi chú, Việc cần làm. Model AI nằm trong Cài đặt, không có phím số
      cmd('go-home', 'menu.home', 'CmdOrCtrl+1'), cmd('go-notes', 'menu.notes', 'CmdOrCtrl+2'), cmd('go-tasks', 'menu.tasks', 'CmdOrCtrl+3'), SEP,
      cmd('go-ai', 'menu.ai'), SEP,
      cmd('back', 'menu.back', 'CmdOrCtrl+['), cmd('forward', 'menu.forward', 'CmdOrCtrl+]'), SEP,
      cmd('palette', 'menu.quickOpen', 'CmdOrCtrl+K'),
    ],
  });

  // Nhãn và trạng thái theo bản ghi đang chạy, cùng nguồn với icon menubar (tawny:rec-state)
  const r = o.rec;
  template.push({
    label: t('menu.recording'),
    submenu: [
      cmd('rec-toggle', r.active ? 'menu.recStop' : 'menu.recStart'),
      cmd('rec-pause', r.paused ? 'menu.recResume' : 'menu.recPause', undefined, { enabled: r.active }),
      cmd('rec-mark', 'menu.recMark', undefined, { enabled: r.active && !r.paused }), SEP,
      // Cần ghi chú đang mở (#177): không có thì tắt thay vì chỉ báo "Mở một ghi chú trước"
      cmd('summarize', 'menu.summarize', 'CmdOrCtrl+Enter', { enabled: o.note }),
      cmd('chat', 'menu.chat', undefined, { enabled: o.note }),
      cmd('jump', 'menu.jump', 'CmdOrCtrl+J', { enabled: o.note }),
    ],
  });

  template.push({
    label: t('menu.window'), role: 'window',
    submenu: [
      { role: 'minimize', label: t('menu.minimize') },
      ...(o.mac ? [{ role: 'zoom', label: t('menu.zoom') }, SEP, { role: 'front', label: t('menu.front') }] as MenuItemConstructorOptions[] : []),
    ],
  });

  template.push({
    label: t('menu.help'), role: 'help',
    submenu: [cmd('shortcuts', 'menu.shortcuts'), { label: t('menu.guide'), click: o.openGuide }],
  });
  return template;
}

/** Phần params của sự kiện context-menu mà menu chuột phải cần */
export interface ContextParams {
  isEditable: boolean;
  selectionText: string;
  misspelledWord: string;
  dictionarySuggestions: string[];
  editFlags: { canUndo: boolean; canRedo: boolean; canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean };
}
/** Phần webContents menu chuột phải gọi */
export interface EditTarget {
  undo(): void; redo(): void; cut(): void; copy(): void; paste(): void; selectAll(): void;
  replaceMisspelling(word: string): void;
}

/** Menu chuột phải: trong ô nhập thì gợi ý chính tả + Hoàn tác…Chọn tất cả; ngoài ô nhập mà có chữ đang chọn thì Sao chép.
    Trả mảng rỗng khi không có gì để hiện. Gọi thẳng hàm của webContents (không dùng role) để chạy đúng trang được bấm. */
export function contextMenuTemplate(p: ContextParams, wc: EditTarget, t: AppMenuOpts['t']): MenuItemConstructorOptions[] {
  const f = p.editFlags;
  if (!p.isEditable) return p.selectionText.trim() ? [{ label: t('menu.copy'), enabled: f.canCopy, click: () => wc.copy() }] : [];
  const items: MenuItemConstructorOptions[] = [];
  if (p.misspelledWord) {
    const sug = p.dictionarySuggestions.slice(0, 5);
    if (sug.length) sug.forEach(s => items.push({ label: s, click: () => wc.replaceMisspelling(s) }));
    else items.push({ label: t('menu.noSuggestions'), enabled: false });
    items.push(SEP);
  }
  items.push(
    { label: t('menu.undo'), enabled: f.canUndo, click: () => wc.undo() },
    { label: t('menu.redo'), enabled: f.canRedo, click: () => wc.redo() }, SEP,
    { label: t('menu.cut'), enabled: f.canCut, click: () => wc.cut() },
    { label: t('menu.copy'), enabled: f.canCopy, click: () => wc.copy() },
    { label: t('menu.paste'), enabled: f.canPaste, click: () => wc.paste() }, SEP,
    { label: t('menu.selectAll'), enabled: f.canSelectAll, click: () => wc.selectAll() },
  );
  return items;
}
