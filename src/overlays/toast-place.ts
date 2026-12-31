import { $ } from '../core/dom';

/* Thông báo khi có hộp thoại (#392): không đè lên đầu hộp (nút đóng) hay chân hộp (nút chính). Thử lần lượt: bên phải hộp, trên hộp,
   dưới hộp, rồi trong thân hộp nếu chiếm không quá nửa thân và không che ô đang gõ. Hết chỗ thì thông báo chờ tới khi hộp đóng
   (.is-waiting, core/toast.ts chưa đếm giờ); thông báo có Hoàn tác thì không chờ. Không có hộp: vị trí theo CSS như cũ. */
const GAP = 12;
/** Hẹp hơn thì chữ xuống quá nhiều dòng */
const MIN_SIDE = 220;
const PROPS = ['left', 'right', 'top', 'bottom', 'maxWidth'] as const;
const FIELD = 'input, textarea, select, [contenteditable="true"]';
type Spot = Partial<Record<(typeof PROPS)[number], number>>;

function place() {
  const root = $('#toast-root') as HTMLElement | null; if (!root) return;
  const all = [...root.children] as HTMLElement[]; const modal = document.querySelector<HTMLElement>('#modal-root .scrim:not(.is-leaving) .modal');
  const put = (s: Spot) => { for (const p of PROPS) root.style[p] = p in s ? `${s[p]}px` : modal ? (p === 'maxWidth' ? 'none' : 'auto') : ''; };
  all.forEach(el => el.classList.remove('is-waiting'));
  // Có hộp thì không trượt: đang trượt mà đo thì ra chỗ cũ, chọn sai bên
  root.style.transition = modal ? 'none' : '';
  if (!modal || !all.length) { for (const p of PROPS) root.style[p] = ''; return; }
  // offset*: không lệch theo hiệu ứng mở hộp. .scrim phủ cả cửa sổ và là gốc toạ độ
  const vw = innerWidth, vh = innerHeight; const w = modal.offsetWidth, h = modal.offsetHeight; const x = (vw - w) / 2, y = (vh - h) / 2;
  const edge = parseFloat(getComputedStyle(modal).borderTopWidth) || 0; const part = (sel: string) => modal.querySelector<HTMLElement>(sel)?.offsetHeight || 0;
  const top = y + edge + part('.modal-head'); const bottom = y + h - edge - part('.modal-foot');
  const fits = (s: Spot, room: number) => { put(s); return root.offsetHeight <= room; };
  /** keep: thông báo không được chờ (có Hoàn tác), chọn mép thân hộp che ít hơn kể cả khi chật */
  const spot = (keep = false): boolean => {
    if (x - 3 * GAP >= MIN_SIDE && fits({ right: 2 * GAP, bottom: 2 * GAP, maxWidth: x - 3 * GAP }, vh - 4 * GAP)) return true;
    const wide = { right: Math.max(GAP, (vw - Math.max(w, 400)) / 2), maxWidth: Math.min(400, vw - 2 * GAP) };
    if (fits({ ...wide, top: GAP }, y - 2 * GAP) || fits({ ...wide, bottom: GAP }, y - 2 * GAP)) return true;
    const inside = { left: x + GAP + edge, right: vw - x - w + GAP + edge }; const high = { ...inside, top: top + GAP }; const low = { ...inside, bottom: vh - bottom + GAP };
    if (!fits(low, (bottom - top) / 2 - GAP) && !keep) return false;
    const field = modal.contains(document.activeElement) && document.activeElement!.matches(FIELD) ? document.activeElement : null;
    // Số nút và ô bị che; ô đang gõ thì không được che
    const cost = (s: Spot) => { put(s); const r = root.getBoundingClientRect(); const hit = (e: Element) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top; };
      const n = [...modal.querySelectorAll('.modal-body :is(a, button, input, select, textarea, label)')].filter(hit).length; const body = modal.querySelector('.modal-body');
      // Mục bị che mà không cuộn ra được nữa (đã ở cuối hay đầu thân hộp) thì không bấm được: tránh trước
      const rest = !body ? 0 : s === low ? body.scrollHeight - body.scrollTop - body.clientHeight : body.scrollTop;
      return field && hit(field) ? Infinity : n && rest < r.height ? n + 1000 : n; };
    const a = cost(low), b = cost(high); if (a === Infinity && b === Infinity && !keep) return false;
    put(a <= b ? low : high); return true;
  };
  if (spot()) return;
  const waits = all.filter(el => !el.dataset.undo); waits.forEach(el => el.classList.add('is-waiting'));
  if (waits.length < all.length) spot(true);
}

export function initToastPlace() {
  const modals = $('#modal-root'), toasts = $('#toast-root'); if (!modals || !toasts) return;
  // Từ lúc nhấn tới lúc nhả chuột thông báo đứng yên: dời vào dưới con trỏ thì cú bấm rơi vào thông báo, nút trong hộp không nhận được
  let down = false, due = false;
  const ask = () => { if (down) due = true; else if (toasts.firstElementChild) place(); };
  const up = () => { if (down) setTimeout(() => { down = false; if (due) { due = false; ask(); } }); };
  addEventListener('pointerdown', () => { down = true; }, true); for (const ev of ['pointerup', 'pointercancel', 'dragend', 'blur']) addEventListener(ev, e => { if (ev !== 'blur' || e.target === window) up(); }, true);
  new MutationObserver(() => { if (toasts.firstElementChild) ask(); else place(); }).observe(toasts, { childList: true });
  // class: chỉ của hộp (mở, đang đóng); chọn một mục trong hộp không làm thông báo đổi chỗ
  new MutationObserver(list => { if (list.some(m => m.attributeName !== 'class' || (m.target as Element).matches('.scrim, .modal'))) ask(); }).observe(modals, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  // Cuộn xong trong hộp: mục khác nằm dưới thông báo, chọn lại chỗ ít che hơn
  let timer: ReturnType<typeof setTimeout>; modals.addEventListener('scroll', () => { clearTimeout(timer); timer = setTimeout(ask, 120); }, true);
  addEventListener('resize', ask); modals.addEventListener('focusin', e => { if ((e.target as Element).matches(FIELD)) ask(); });
}
