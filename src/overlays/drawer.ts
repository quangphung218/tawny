import { $ } from '../core/dom';
import { sidebarHtml } from '../shell';
import { mountMascots } from '../shell/widgets';
import { focusBack, syncInert } from './focus';

/* Menu kéo trên màn hẹp: dùng lại nội dung thanh bên. */
let drawerFocus = null;
export function openDrawer() { const d = $('#drawer-root'); drawerFocus = document.activeElement; d.classList.add('is-open'); d.setAttribute('aria-hidden', 'false'); $('#drawer').innerHTML = sidebarHtml(); mountMascots($('#drawer')); syncInert(); const f = $('#drawer a, #drawer button'); if (f) f.focus(); }
export function closeDrawer() { const d = $('#drawer-root'); if (!d.classList.contains('is-open')) return; d.classList.remove('is-open'); d.setAttribute('aria-hidden', 'true'); syncInert(); const back = drawerFocus; drawerFocus = null; focusBack(back); }
