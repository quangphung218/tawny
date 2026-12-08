import { $, $$ } from '../core/dom';

/* =====================================================================
   Cài đặt: mục đang xem trên thanh mục (#172)
   Link của mục đang nằm ở đầu vùng cuộn có aria-current="location" (như thanh bên có aria-current="page").
   Bấm link: router cuộn tới mục (scrollIntoView, router/index.ts) rồi gọi settingsNavJumped để mục vừa bấm được giữ
   dù nó không lên tới đầu vùng cuộn được (mục cuối, trang đã cuộn hết). Người dùng cuộn đi thì tính lại theo vị trí.
   ===================================================================== */
let current = '';
let pin: { id: string; top: number } | null = null;

/** Mục đang xem, để renderSettings vẽ sẵn aria-current (morph không xoá rồi gắn lại) */
export function settingsSection() { return current; }

/* Vùng cuộn của màn: .main ở khung desktop (≥1024px), cả trang ở cửa sổ hẹp */
function navScroller(): Element {
  const main = $('.main');
  if (main && main.scrollHeight > main.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(main).overflowY)) return main;
  return document.scrollingElement || document.documentElement;
}
/* Đáy các thanh dính phía trên (thanh trên cùng ở cửa sổ hẹp, đầu màn ở khung desktop): mục nằm dưới chúng mới là đang xem */
function stickyBottom() {
  let y = 0;
  for (const el of [$('.topbar'), $('#view .screen-head')]) {
    if (el && el.getClientRects().length && getComputedStyle(el).position === 'sticky') y = Math.max(y, el.getBoundingClientRect().bottom);
  }
  return y;
}

function pick(links: HTMLElement[]) {
  const sc = navScroller();
  if (pin) { if (Math.abs(sc.scrollTop - pin.top) < 2) return pin.id; pin = null; }
  // Mục có đầu nằm trong một phần ba trên của vùng nhìn thấy (tối đa 160px dưới thanh dính) là mục đang đọc
  const top0 = stickyBottom(); const line = top0 + Math.min(160, Math.max(32, (innerHeight - top0) / 3));
  const atEnd = sc.scrollTop > 0 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
  let id = links[0]?.dataset.target || '';
  for (const a of links) {
    const s = document.getElementById('s-' + a.dataset.target);
    if (!s || !s.getClientRects().length) continue; // mục trong Nâng cao đang đóng
    const top = s.getBoundingClientRect().top;
    if (top <= line || (atEnd && top < innerHeight)) id = a.dataset.target!;
    if (top > line && !atEnd) break;
  }
  return id;
}

export function syncSettingsNav(force = false) {
  const nav = $('#view .settings-nav'); if (!nav) return;
  const links = $$('a[data-target]', nav) as HTMLElement[];
  const id = pick(links);
  const changed = id !== current || force;
  current = id;
  for (const a of links) {
    if (a.dataset.target === id) {
      if (a.getAttribute('aria-current') !== 'location') a.setAttribute('aria-current', 'location');
    } else a.removeAttribute('aria-current');
  }
  // Thanh mục cuộn ngang (cửa sổ hẹp): mục đang xem vừa đổi thì đưa link của nó vào khung, chỉ cuộn thanh mục, không cuộn trang.
  // Mục không đổi thì để yên: người dùng đang tự vuốt thanh mục
  const a = changed ? links.find(x => x.dataset.target === id) : null;
  if (a && nav.scrollWidth > nav.clientWidth + 1) {
    const l = a.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft, r = l + a.offsetWidth;
    if (l < nav.scrollLeft + 24) nav.scrollLeft = Math.max(0, l - 24);
    else if (r > nav.scrollLeft + nav.clientWidth - 24) nav.scrollLeft = r - nav.clientWidth + 24;
  }
}

/** Router vừa cuộn tới mục id theo link #/settings#id */
export function settingsNavJumped(id: string) { pin = { id, top: navScroller().scrollTop }; syncSettingsNav(true); }

let raf = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('scroll', () => {
    if (raf || !$('#view .settings-nav')) return;
    raf = requestAnimationFrame(() => { raf = 0; syncSettingsNav(); });
  }, true);
}
