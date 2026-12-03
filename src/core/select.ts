/* ---------- Ô CHỌN TỰ VẼ ----------
   Popup của <select> gốc do hệ điều hành vẽ, không theo được style app. Mỗi select.input có thêm một combobox ngay sau nó
   (chép class của select nên giữ cỡ và kiểu đang có). Select gốc vẫn ở đó, ẩn đi, làm nguồn giá trị: form, sự kiện change
   và code đọc/ghi .value giữ như cũ. Danh sách mở ra gắn vào <body> (position: fixed) để không bị khung cha cắt.
   Phần thân giữ đúng như bản trong docs/spec/index.html (không type, không import). */
import { t } from '../i18n';
const SEL_CHEV = '<svg class="sel-chev" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.5 4.25 6 7.75l3.5-3.5"></path></svg>';
const SEL_CHECK = '<svg class="sel-check" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 8.5l3 3 6-7"></path></svg>';
const SEL_MAX_H = 360;
let selSeq = 0;
let selCur = null; // danh sách đang mở: { sel, box, pop, active, obs }
let selTyped = ''; let selTypedAt = 0;

function selArr(list) { return Array.prototype.slice.call(list || []); }
function selFrom(t, css) { return t && t.closest ? t.closest(css) : null; }
function selOf(box) { const s = box && box.previousElementSibling; return s && s.tagName === 'SELECT' ? s : null; }
function selBoxOf(sel) { const b = sel && sel.nextElementSibling; return b && b.classList.contains('sel-box') ? b : null; }
function selAttr(el, name, v) { if (v === null || v === undefined || v === false) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== String(v)) el.setAttribute(name, String(v)); }
function selName(sel) {
  if (sel.getAttribute('aria-label')) return sel.getAttribute('aria-label');
  const lab = sel.labels && sel.labels[0];
  return lab ? (lab.textContent || '').replace(/\s+/g, ' ').trim() : sel.getAttribute('title') || '';
}
function selNorm(s) { return String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd'); }

/** Gắn combobox cho mọi select.input trong root (gọi lại nhiều lần không sao). */
export function selEnhance(root) {
  const list = root.matches && root.matches('select.input') ? [root] : selArr(root.querySelectorAll && root.querySelectorAll('select.input'));
  list.forEach(sel => {
    if (!selBoxOf(sel)) {
      sel.classList.add('sel-native'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');
      const box = document.createElement('div'); box.className = 'sel-box';
      if (sel.id) box.id = sel.id + '-cb';
      box.setAttribute('role', 'combobox'); box.setAttribute('aria-haspopup', 'listbox'); box.setAttribute('aria-expanded', 'false');
      sel.after(box);
    }
    selSync(sel);
    if (document.activeElement === sel) selBoxOf(sel).focus({ preventScroll: true });
  });
  cmbEnhance(root);
}
/** Cập nhật combobox theo select: chữ đang chọn, class, tên, trạng thái tắt/lỗi. Chỉ ghi phần khác để không gây vẽ lại thừa. */
function selSync(sel) {
  const box = selBoxOf(sel); if (!box) return;
  const cls = selArr(sel.classList).filter(c => c !== 'sel-native').concat('sel-box').join(' ');
  if (box.className !== cls) box.className = cls;
  const off = sel.disabled;
  selAttr(box, 'tabindex', off ? '-1' : '0'); selAttr(box, 'aria-disabled', off ? 'true' : null);
  selAttr(box, 'aria-label', selName(sel) || null); selAttr(box, 'title', sel.getAttribute('title'));
  ['aria-describedby', 'aria-invalid', 'aria-required'].forEach(a => selAttr(box, a, sel.getAttribute(a)));
  if (!box.querySelector(':scope > .sel-text')) box.innerHTML = '<span class="sel-text"><span class="sel-val"></span><span class="sel-size" aria-hidden="true"></span></span>' + SEL_CHEV;
  const opts = selArr(sel.options).filter(o => !o.hidden);
  const cur = sel.options[sel.selectedIndex];
  const val = box.querySelector('.sel-val'); const text = cur ? cur.label : '';
  if (val.textContent !== text) val.textContent = text;
  // Chữ của mọi lựa chọn nằm chồng, ẩn: ô rộng bằng lựa chọn dài nhất như select gốc, không co giãn khi đổi giá trị
  const size = box.querySelector('.sel-size'); const labels = opts.map(o => o.label);
  if (selArr(size.children).map(c => c.textContent).join('\n') !== labels.join('\n')) {
    size.textContent = '';
    labels.forEach(t => { const s = document.createElement('span'); s.textContent = t; size.append(s); });
  }
}

function selOpen(box, at = '') {
  const sel = selOf(box); if (!sel || sel.disabled || !sel.options.length) return;
  selClose(false); cmbClose();
  const pop = document.createElement('div');
  pop.className = 'sel-pop'; pop.id = (box.id || 'sel-' + (++selSeq)) + '-lb';
  pop.setAttribute('role', 'listbox'); pop.tabIndex = -1;
  if (box.getAttribute('aria-label')) pop.setAttribute('aria-label', box.getAttribute('aria-label'));
  pop.addEventListener('mousemove', e => { const o = selFrom(e.target, '.sel-opt'); if (o && selCur && +o.dataset.i !== selCur.active) selMove(+o.dataset.i, true); });
  selCur = { sel, box, pop, active: -1, obs: null };
  selFill();
  document.body.append(pop);
  box.setAttribute('aria-expanded', 'true'); box.setAttribute('aria-controls', pop.id);
  selPlace();
  const idx = selIdx();
  selMove(at === 'first' ? idx[0] : at === 'last' ? idx[idx.length - 1] : idx.includes(sel.selectedIndex) ? sel.selectedIndex : idx[0]);
  // Danh sách lựa chọn đổi khi đang mở (vẽ lại, cắm micro mới…): dựng lại, giữ mục đang đứng
  selCur.obs = new MutationObserver(selRefresh);
  selCur.obs.observe(sel, { childList: true, subtree: true, attributes: true, characterData: true });
  if (document.activeElement !== box) box.focus({ preventScroll: true });
}
function selClose(focus) {
  const c = selCur; if (!c) return; selCur = null;
  if (c.obs) c.obs.disconnect();
  c.pop.remove();
  c.box.setAttribute('aria-expanded', 'false'); c.box.removeAttribute('aria-activedescendant'); c.box.removeAttribute('aria-controls');
  if (focus && c.box.isConnected) c.box.focus({ preventScroll: true });
}
function selFill() {
  const { sel, pop } = selCur; pop.textContent = '';
  const add = (o, parent) => {
    if (o.hidden) return;
    const el = document.createElement('div');
    el.className = 'sel-opt'; el.id = pop.id + '-' + o.index; el.dataset.i = String(o.index);
    el.setAttribute('role', 'option'); el.setAttribute('aria-selected', String(o.index === sel.selectedIndex));
    if (o.disabled) el.setAttribute('aria-disabled', 'true');
    el.innerHTML = SEL_CHECK;
    const t = document.createElement('span'); t.className = 'sel-opt-text'; t.textContent = o.label; el.append(t);
    // Nhãn phụ (data-hint trên <option>), ví dụ "Trên máy"
    if (o.dataset.hint) { const h = document.createElement('span'); h.className = 'sel-hint'; h.textContent = o.dataset.hint; el.append(h); }
    parent.append(el);
  };
  selArr(sel.children).forEach((c, gi) => {
    if (c.tagName === 'OPTION') { add(c, pop); return; }
    if (c.tagName !== 'OPTGROUP') return;
    const g = document.createElement('div'); g.className = 'sel-grp'; g.setAttribute('role', 'group');
    const head = document.createElement('div'); head.className = 'sel-group'; head.id = pop.id + '-g' + gi; head.textContent = c.label;
    g.setAttribute('aria-labelledby', head.id); g.append(head);
    selArr(c.children).forEach(o => { if (o.tagName === 'OPTION') add(o, g); });
    pop.append(g);
  });
}
function selRefresh() {
  if (!selCur) return;
  const { sel, pop } = selCur; const was = sel.options[selCur.active]; const top = pop.scrollTop;
  selFill(); pop.scrollTop = top;
  const i = was && was.parentNode ? was.index : sel.selectedIndex; const idx = selIdx();
  selMove(idx.includes(i) ? i : idx[0], true); selPlace();
}
/** Đặt danh sách dưới ô; gần đáy cửa sổ mà phía trên rộng hơn thì lật lên trên. */
function selPlace(c = selCur) {
  const { box, pop } = c; const r = box.getBoundingClientRect();
  const vw = document.documentElement.clientWidth; const vh = window.innerHeight; const gap = 6; const edge = 8;
  const top = pop.scrollTop;
  pop.style.minWidth = r.width + 'px'; pop.style.maxHeight = 'none'; pop.style.left = '0px'; pop.style.top = '0px'; pop.style.bottom = '';
  const need = pop.offsetHeight; const w = pop.offsetWidth;
  const below = vh - r.bottom - gap - edge; const above = r.top - gap - edge;
  const up = need > below && above > below;
  pop.style.maxHeight = Math.max(Math.min(need, up ? above : below, SEL_MAX_H), 96) + 'px';
  pop.style.left = Math.max(edge, Math.min(r.left, vw - w - edge)) + 'px';
  if (up) { pop.style.top = ''; pop.style.bottom = (vh - r.top + gap) + 'px'; } else pop.style.top = (r.bottom + gap) + 'px';
  pop.classList.toggle('is-up', up);
  pop.scrollTop = top;
}
/** Chỉ số (theo select.options) của các lựa chọn bấm được, theo thứ tự hiện. */
function selIdx() {
  return selArr(selCur.pop.querySelectorAll('.sel-opt:not([aria-disabled="true"])')).map(o => +o.dataset.i);
}
function selMove(i, noScroll = false) {
  const { pop, box } = selCur; let cur = null;
  pop.querySelectorAll('.sel-opt').forEach(o => { const on = +o.dataset.i === i; o.classList.toggle('is-active', on); if (on) cur = o; });
  if (!cur) return;
  selCur.active = i; box.setAttribute('aria-activedescendant', cur.id);
  if (noScroll) return;
  const t = cur.offsetTop; const b = t + cur.offsetHeight;
  if (t < pop.scrollTop) pop.scrollTop = t - 6; else if (b > pop.scrollTop + pop.clientHeight) pop.scrollTop = b - pop.clientHeight + 6;
}
function selStep(n) {
  const idx = selIdx(); const at = idx.indexOf(selCur.active);
  return idx[Math.max(0, Math.min(idx.length - 1, (at < 0 ? 0 : at) + n))];
}
function selPick(i) {
  const c = selCur; if (!c) return; const sel = c.sel;
  selClose(true);
  const o = sel.options[i]; if (!o || o.disabled || sel.selectedIndex === i) return;
  sel.selectedIndex = i; selSync(sel);
  sel.dispatchEvent(new Event('input', { bubbles: true }));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
/** Gõ chữ để nhảy: gõ liền nhau là tìm theo cả cụm, gõ lại một chữ là đi vòng qua các mục cùng chữ đầu. Không phân biệt dấu. */
function selType(ch, from) {
  const now = Date.now(); selTyped = (now - selTypedAt > 600 ? '' : selTyped) + selNorm(ch); selTypedAt = now;
  const opts = selArr(selCur.sel.options).filter(o => !o.disabled && !o.hidden);
  const same = selTyped.split('').every(x => x === selTyped[0]);
  const q = same ? selTyped[0] : selTyped;
  const start = opts.findIndex(o => o.index === from);
  const order = opts.slice(start + (same ? 1 : 0)).concat(opts.slice(0, start + (same ? 1 : 0)));
  const hit = order.find(o => selNorm(o.label).startsWith(q));
  return hit ? hit.index : -1;
}
function selKey(e) {
  const box = selFrom(e.target, '.sel-box'); if (!box || e.ctrlKey || e.metaKey || box.getAttribute('aria-disabled') === 'true') return;
  const k = e.key; const open = selCur && selCur.box === box; let done = true;
  const printable = k.length === 1 && !e.altKey;
  if (!open) {
    if (k === 'Enter' || k === ' ' || k === 'ArrowDown' || k === 'ArrowUp') selOpen(box);
    else if (k === 'Home') selOpen(box, 'first');
    else if (k === 'End') selOpen(box, 'last');
    else if (printable) { selOpen(box); if (selCur) { const j = selType(k, selCur.active); if (j >= 0) selMove(j); } }
    else done = false;
  } else if (k === 'ArrowDown') selMove(selStep(1));
  else if (k === 'ArrowUp') { if (e.altKey) selPick(selCur.active); else selMove(selStep(-1)); }
  else if (k === 'Home') selMove(selIdx()[0]);
  else if (k === 'End') { const idx = selIdx(); selMove(idx[idx.length - 1]); }
  else if (k === 'PageDown') selMove(selStep(8));
  else if (k === 'PageUp') selMove(selStep(-8));
  else if (k === 'Enter' || (k === ' ' && !(selTyped && Date.now() - selTypedAt < 600))) selPick(selCur.active);
  else if (k === 'Escape') selClose(true);
  else if (k === 'Tab') { selClose(false); done = false; }
  else if (printable) { const j = selType(k, selCur.active); if (j >= 0) selMove(j); }
  else done = false;
  // Phím đã dùng không đi tiếp tới phím tắt của app (N, R, C…) hay Esc đóng hộp thoại
  if (done) { e.preventDefault(); e.stopPropagation(); }
}
function selDown(e) {
  if (!selCur) return;
  if (selCur.pop.contains(e.target)) { e.preventDefault(); return; } // giữ focus ở ô
  if (!selCur.box.contains(e.target)) selClose(false);
}
function selClick(e) {
  const opt = selFrom(e.target, '.sel-opt');
  if (opt && selCur && selCur.pop.contains(opt)) { if (opt.getAttribute('aria-disabled') !== 'true') selPick(+opt.dataset.i); return; }
  const box = selFrom(e.target, '.sel-box'); if (!box || box.getAttribute('aria-disabled') === 'true') return;
  if (selCur && selCur.box === box) selClose(true); else selOpen(box);
}
/** Focus vào select ẩn (nhãn for=, code gọi .focus() sau khi vẽ): chuyển sang combobox. */
function selFocus(e) {
  const t = e.target; if (!t || t.tagName !== 'SELECT' || !t.classList.contains('sel-native')) return;
  const box = selBoxOf(t); if (box && box.tabIndex >= 0) box.focus({ preventScroll: true });
}
function selBlur(e) {
  if (!selCur || e.target !== selCur.box) return;
  if (e.relatedTarget && selCur.pop.contains(e.relatedTarget)) return;
  // Ô bị vẽ lại thay node thì selWatch mở lại ở node mới; chỉ đóng khi focus thật sự đi chỗ khác
  if (selCur.box.isConnected) selClose(false);
}
function selWatch(muts) {
  muts.forEach(m => {
    if (m.type === 'childList') m.addedNodes.forEach(n => { if (n.nodeType === 1) selEnhance(n); });
    const s = selFrom(m.target, 'select.sel-native'); if (s) selSync(s);
  });
  // Đang mở mà ô bị thay node: mở lại ở ô mới cùng id, giữ mục đang đứng
  if (selCur && !selCur.box.isConnected) {
    const id = selCur.box.id; const at = selCur.active; const top = selCur.pop.scrollTop;
    selClose(false);
    const nb = id && document.getElementById(id);
    if (nb) { selOpen(nb); if (selCur) { if (selIdx().includes(at)) selMove(at, true); selCur.pop.scrollTop = top; } }
  }
  if (cmbCur && !cmbCur.inp.isConnected) cmbClose();
}

/* ---------- Ô GÕ CÓ GỢI Ý (input list=) ----------
   Gợi ý của <datalist> cũng do trình duyệt vẽ và mũi tên của nó lệch tâm. Mỗi input.input[list] được bọc trong .cmb cùng
   một nút mũi tên; thuộc tính list chuyển sang data-list để tắt popup gốc, <datalist> vẫn là nguồn gợi ý. Ô vẫn gõ tự do,
   danh sách lọc theo chữ gõ, nút mũi tên mở cả danh sách. Danh sách dùng chung style với ô chọn ở trên. */
let cmbCur = null; // danh sách gợi ý đang mở: { inp, btn, box, pop, opts, active, obs }
let cmbPicking = false;

function cmbEnhance(root) {
  const list = root.matches && root.matches('input.input[list]') ? [root] : selArr(root.querySelectorAll && root.querySelectorAll('input.input[list]'));
  list.forEach(inp => {
    const had = document.activeElement === inp;
    inp.dataset.list = inp.getAttribute('list'); inp.removeAttribute('list');
    inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-expanded', 'false'); inp.setAttribute('autocomplete', 'off');
    const wrap = document.createElement('span'); wrap.className = 'cmb';
    inp.before(wrap); wrap.append(inp);
    wrap.insertAdjacentHTML('beforeend', '<button type="button" class="cmb-btn" tabindex="-1" aria-label="' + t('core.select.openSuggestions') + '" aria-expanded="false">' + SEL_CHEV + '</button>');
    if (had) inp.focus({ preventScroll: true });
  });
}
function cmbInputOf(t) { const w = selFrom(t, '.cmb'); const inp = w && w.querySelector(':scope > input[data-list]'); return inp || null; }
function cmbData(inp) {
  const dl = inp.dataset.list && document.getElementById(inp.dataset.list);
  return dl ? selArr(dl.querySelectorAll('option')).map(o => ({ value: o.value, label: o.label && o.label !== o.value ? o.label : '' })).filter(o => o.value) : [];
}
/** Mở danh sách. all: hiện mọi gợi ý (nút mũi tên, phím mũi tên); không thì lọc theo chữ đang gõ. */
function cmbOpen(inp, all, at = null) {
  if (inp.disabled || inp.readOnly) return;
  const q = selNorm(inp.value.trim());
  const opts = cmbData(inp).filter(o => all || !q || selNorm(o.value + ' ' + o.label).includes(q));
  if (!opts.length) { cmbClose(); return; }
  if (!cmbCur || cmbCur.inp !== inp) {
    selClose(false); cmbClose();
    const pop = document.createElement('div');
    pop.className = 'sel-pop'; pop.id = (inp.id || 'cmb-' + (++selSeq)) + '-lb';
    pop.setAttribute('role', 'listbox'); pop.tabIndex = -1;
    if (inp.labels && inp.labels[0]) pop.setAttribute('aria-label', (inp.labels[0].textContent || '').replace(/\s+/g, ' ').trim());
    pop.addEventListener('mousemove', e => { const o = selFrom(e.target, '.sel-opt'); if (o && cmbCur && +o.dataset.i !== cmbCur.active) cmbMove(+o.dataset.i, true); });
    const btn = inp.parentNode.querySelector(':scope > .cmb-btn');
    cmbCur = { inp, btn, box: inp.parentNode, pop, opts: [], active: -1, obs: null };
    document.body.append(pop);
    inp.setAttribute('aria-expanded', 'true'); inp.setAttribute('aria-controls', pop.id);
    if (btn) { btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('aria-controls', pop.id); }
    // Gợi ý đổi khi đang mở (vẽ lại sau khi đổi nhà cung cấp…): dựng lại theo chữ đang gõ
    const dl = document.getElementById(inp.dataset.list);
    if (dl) { cmbCur.obs = new MutationObserver(() => { if (cmbCur && cmbCur.inp === inp) cmbOpen(inp, false); }); cmbCur.obs.observe(dl, { childList: true, subtree: true, attributes: true }); }
  }
  cmbCur.opts = opts; cmbFill(); selPlace(cmbCur);
  cmbMove(at === 'cur' ? Math.max(0, opts.findIndex(o => o.value === inp.value)) : at === 'last' ? opts.length - 1 : at);
}
function cmbClose() {
  const c = cmbCur; if (!c) return; cmbCur = null;
  if (c.obs) c.obs.disconnect();
  c.pop.remove();
  ['aria-activedescendant', 'aria-controls'].forEach(a => c.inp.removeAttribute(a));
  c.inp.setAttribute('aria-expanded', 'false');
  if (c.btn) { c.btn.setAttribute('aria-expanded', 'false'); c.btn.removeAttribute('aria-controls'); }
}
function cmbFill() {
  const { inp, pop, opts } = cmbCur; pop.textContent = ''; pop.scrollTop = 0;
  opts.forEach((o, i) => {
    const el = document.createElement('div');
    el.className = 'sel-opt'; el.id = pop.id + '-' + i; el.dataset.i = String(i);
    el.setAttribute('role', 'option'); el.setAttribute('aria-selected', String(o.value === inp.value));
    el.innerHTML = SEL_CHECK;
    const t = document.createElement('span'); t.className = 'sel-opt-text'; t.textContent = o.value; el.append(t);
    if (o.label) { const h = document.createElement('span'); h.className = 'sel-hint'; h.textContent = o.label; el.append(h); }
    pop.append(el);
  });
}
function cmbMove(i, noScroll = false) {
  const { pop, inp } = cmbCur; let cur = null;
  pop.querySelectorAll('.sel-opt').forEach(o => { const on = +o.dataset.i === i; o.classList.toggle('is-active', on); if (on) cur = o; });
  cmbCur.active = cur ? i : -1;
  if (!cur) { inp.removeAttribute('aria-activedescendant'); return; }
  inp.setAttribute('aria-activedescendant', cur.id);
  if (noScroll) return;
  const t = cur.offsetTop; const b = t + cur.offsetHeight;
  if (t < pop.scrollTop) pop.scrollTop = t - 6; else if (b > pop.scrollTop + pop.clientHeight) pop.scrollTop = b - pop.clientHeight + 6;
}
function cmbPick(i) {
  const c = cmbCur; if (!c) return; const o = c.opts[i];
  cmbClose(); if (!o) return;
  if (document.activeElement !== c.inp) c.inp.focus({ preventScroll: true });
  if (c.inp.value === o.value) return;
  c.inp.value = o.value;
  const end = o.value.length; try { c.inp.setSelectionRange(end, end); } catch (e) { /* kiểu ô không hỗ trợ con trỏ */ }
  cmbPicking = true;
  c.inp.dispatchEvent(new Event('input', { bubbles: true }));
  c.inp.dispatchEvent(new Event('change', { bubbles: true }));
  cmbPicking = false;
}
function cmbKey(e) {
  const inp = e.target; if (!inp || !inp.dataset || !inp.dataset.list || e.ctrlKey || e.metaKey) return;
  const k = e.key; const open = cmbCur && cmbCur.inp === inp; let done = true;
  if (!open) {
    if (k === 'ArrowDown') cmbOpen(inp, true, e.altKey ? null : 'cur');
    else if (k === 'ArrowUp' && !e.altKey) cmbOpen(inp, true, 'last');
    else done = false;
  } else if (k === 'ArrowDown') cmbMove(Math.min(cmbCur.opts.length - 1, cmbCur.active + 1));
  else if (k === 'ArrowUp') { if (e.altKey) cmbClose(); else cmbMove(Math.max(0, cmbCur.active - 1)); }
  else if (k === 'PageDown') cmbMove(Math.min(cmbCur.opts.length - 1, cmbCur.active + 8));
  else if (k === 'PageUp') cmbMove(Math.max(0, cmbCur.active - 8));
  else if (k === 'Enter' && cmbCur.active >= 0) cmbPick(cmbCur.active);
  else if (k === 'Escape') cmbClose();
  else { if (k === 'Enter' || k === 'Tab') cmbClose(); done = false; } // Enter không có mục đang đứng: gửi form như ô thường; Tab: giữ chữ đang gõ
  // Phím đã dùng không đi tiếp (Esc đóng hộp thoại, phím tắt của app)
  if (done) { e.preventDefault(); e.stopPropagation(); }
}
function cmbInput(e) {
  const inp = e.target; if (cmbPicking || !inp || !inp.dataset || !inp.dataset.list || document.activeElement !== inp) return;
  cmbOpen(inp, false);
}
function cmbDown(e) {
  if (cmbCur && cmbCur.pop.contains(e.target)) { e.preventDefault(); return; } // giữ focus ở ô
  const btn = selFrom(e.target, '.cmb-btn');
  if (btn) { e.preventDefault(); return; } // bấm nút mũi tên không lấy focus khỏi ô
  if (cmbCur && !cmbCur.box.contains(e.target)) cmbClose();
}
function cmbClick(e) {
  const opt = selFrom(e.target, '.sel-opt');
  if (opt && cmbCur && cmbCur.pop.contains(opt)) { cmbPick(+opt.dataset.i); return; }
  const btn = selFrom(e.target, '.cmb-btn'); const inp = btn && cmbInputOf(btn); if (!inp) return;
  if (cmbCur && cmbCur.inp === inp) cmbClose(); else { inp.focus({ preventScroll: true }); cmbOpen(inp, true); }
}
function cmbBlur(e) {
  if (!cmbCur || e.target !== cmbCur.inp) return;
  if (e.relatedTarget && (cmbCur.pop.contains(e.relatedTarget) || cmbCur.box.contains(e.relatedTarget))) return;
  if (cmbCur.inp.isConnected) cmbClose();
}

document.addEventListener('keydown', selKey, true);
document.addEventListener('keydown', cmbKey, true);
document.addEventListener('mousedown', selDown, true);
document.addEventListener('mousedown', cmbDown, true);
document.addEventListener('click', selClick);
document.addEventListener('click', cmbClick);
document.addEventListener('input', cmbInput);
document.addEventListener('focusin', selFocus);
document.addEventListener('focusout', selBlur);
document.addEventListener('focusout', cmbBlur);
window.addEventListener('resize', () => { if (selCur) selPlace(); if (cmbCur) selPlace(cmbCur); });
window.addEventListener('scroll', e => { if (selCur && e.target !== selCur.pop) selPlace(); if (cmbCur && e.target !== cmbCur.pop) selPlace(cmbCur); }, true);
new MutationObserver(selWatch).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['selected', 'disabled', 'label', 'hidden', 'title', 'aria-label', 'aria-describedby', 'aria-invalid', 'aria-required', 'class'] });
selEnhance(document);
