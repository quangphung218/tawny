import { $$, esc, icon } from '../core/dom';
import { focusBack, focusWith, usingKeyboard } from './focus';

/* ---------- MENU SỔ (popover) ----------
   Menu nhỏ neo cạnh nút mở (…), thay cho hộp thoại khi chỉ có vài lựa chọn. Gắn vào <body> với position: fixed để không bị
   khung cha cắt; sát mép cửa sổ thì tự lật (lên trên, sang trái). Mỗi mục là <button role="menuitem" data-action> nên bộ lắng
   nghe click chung (events/click.ts) xử lý hành động như mọi nút khác; menu tự đóng ngay trước đó và trả focus về nút mở.
   Mục có `sub` mở menu con bên phải (hover, ArrowRight, Enter). Chỉ một menu (kèm menu con của nó) mở tại một lúc. */

export interface MenuItem {
  label: string; icon?: string; action?: string; data?: Record<string, string>;
  danger?: boolean; disabled?: boolean;
  /** true/false: mục chọn một (role menuitemradio, có dấu tick); không đặt: mục thường */
  checked?: boolean;
  /** Mục mở hộp thoại (aria-haspopup="dialog") */
  dialog?: boolean;
  /** Bấm không đóng menu (mục tự xử lý, ví dụ biến thành ô nhập) */
  keep?: boolean;
  /** Chấm màu thay icon (thư mục) */
  dot?: string;
  /** Menu con */
  sub?: () => MenuItem[];
  /** Ngăn cách phía trên mục */
  sepBefore?: boolean;
  /** Nhãn phụ mờ bên phải (ví dụ lý do mục đang khoá) */
  hint?: string;
  /** Thuộc tính thêm trên nút (ví dụ data-note cho mục trong menu con) */
  attrs?: Record<string, string>;
}
/** focus: false giữ focus ở nút mở (ô nhập có gợi ý: người dùng vẫn gõ tiếp, ArrowDown mới vào menu) */
export interface MenuOptions { label: string; subLabel?: string; focus?: boolean; /** class thêm cho menu, ví dụ menu-wide */ cls?: string;
  /** Dòng chữ trên đầu menu, chỉ để nhìn: trình đọc màn hình đọc label */ title?: string;
  /** Chạy một lần khi menu đóng. back: focus về nút mở (Esc, Tab, chọn mục); false là bấm hay focus ra chỗ khác */ onClose?: (back: boolean) => void }

interface Open { trigger: HTMLElement; root: HTMLElement; sub: HTMLElement | null; subOf: HTMLElement | null; items: MenuItem[]; subItems: MenuItem[]; kb: boolean; still: { x: number; y: number } | null; onClose?: (back: boolean) => void }
let cur: Open | null = null;
/* #237: chỗ con trỏ chuột lần cuối. Menu hiện ra dưới con trỏ đứng yên thì Chromium vẫn gửi mouseover (toạ độ không đổi):
   mục dưới con trỏ không được giật focus khỏi mục đầu tới khi chuột thật sự di chuyển. */
