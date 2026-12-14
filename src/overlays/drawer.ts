import { $ } from '../core/dom';
import { morph } from '../core/morph';
import { sidebarHtml } from '../shell';
import { mountMascots } from '../shell/widgets';
import { focusBack, focusWith, syncInert, usingKeyboard } from './focus';

/* Menu kéo trên màn hẹp: dùng lại nội dung thanh bên. */
let drawerFocus = null;
let drawerKb = true;
/* Nội dung được so khác với lần mở trước (mascot, số đếm không đổi thì giữ node). Hiệu ứng trượt vào chạy vì .drawer-root đi từ display:none sang hiện, không phụ thuộc nội dung. */
export function openDrawer() { const d = $('#drawer-root'); if (d.classList.contains('is-open')) return; drawerFocus = document.activeElement; drawerKb = usingKeyboard(); d.classList.add('is-open'); d.setAttribute('aria-hidden', 'false'); morph($('#drawer'), sidebarHtml()); mountMascots($('#drawer')); syncInert(); const f = $('#drawer a, #drawer button'); if (f) focusWith(f, drawerKb); }
export function closeDrawer() { const d = $('#drawer-root'); if (!d.classList.contains('is-open')) return; d.classList.remove('is-open'); d.setAttribute('aria-hidden', 'true'); syncInert(); const back = drawerFocus; drawerFocus = null; focusBack(back, drawerKb); }
