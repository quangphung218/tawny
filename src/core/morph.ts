import { Idiomorph } from 'idiomorph';
import { wireField } from '../overlays/fields';
import { selEnhance } from './select';

/* ---------- Vẽ lại bằng cách so khác DOM (idiomorph) thay cho gán innerHTML ----------
   Node không đổi được giữ nguyên: ô đang gõ, file ghi âm đang phát, mascot đang chuyển động, vị trí cuộn bên trong.
   Phần tử danh sách (ghi chú, việc, file ghi âm…) được khớp theo khoá nội dung chứ không theo vị trí,
   để xoá một dòng ở giữa thì chính dòng đó rời đi, các dòng khác giữ node của mình. */

/* Danh sách bản ghi: con trực tiếp được khớp theo khoá và có chuyển động khi thêm/xoá. Không gồm thẻ số liệu (.stats) vì nội dung là con số thay đổi. */
const ITEMS = '.list > *, .rec-list > *, .action-list > *, .timeline > *, .template-grid > *';
const LEAVE_MS = 400; // dự phòng khi animationend không tới (tab ẩn)

type Opts = { animate?: boolean };

function reducedMotion() { return !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
/* Góc nhìn của màn: màn ghi data-view (thư mục, bộ lọc, từ khoá đang chọn) lên .screen. Đổi góc nhìn là thay cả danh sách
   (T114): dòng cũ gỡ ngay, dòng mới hiện ngay, không mờ dần hay so le, để danh sách đổi trong một khung hình. Cùng góc nhìn
   mà dữ liệu đổi (tick một việc, xoá một dòng, hoàn tác) thì dòng vào/ra mới có chuyển động. */
function viewKey(root: ParentNode) { const el = root.querySelector('[data-view]'); return el ? el.getAttribute('data-view') : null; }

/* Khoá của một dòng: đường dẫn nó trỏ tới (ghi chú, file) cộng nhãn chính. Trùng khoá thì đánh số theo thứ tự xuất hiện. */
function itemKey(el: Element) {
  const href = el.getAttribute('href') || el.querySelector('[href]')?.getAttribute('href') || '';
  const label = ((el.querySelector('.check-text-main, strong') || el).textContent || '').trim();
  return href + '|' + label;
}
/* Gắn id tạm cho dòng chưa có id để idiomorph khớp đúng dòng; gỡ ngay sau khi so xong. */
function keyItems(root: ParentNode, ids: Map<string, string>) {
  const seen = new Map<string, number>();
  root.querySelectorAll(ITEMS).forEach(el => {
    if (el.hasAttribute('id')) return;
    const base = itemKey(el); const nth = (seen.get(base) || 0) + 1; seen.set(base, nth);
    const k = base + '#' + nth; let id = ids.get(k); if (!id) { id = 'mk-' + ids.size; ids.set(k, id); }
    el.setAttribute('id', id); el.setAttribute('data-mk', '');
  });
}
function unkeyItems(root: ParentNode) { root.querySelectorAll('[data-mk]').forEach(el => { el.removeAttribute('id'); el.removeAttribute('data-mk'); }); }

/* wireField (overlays/fields.ts) tự đặt id cho ô nhập, gợi ý và lỗi sau khi vẽ. HTML mới không có các id đó nên idiomorph
   không khớp được node cũ và sẽ tạo ô mới (mất focus). Gỡ trước khi so, nối lại sau khi so. */
const FIELD_CTL = 'input, select, textarea, [contenteditable="true"]';
function unwireFields(root: ParentNode) {
  root.querySelectorAll('.field').forEach(f => {
    const ctl = f.querySelector(FIELD_CTL); const id = ctl && ctl.getAttribute('id'); if (!id) return;
    f.querySelectorAll(`[id="${CSS.escape(id)}-hint"], [id="${CSS.escape(id)}-err"]`).forEach(x => x.removeAttribute('id'));
    if (id.startsWith('fld-')) ctl.removeAttribute('id');
  });
}

/* Dòng bị xoá: mờ đi ngắn rồi mới gỡ. Không nhận focus hay chuột, trình đọc màn hình bỏ qua. */
function leave(el: HTMLElement) {
  el.classList.remove('is-row-entering'); el.classList.add('is-row-leaving'); el.setAttribute('aria-hidden', 'true'); el.inert = true;
  const done = () => el.remove();
  el.addEventListener('animationend', done, { once: true }); setTimeout(done, LEAVE_MS);
}
const isTyping = (el: Element) => el === document.activeElement && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio'].includes(el.type)) || (el as HTMLElement).isContentEditable);

/* #69: trong div rời (chưa gắn vào trang) sel.labels rỗng, nên combobox vừa dựng không có aria-label và idiomorph gỡ tên của
   combobox đang hiện (Cài đặt vẽ lại thì 8 ô chọn mất tên). Lấy tên từ <label for> trong chính HTML mới. core/select.ts
   giữ nguyên văn prototype (tests/unit/select.test.ts) nên sửa ở đây. */
function nameDetachedBoxes(box: Element) {
  box.querySelectorAll<HTMLElement>('select.input + .sel-box:not([aria-label])').forEach(cb => {
    const sel = cb.previousElementSibling as HTMLSelectElement;
    if (sel.getAttribute('aria-label') || !sel.id) return;
    const lab = box.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
    const name = lab ? (lab.textContent || '').replace(/\s+/g, ' ').trim() : '';
    if (name) cb.setAttribute('aria-label', name);
  });
}

/** Cập nhật nội dung của root cho khớp html, chỉ đụng tới phần khác. animate: thêm/xoá dòng danh sách có chuyển động. */
export function morph(root: Element, html: string, { animate = false }: Opts = {}) {
  root.querySelectorAll('.is-row-leaving').forEach(el => el.remove()); // lần vẽ trước còn dòng đang rời: gỡ hẳn để không bị khớp nhầm
  const box = document.createElement('div'); box.innerHTML = html;
  // Ô chọn tự vẽ và ô gõ có gợi ý: HTML mới cũng phải có combobox như cây đang hiện, nếu không idiomorph gỡ nó đi rồi gắn lại (mất focus, đóng danh sách)
  selEnhance(box);
  nameDetachedBoxes(box);
  unwireFields(root);
  const ids = new Map<string, string>(); keyItems(root, ids); keyItems(box, ids);
  const motion = animate && !reducedMotion() && viewKey(root) === viewKey(box);
  Idiomorph.morph(root, Array.from(box.childNodes), {
    morphStyle: 'innerHTML',
    callbacks: {
      beforeNodeMorphed(old, next) {
        if (!(old instanceof Element) || !(next instanceof Element)) return true;
        // Ô đang gõ: giữ nguyên chữ và con trỏ
        if (isTyping(old) && !(old instanceof HTMLInputElement)) return false;
        // Mascot đã gắn và không đổi trạng thái: giữ để chuyển động không chạy lại
        if (old.classList.contains('mascot-slot') && old.firstElementChild && old.getAttribute('data-mascot') === next.getAttribute('data-mascot')) return false;
        // Vùng do code khác điền sau khi vẽ (trạng thái quyền, dung lượng, đồng hồ đo mic…): để code đó tự cập nhật
        if (old.hasAttribute('data-keep') && next.hasAttribute('data-keep')) return false;
        // Sơ đồ mermaid đã vẽ (media/view.ts fillMedia): HTML mới là khung rỗng. Cùng nguồn thì giữ hình đã vẽ (#230);
        // nguồn đổi thì so khác như thường và bỏ cờ để fillMedia vẽ lại
        if (old.classList.contains('mermaid-box')) {
          if ((old as any)._drawn && old.getAttribute('data-mermaid') === next.getAttribute('data-mermaid')) return false;
          delete (old as any)._drawn;
        }
        return true;
      },
      beforeAttributeUpdated(name, el) {
        if (name === 'value' && isTyping(el)) return false;
        // File ghi âm: src được gắn sau khi vẽ (blob URL), giữ để không dừng phát. Đổi sang file khác thì bỏ src cũ.
        if (el instanceof HTMLAudioElement) {
          if (name === 'src') return false;
          if (name === 'data-audio-id') { el.removeAttribute('src'); delete (el as any)._filled; }
        }
        // Ảnh, ảnh chụp, clip trong ghi chú (#230): src là blob URL do fillMedia gắn, HTML mới không có. Giữ src khi vẫn là file đó;
        // đổi sang file khác thì bỏ src cũ để fillMedia gắn lại
        if ((el instanceof HTMLImageElement || el instanceof HTMLVideoElement) && el.hasAttribute('data-media-id')) {
          if (name === 'src') return false;
          if (name === 'data-media-id') { el.removeAttribute('src'); delete (el as any)._filled; }
        }
        // Mục mở/đóng do người dùng bấm: giữ như đang thấy
        if (name === 'open' && el instanceof HTMLDetailsElement) return false;
        // Ô chọn / ô gõ có gợi ý đang mở danh sách: trạng thái mở do core/select.ts giữ, HTML mới luôn ghi là đóng
        if ((el.classList.contains('sel-box') || el.parentElement?.classList.contains('cmb')) && /^aria-(expanded|activedescendant|controls)$/.test(name)) return false;
        // Nút mở menu sổ (overlays/menu.ts) đang mở: trạng thái mở do menu giữ, HTML mới không có
        if (el.getAttribute('aria-haspopup') === 'menu' && /^aria-(expanded|controls)$/.test(name)) return false;
        return true;
      },
      beforeNodeRemoved(node) {
        if (motion && node instanceof HTMLElement && node.matches(ITEMS)) { leave(node); return false; }
        return true;
      },
      afterNodeAdded(node) {
        // Dòng mới, kể cả dòng nằm trong nhóm mới (nhóm ngày, nhóm việc) vừa được thêm cả cụm
        if (!motion || !(node instanceof HTMLElement)) return;
        if (node.matches(ITEMS)) node.classList.add('is-row-entering');
        node.querySelectorAll(ITEMS).forEach(el => el.classList.add('is-row-entering'));
      },
    },
  });
  unkeyItems(root);
  // Màn đã vào xong (chuyển động so le của .stagger chỉ dành cho lúc đổi màn): dòng thêm từ giờ không chờ nhịp so le nữa
  root.querySelectorAll('.stagger').forEach(el => el.classList.add('is-settled'));
  root.querySelectorAll('.field').forEach(wireField);
}