let pointer: { x: number; y: number } | null = null;
document.addEventListener('pointermove', e => { pointer = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
let seq = 0;
const GAP = 4; const EDGE = 8; const PAD = 6;

const CHEV = '<svg class="icon icon-sm menu-chev" aria-hidden="true"><use href="#i-chevron"/></svg>';
const CHECK = '<svg class="icon icon-sm menu-check" aria-hidden="true"><use href="#i-check"/></svg>';

function itemHtml(it: MenuItem) {
  const role = it.checked === undefined ? 'menuitem' : 'menuitemradio';
  const data = Object.entries({ ...(it.data || {}), ...(it.attrs || {}) }).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  const lead = it.dot ? `<span class="dot" style="background:${esc(it.dot)}" aria-hidden="true"></span>` : it.icon ? icon(it.icon, 'icon icon-sm') : '<span class="menu-gap" aria-hidden="true"></span>';
  return `${it.sepBefore ? '<div class="menu-sep" role="separator"></div>' : ''}<button type="button" class="menu-item ${it.danger ? 'is-danger' : ''} ${it.checked ? 'is-checked' : ''}" role="${esc(role)}" tabindex="-1"${it.action ? ` data-action="${esc(it.action)}"` : ''}${data}${it.checked !== undefined ? ` aria-checked="${esc(it.checked)}"` : ''}${it.disabled ? ' aria-disabled="true"' : ''}${it.sub ? ' aria-haspopup="menu" aria-expanded="false"' : it.dialog ? ' aria-haspopup="dialog"' : ''}${it.keep ? ' data-keep' : ''}>${it.checked !== undefined ? CHECK : ''}${lead}<span class="menu-item-text">${esc(it.label)}</span>${it.hint ? `<span class="menu-item-hint">${esc(it.hint)}</span>` : ''}${it.sub ? CHEV : ''}</button>`;
}
function build(items: MenuItem[], label: string, level: number) {
  const el = document.createElement('div');
  el.className = 'menu'; el.id = 'menu-' + (++seq); el.setAttribute('role', 'menu'); el.setAttribute('aria-label', label); el.tabIndex = -1;
  el.dataset.level = String(level);
  if (items.some(it => it.checked !== undefined)) el.classList.add('has-check');
  el.innerHTML = items.map(itemHtml).join('');
  el.addEventListener('click', onMenuClick);
  el.addEventListener('keydown', onMenuKey);
  el.addEventListener('mouseover', onMenuHover);
  el.addEventListener('pointermove', onMenuHover); // chuột đang đứng trên một mục rồi mới di chuyển: mouseover không bắn lại
  return el;
}
/** Các mục bấm được của một menu, theo thứ tự hiện. */
function itemsOf(menu: HTMLElement): HTMLElement[] { return $$(':scope > [role^="menuitem"]', menu); }

/** Mở menu neo dưới nút `trigger`. Đang mở menu khác thì đóng menu đó trước. */
export function openMenu(trigger: HTMLElement, items: MenuItem[], { label, subLabel = '', focus = true, cls = '', title = '', onClose }: MenuOptions) {
  closeMenu(false);
  const root = build(items, label, 0);
  if (title) root.insertAdjacentHTML('afterbegin', `<div class="menu-title" aria-hidden="true">${esc(title)}</div>`);
  if (cls) root.classList.add(...cls.split(/\s+/).filter(Boolean));
  document.body.append(root);
  cur = { trigger, root, sub: null, subOf: null, items, subItems: [], kb: usingKeyboard(), still: pointer && { ...pointer }, onClose };
  trigger.setAttribute('aria-expanded', 'true'); trigger.setAttribute('aria-controls', root.id);
  if (subLabel) root.dataset.subLabel = subLabel;
  place(root, trigger.getBoundingClientRect(), 'below');
  const first = itemsOf(root).find(b => b.getAttribute('aria-disabled') !== 'true') || itemsOf(root)[0];
  // Mở bằng chuột: mục đầu vẫn nhận focus (mũi tên dùng được ngay) nhưng không tô sáng, nền mục chỉ theo :focus-visible (#225)
  if (focus && first) focusWith(first, cur.kb);
}
/** Đóng menu (và menu con). focus: trả focus về nút đã mở. */
export function closeMenu(focus = true) {
  const c = cur; if (!c) return; cur = null;
  closeSub(c);
  c.trigger.removeAttribute('aria-expanded'); c.trigger.removeAttribute('aria-controls');
  leave(c.root);
  c.onClose?.(focus);
  if (focus) focusBack(c.trigger, c.kb);
}
export const menuOpen = () => !!cur;
/** Menu đang mở có chứa phần tử này (menu chính hoặc menu con). */
export function inMenu(el: Element | null) { return !!(cur && el && (cur.root.contains(el) || (cur.sub && cur.sub.contains(el)))); }
/* Đóng có hiệu ứng mờ ngắn; node không nhận chuột/phím trong lúc đó */
function leave(el: HTMLElement) {
  el.classList.add('is-leaving'); el.setAttribute('inert', ''); el.removeAttribute('role');
  setTimeout(() => el.remove(), 90);
}

function openSub(c: Open, parent: HTMLElement) {
  if (c.subOf === parent && c.sub) return c.sub;
  closeSub(c);
  const idx = itemsOf(c.root).indexOf(parent); const it = c.items[idx]; if (!it || !it.sub) return null;
  c.subItems = it.sub();
  const sub = build(c.subItems, c.root.dataset.subLabel || it.label, 1);
  document.body.append(sub);
  c.sub = sub; c.subOf = parent;
  parent.setAttribute('aria-expanded', 'true'); parent.setAttribute('aria-controls', sub.id);
  place(sub, parent.getBoundingClientRect(), 'right');
  return sub;
}
function closeSub(c: Open) {
  if (!c.sub) return;
  const s = c.sub; c.sub = null;
  if (c.subOf) { c.subOf.setAttribute('aria-expanded', 'false'); c.subOf.removeAttribute('aria-controls'); }
  c.subOf = null; leave(s);
}

/** Đặt menu dưới nút (below) hoặc bên phải mục cha (right); hết chỗ thì lật lên trên / sang trái, cao quá thì cuộn trong menu. */
export function place(menu: HTMLElement, r: DOMRect, side: 'below' | 'right') {
  const vw = document.documentElement.clientWidth; const vh = window.innerHeight;
  menu.style.maxHeight = 'none'; menu.style.left = '0px'; menu.style.top = '0px';
  const w = menu.offsetWidth; const h = menu.offsetHeight;
  let left: number; let top: number; let up = false; let flipped = false;
  // Hai bên đều không đủ chỗ (cửa sổ hẹp): menu con nằm dưới hay trên mục mở nó. Đè lên mục thì cú bấm của chuột trúng một mục con
  if (side === 'right' && r.right + 2 + w > vw - EDGE && r.left - w - 2 < EDGE) side = 'below';
  if (side === 'below') {
    left = r.left; if (left + w > vw - EDGE) left = r.right - w; left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
    const below = vh - r.bottom - GAP - EDGE; const above = r.top - GAP - EDGE;
    up = h > below && above > below;
    const maxH = Math.max(Math.min(h, up ? above : below), 96);
    menu.style.maxHeight = maxH + 'px';
    top = up ? r.top - GAP - Math.min(h, maxH) : r.bottom + GAP;
  } else {
    left = r.right + 2; if (left + w > vw - EDGE) { left = r.left - w - 2; flipped = true; } left = Math.max(EDGE, left);
    const maxH = Math.max(Math.min(h, vh - EDGE * 2), 96);
    menu.style.maxHeight = maxH + 'px';
    top = r.top - PAD; if (top + Math.min(h, maxH) > vh - EDGE) top = vh - EDGE - Math.min(h, maxH); top = Math.max(EDGE, top);
  }
  menu.style.left = left + 'px'; menu.style.top = top + 'px';
  menu.classList.toggle('is-up', up); menu.classList.toggle('is-left', flipped);
}
/** Nội dung menu vừa đổi chiều cao (mục đổi thành ô nhập, hiện lỗi): đo và đặt lại chỗ. */
export function relayoutMenu() { replace(); }
function replace() {
  if (!cur) return;
  if (!cur.trigger.isConnected) { closeMenu(false); return; }
  place(cur.root, cur.trigger.getBoundingClientRect(), 'below');
  if (cur.sub && cur.subOf) place(cur.sub, cur.subOf.getBoundingClientRect(), 'right');
}

/* ---------- Sự kiện trong menu ---------- */
function onMenuClick(e: MouseEvent) {
  const c = cur; const menu = e.currentTarget as HTMLElement; if (!c) return;
  const it = (e.target as Element).closest<HTMLElement>('[role^="menuitem"]'); if (!it || !menu.contains(it)) return;
  if (it.getAttribute('aria-disabled') === 'true') return;
  if (it.getAttribute('aria-haspopup') === 'menu') { e.stopPropagation(); const s = openSub(c, it); if (s) focusFirst(s); return; }
  if (it.hasAttribute('data-keep')) return;
  // Hành động của mục chạy ở bộ lắng nghe chung sau khi sự kiện nổi lên document; menu đóng trước để focus về nút mở
  closeMenu(true);
}
function onMenuHover(e: MouseEvent) {
  const c = cur; const menu = e.currentTarget as HTMLElement; if (!c) return;
  // Chuột chưa rời chỗ đứng lúc mở menu: không phải người dùng rê chuột (#237)
  // (mouseover có toạ độ nguyên, pointermove có thể lẻ: lệch dưới 1 px coi như đứng yên)
  if (c.still) { if (Math.abs(e.clientX - c.still.x) < 1 && Math.abs(e.clientY - c.still.y) < 1) return; c.still = null; }
  const it = (e.target as Element).closest<HTMLElement>('[role^="menuitem"]'); if (!it || it.parentElement !== menu) return;
  const ae = document.activeElement;
  // Chuột lướt qua mục thì focus theo (bàn phím đi tiếp từ đó); đang gõ trong ô nhập của menu thì không giật focus
  if (ae !== it && !(ae && ae.tagName === 'INPUT' && inMenu(ae))) it.focus({ preventScroll: true });
  if (menu === c.root) { if (it.getAttribute('aria-haspopup') === 'menu') openSub(c, it); else closeSub(c); }
}
function focusFirst(menu: HTMLElement) { const list = itemsOf(menu).filter(b => b.getAttribute('aria-disabled') !== 'true'); if (list[0]) focusWith(list[0], usingKeyboard()); }
function onMenuKey(e: KeyboardEvent) {
  const c = cur; const menu = e.currentTarget as HTMLElement; if (!c) return;
  const t = e.target as HTMLElement;
  // Ô nhập trong menu (tên thư mục mới): Enter/Esc do events/keys.ts xử lý, phím khác thuộc về ô nhập
  if (t.tagName === 'INPUT') return;
  const k = e.key;
  if (k === 'Escape') {
    e.preventDefault(); e.stopPropagation();
    // Menu con: về mục cha; menu chính: đóng hẳn
    if (menu === c.sub) { const p = c.subOf; closeSub(c); if (p) focusWith(p, c.kb || usingKeyboard()); } else closeMenu(true);
    return;
  }
  // Tab: đóng, focus về nút mở rồi để trình duyệt đi tiếp từ đó
  if (k === 'Tab') { closeMenu(true); return; }
  const list = itemsOf(menu); const i = list.indexOf(t.closest('[role^="menuitem"]') as HTMLElement);
  // Menu dài thì cuộn: mục vừa focus phải hiện trong menu (preventScroll giữ trang đứng yên, chỉ menu cuộn tới mục). jsdom không có scrollIntoView
  // Đi bằng phím luôn vẽ vòng và tô sáng, kể cả khi menu mở bằng chuột (mục trước đó focus không vòng, Chromium sẽ không tự bật)
  const move = (j: number) => { const b = list[(j + list.length) % list.length]; if (b) { focusWith(b, true); b.scrollIntoView?.({ block: 'nearest' }); } };
  if (k === 'ArrowDown') move(i + 1);
  else if (k === 'ArrowUp') move(i - 1);
  else if (k === 'Home') move(0);
  else if (k === 'End') move(list.length - 1);
  else if (k === 'ArrowRight') { const it = list[i]; if (it && it.getAttribute('aria-haspopup') === 'menu') { const s = openSub(c, it); if (s) focusFirst(s); } }
  else if (k === 'ArrowLeft') { if (menu === c.sub) { const p = c.subOf; closeSub(c); if (p) focusWith(p, true); } }
  else if (k === 'Enter' || k === ' ') { const it = list[i]; if (it) it.click(); }
  else if (e.metaKey || e.ctrlKey || e.altKey) return; // tổ hợp phím của app (⌘K…) đi tiếp
  else if (k.length === 1) { /* chữ gõ trong menu không chạy phím tắt của app */ }
  else return;
  e.preventDefault(); e.stopPropagation();
}

/* ---------- Sự kiện ngoài menu: bấm ra ngoài, focus rời đi, cuộn, đổi cỡ cửa sổ ---------- */
document.addEventListener('mousedown', e => {
  const c = cur; if (!c) return; const t = e.target as Element;
  if (inMenu(t)) { if (!(t.closest('input'))) e.preventDefault(); return; } // giữ focus trong menu (trừ ô nhập)
  // Bấm lại nút mở: đóng ngay, và chặn cú click theo sau để không mở lại
  if (c.trigger.contains(t)) { e.preventDefault(); const tr = c.trigger; closeMenu(true); tr.dataset.menuClosing = '1'; setTimeout(() => { delete tr.dataset.menuClosing; }, 400); return; } // đặt dấu sau khi đóng: onClose có thể vẽ lại màn và gỡ dấu
  closeMenu(false);
}, true);
document.addEventListener('click', e => {
  const t = e.target as Element; const tr = t.closest ? t.closest<HTMLElement>('[data-menu-closing]') : null;
  if (tr) { delete tr.dataset.menuClosing; e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('focusout', e => {
  const c = cur; if (!c) return;
  const to = e.relatedTarget as Element | null;
  if (!to) return; // focus về body (node bị gỡ, click vào nền): mousedown đã xử lý nếu là bấm ra ngoài
  if (inMenu(to) || c.trigger === to) return;
  closeMenu(false);
});
window.addEventListener('resize', replace);
window.addEventListener('scroll', e => { if (cur && !inMenu(e.target as Element)) replace(); }, true);
