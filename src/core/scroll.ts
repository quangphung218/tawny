import { $ } from './dom';

/* ---------- Vị trí cuộn của từng màn ---------- */
function scroller() { const m = $('.main'); return m && getComputedStyle(m).overflowY === 'auto' ? m : null; }
export function scrollPos() { const m = scroller(); return m ? m.scrollTop : window.scrollY; }
export function scrollSet(y) { const m = scroller(); if (m) m.scrollTop = y; else window.scrollTo(0, y); }
