import { $, $$, esc, icon, setText } from '../core/dom';
import { morph } from '../core/morph';
import { fmtBytes, fmtTimer } from '../core/format';
import { rec } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { save, saveSoon } from '../data/save';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { showMine } from '../screens/editor';
import { pickCaptureSource } from './picker';
import { addMedia, addShot, hasPreview, removeShots, IMAGE_TYPES, mediaRefs, mediaURL, mediaUsage, mermaidBlocks, slideOf } from './store';

/* ---------- Ảnh và sơ đồ trong ghi chú (#58): khung xem trước dưới ô ghi chú tay, dán/kéo thả ảnh, chụp màn hình ----------
   Khung xem trước chỉ có khi ghi chú có ảnh, ảnh chụp hay khối ```mermaid, nên màn ghi chú của dữ liệu mẫu không đổi. */

/** Khung xem trước: ảnh theo thứ tự trong ghi chú tay, sơ đồ mermaid, rồi ảnh chụp màn hình kèm mốc */
export function previewHtml(n: Note): string {
  if (!hasPreview(n)) return '';
  const imgs = mediaRefs(n.raw).map(r => `<figure class="media-fig" data-part="pics"><img data-media-id="${esc(r.id)}" alt="${esc(r.caption || t('media.caption.default'))}" loading="lazy"><figcaption class="small muted">${esc(r.caption)}</figcaption></figure>`);
  const dias = mermaidBlocks(n.raw).map((src, i) => `<figure class="media-fig media-diagram" aria-label="${t('media.diagram.label')} ${i + 1}"><div class="mermaid-box" data-mermaid="${esc(src)}"></div></figure>`);
  const shots = (n.shots || []).map(s => `<figure class="media-fig media-shot${s.kind === 'video' ? ' media-clip' : ''}" data-part="shots">${s.kind === 'video'
    ? `<video data-media-id="${esc(s.id)}" controls preload="metadata" aria-label="${esc(t('media.clip.open', { time: fmtTimer(s.t) }))}"></video>`
    : `<img data-media-id="${esc(s.id)}" alt="${esc(t('media.shot.open', { time: fmtTimer(s.t) }))}" loading="lazy">`}<figcaption class="small muted">${n.audio ? `<button class="t-seek" data-action="seek" data-t="${esc(s.t)}">${icon('play', 'icon icon-xs')}${fmtTimer(s.t)}</button>` : `<span class="t-seek is-static">${fmtTimer(s.t)}</span>`}<button class="btn btn-icon btn-sm btn-ghost" data-action="shot-del" data-note="${esc(n.id)}" data-id="${esc(s.id)}" aria-label="${esc(t(s.kind === 'video' ? 'media.clip.del' : 'media.shot.del', { time: fmtTimer(s.t) }))}">${icon('trash', 'icon icon-sm')}</button></figcaption></figure>`);
  // Ảnh tự chụp (#266): số ảnh và nút xoá hết, không đụng ảnh chụp tay
  const auto = (n.shots || []).filter(s => s.auto).length;
  const autoRow = auto ? `<div class="media-auto small"><span class="muted">${t('media.auto.kept', { count: auto })}</span><button class="btn btn-sm btn-ghost" data-action="shots-auto-clear" data-note="${esc(n.id)}">${icon('trash', 'icon icon-sm')}${t('media.auto.clear')}</button></div>` : '';
  return `<div class="media-preview" role="group" aria-label="${t('media.preview.label')}" data-note="${esc(n.id)}" data-sig="${esc(previewSig(n))}">${[...imgs, ...dias, autoRow, ...shots].join('')}</div>`;
}
/** Dấu của nội dung khung xem trước: đổi khi ảnh, sơ đồ hay ảnh chụp đổi; gõ chữ thường không đổi */
export function previewSig(n: Note): string { return JSON.stringify([mediaRefs(n.raw), mermaidBlocks(n.raw), (n.shots || []).map(s => s.id)]); }

/** Vẽ lại riêng khung xem trước (sau khi dán ảnh, gõ ghi chú) mà không vẽ lại ô ghi chú đang gõ */
export function refreshPreview(n: Note) {
  const area = $('#notes-area'); if (!area || area.dataset.note !== n.id) return;
  const old = $('.media-preview'); const html = previewHtml(n);
  if (old) { if (!html) old.remove(); else if (old.dataset.sig !== previewSig(n)) patchPreview(old, html); }
  else if (html) area.insertAdjacentHTML('afterend', html);
  void fillMedia();
}
/** So khác tại chỗ: ảnh tự chụp tới bất cứ lúc nào (#266), nút đang focus và clip đang phát phải giữ nguyên */
function patchPreview(old: HTMLElement, html: string) {
  const box = document.createElement('div'); box.innerHTML = html; const nu = box.firstElementChild as HTMLElement;
  morph(old, nu.innerHTML); old.dataset.sig = nu.dataset.sig;
}
/** Chữ ghi chú vừa đổi: vẽ lại khung xem trước chỉ khi ảnh hay sơ đồ đổi (so dấu với khung đang hiện) */
export function onRawChanged(n: Note) {
  const old = $('.media-preview');
  if ((old ? old.dataset.sig : '') === (hasPreview(n) ? previewSig(n) : '')) return;
  refreshPreview(n);
}

/** Gắn file vào ảnh và vẽ sơ đồ trong khung xem trước. Gọi sau mỗi lần vẽ màn ghi chú (router afterRender).
    #230: nạp lại theo thuộc tính src, không theo cờ trên node: lần vẽ lại (Idiomorph) giữ node cũ nhưng có thể gỡ src.
    URL của mỗi ảnh lấy từ bộ nhớ đệm của mediaURL, nên gắn lại không đọc blob lần nữa và không tạo object URL mới. */
export async function fillMedia() {
  for (const img of $$('img[data-media-id], video[data-media-id]') as (HTMLImageElement | HTMLVideoElement)[]) {
    const id = img.dataset.mediaId!;
    if (img.getAttribute('src') || (img as any)._filling === id) continue; (img as any)._filling = id;
    const url = await mediaURL(id);
    (img as any)._filling = null;
    if (img.dataset.mediaId !== id) continue; // đã đổi sang ảnh khác trong lúc chờ: lần gọi sau gắn ảnh đó
    if (url) { img.src = url; continue; }
    const miss = document.createElement('span'); miss.className = 'small muted media-missing'; miss.textContent = t('media.preview.missing');
    img.replaceWith(miss);
  }
  // Sơ đồ: vẽ khung đang rỗng (lần vẽ lại màn có thể làm rỗng khung đã vẽ), trừ khung đang vẽ dở
  const boxes = ($$('.mermaid-box[data-mermaid]') as HTMLElement[]).filter(b => !(b as any)._drawing && !b.hasChildNodes());
  boxes.forEach(b => { (b as any)._drawing = true; });
  if (boxes.length) await drawDiagrams(boxes);
}

/* Mermaid nạp lúc cần (chunk riêng, không tải gì từ mạng). securityLevel strict: nhãn không chạy script, không có link. */
let mermaidLib: Promise<any> | null = null;
let seq = 0;
async function drawDiagrams(boxes: HTMLElement[]) {
  if (!mermaidLib) mermaidLib = import('mermaid').then(m => { const mm = m.default; mm.initialize({ startOnLoad: false, securityLevel: 'strict', theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'default' }); return mm; });
  let mm: any;
  try { mm = await mermaidLib; } catch { boxes.forEach(b => { b.textContent = t('media.diagram.fail'); (b as any)._drawing = false; }); return; }
  for (const b of boxes) {
    try { const { svg } = await mm.render('tawny-mmd-' + (++seq), b.dataset.mermaid); b.innerHTML = svg; b.classList.add('is-drawn'); }
    catch { b.textContent = t('media.diagram.fail'); b.classList.add('is-failed'); document.querySelectorAll('[id^="dtawny-mmd-"]').forEach(x => x.remove()); }
    (b as any)._drawing = false;
  }
}

/** Chèn chữ vào ô ghi chú tại con trỏ, cập nhật n.raw và hẹn lưu như khi gõ */
export function insertIntoNotes(area: HTMLTextAreaElement, n: Note, text: string) {
  const s = area.selectionStart ?? area.value.length; const e = area.selectionEnd ?? s;
  const before = area.value.slice(0, s); const pre = before && !before.endsWith('\n') ? '\n' : '';
  const ins = `${pre}${text}\n`;
  area.setRangeText(ins, s, e, 'end');
  n.raw = area.value; saveSoon({ id: n.id, field: 'raw', value: n.raw });
  onRawChanged(n);
}
/** Lưu các ảnh PNG/JPEG vừa dán, thả hay chọn rồi chèn link vào ô ghi chú. Trả số ảnh đã thêm. */
export async function addImages(n: Note, files: File[], area: HTMLTextAreaElement | null): Promise<number> {
  const imgs = files.filter(f => IMAGE_TYPES.includes(f.type));
  if (!imgs.length) { if (files.length) toast(t('media.add.type'), 'error', 3500); return 0; }
  let added = 0;
  for (const f of imgs) {
    const caption = (f.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[[\]\n]/g, ' ').trim() || t('media.caption.default');
    try {
      const id = await addMedia(n, f, { caption });
      const link = `![${caption}](media:${id})`;
      if (area && area.isConnected && area.dataset.note === n.id) insertIntoNotes(area, n, link);
      else { n.raw = (n.raw.replace(/\s+$/, '') + (n.raw.trim() ? '\n\n' : '') + link + '\n'); save(); }
      added++;
    } catch { toast(t('media.add.fail'), 'error', 3500); }
  }
  if (added) { save(); toast(t('media.add.saved'), 'success', 2500); }
  return added;
}
/** Chọn ảnh từ máy (menu … › Chèn ảnh) */
export function pickImages(noteId: string) {
  const n = noteById(noteId); if (!n) return;
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = IMAGE_TYPES.join(','); inp.multiple = true;
  inp.addEventListener('change', () => { showMine(n); void addImages(n, [...(inp.files || [])], $('#notes-area') as HTMLTextAreaElement | null); });
  inp.click();
}

/** Chụp một khung hình màn hình đang ghi (#58) và gắn vào mốc giây hiện tại của bản ghi. Trình duyệt hỏi chọn màn hình,
    cửa sổ hay tab; bản desktop mở hộp chọn của app (src/media/picker.ts, #125). */
export async function captureScreen(noteId: string) {
  const n = noteById(noteId); if (!n) return;
  const at = Math.max(0, Math.round(rec.active && rec.noteId === n.id ? rec.seconds : 0));
  // Desktop: hộp chọn màn hình hay cửa sổ (#125); huỷ thì không chụp, không báo lỗi
  if (!(await pickCaptureSource())) return;
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    const blob = await frameOf(stream);
    await saveShot(noteId, blob, at);
  } catch { toast(t('media.shot.fail'), 'error', 3500); }
  finally { stream?.getTracks().forEach(tr => tr.stop()); }
}
/** Lưu ảnh chụp hay clip vào ghi chú (addShot lấy lại ghi chú sau khi ghi kho), vẽ lại khung xem trước, báo đã lưu */
async function saveShot(noteId: string, blob: Blob, at: number) {
  const video = blob.type.startsWith('video/');
  const id = await addShot(noteId, blob, at, t(video ? 'media.clip.caption' : 'media.shot.caption', { time: fmtTimer(at) }));
  const n = id && noteById(noteId); if (!n) return;
  refreshPreview(n);
  toast(t(video ? 'media.clip.saved' : 'media.shot.saved', { time: fmtTimer(at) }), 'success', 2500);
}
/** Phím chụp toàn cục của bản desktop (electron/shortcut.ts createShotShortcut): tiến trình chính đã chụp màn hình chính
    và gửi PNG. Chỉ lưu khi đang ghi, vào ghi chú đang ghi, tại mốc giây của bản ghi; không đang ghi thì bỏ qua. */
export async function onDesktopShot(r: { ok: true; png: Uint8Array } | { ok: false; error: string }) {
  if (!rec.active || !rec.noteId) return;
  if (r.ok === false) { toast(r.error === 'permission' ? t('media.shot.permission') : t('media.shot.fail'), 'error', 5000); return; }
  const at = Math.max(0, Math.round(rec.seconds));
  try { await saveShot(rec.noteId, new Blob([r.png as BlobPart], { type: 'image/png' }), at); } catch { toast(t('media.shot.fail'), 'error', 3500); }
}

/** Nút xoá trên từng ảnh chụp, clip */
export function confirmDeleteShot(n: Note, id: string) {
  const s = (n.shots || []).find(x => x.id === id); if (!s) return;
  // Trong lúc hộp hỏi đang mở, slide có thể hiện thêm dòng và ảnh được thay bằng bản mới: xoá theo mã slide, không theo id ảnh
  const key = slideOf(s);
  const clipShot = s.kind === 'video'; const time = fmtTimer(s.t);
  confirmModal({ title: t(clipShot ? 'media.del.clipTitle' : 'media.del.title'), text: t(clipShot ? 'media.del.clipText' : 'media.del.text', { time }), okLabel: t('media.del.ok'), danger: true, onOk() { removeAndFocus(n, x => slideOf(x) === key); } });
}
/** Xoá mọi ảnh tự chụp của ghi chú (#266); ảnh chụp tay và clip ở lại */
export function confirmClearAuto(n: Note) {
  const count = (n.shots || []).filter(s => s.auto).length; if (!count) return;
  confirmModal({ title: t('media.auto.clearTitle'), text: t('media.auto.clearText', { count }), okLabel: t('media.auto.clear'), danger: true, onOk() { removeAndFocus(n, s => !!s.auto); } });
}
/** Xoá rồi đưa focus tới nút xoá của ảnh kế tiếp, không có thì ảnh trước, hết ảnh thì ô ghi chú: nút vừa bấm không còn */
function removeAndFocus(n: Note, which: (s: NonNullable<Note['shots']>[number]) => boolean) {
  const at = (n.shots || []).findIndex(which); if (!removeShots(n, which)) return;
  refreshPreview(n); toast(t('media.del.done'), 'info', 1800);
  const left = $$('.media-preview [data-action="shot-del"]');
  (left[Math.min(at, left.length - 1)] || $('#notes-area'))?.focus();
}

/* ---------- Quay màn hình ngắn (#58): tối đa CLIP_MAX_S giây, WebM, chỉ hình (không âm thanh), gắn mốc giây như ảnh chụp ----------
   Bấm nút lần nữa để dừng. Tự dừng khi đủ thời lượng, khi người dùng dừng chia sẻ màn hình, khi bản ghi của ghi chú dừng. */
export const CLIP_MAX_S = 60;
type ClipStop = 'user' | 'max' | 'ended' | 'rec';
let clip: { noteId: string; started: number; stop: (why: ClipStop) => void } | null = null;
export const clipActive = (noteId?: string) => !!clip && (!noteId || clip.noteId === noteId);
/** Lý do phải dừng clip ở lần kiểm này, hoặc null khi quay tiếp */
export function clipStopReason(c: { noteId: string; started: number }, now: number, r: { active: boolean; noteId: string | null }): ClipStop | null {
  if (!r.active || r.noteId !== c.noteId) return 'rec';
  if (now - c.started >= CLIP_MAX_S * 1000) return 'max';
  return null;
}
/** Mime WebM mà MediaRecorder hỗ trợ; rỗng là không quay được */
export function clipMime(MR: any = (globalThis as any).MediaRecorder): string {
  if (!MR || typeof MR.isTypeSupported !== 'function') return '';
  return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MR.isTypeSupported(m)) || '';
}
/** Chữ của nút quay: "Quay màn hình", hoặc "Dừng quay 00:12" khi đang quay */
export function clipLabel() { return clip ? t('media.clip.stop', { time: fmtTimer(Math.max(0, Math.floor((Date.now() - clip.started) / 1000))) }) : t('media.clip.button'); }
function clipButton() {
  const b = $('[data-action="media-clip"]'); if (!b) return;
  b.setAttribute('aria-pressed', String(!!clip));
  // Thanh ghi âm (#187): nút Dừng quay chỉ hiện khi đang quay; bắt đầu quay từ menu "+"
  if (b.classList.contains('rec-clip')) b.hidden = !clip;
  const label = b.querySelector('.btn-text'); if (label) setText(label, clipLabel());
}
export async function toggleClip(noteId: string) {
  if (clip) { clip.stop('user'); return; }
  const n = noteById(noteId); if (!n || !rec.active || rec.noteId !== n.id) return;
  const mime = clipMime(); if (!mime) { toast(t('media.clip.unsupported'), 'error', 4000); return; }
  const at = Math.max(0, Math.round(rec.seconds));
  if (!(await pickCaptureSource())) return;
  if (clip || !rec.active || rec.noteId !== noteId) return;
  let display: MediaStream;
  try { display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); } catch { toast(t('media.clip.fail'), 'error', 3500); return; }
  // Bản desktop trả cả âm thanh máy (loopback): clip chỉ lấy hình
  const stopTracks = () => display.getTracks().forEach(tr => tr.stop());
  let mr: MediaRecorder;
  try { mr = new MediaRecorder(new MediaStream(display.getVideoTracks()), { mimeType: mime }); } catch { stopTracks(); toast(t('media.clip.fail'), 'error', 3500); return; }
  if (clip || !rec.active || rec.noteId !== noteId) { stopTracks(); return; }
  const chunks: Blob[] = [];
  mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const cur = { noteId, started: Date.now(), stop: (_why: ClipStop) => { clearInterval(timer); if (mr.state !== 'inactive') mr.stop(); } };
  mr.onstop = () => {
    stopTracks(); if (clip === cur) clip = null; clipButton();
    const blob = new Blob(chunks, { type: 'video/webm' });
    if (!blob.size) { toast(t('media.clip.fail'), 'error', 3500); return; }
    if (blob.size > CLIP_WARN_BYTES) toast(t('media.clip.large'), 'info', 4000);
    saveShot(noteId, blob, at).catch(() => toast(t('media.clip.fail'), 'error', 3500));
  };
  const timer = setInterval(() => { const why = clipStopReason(cur, Date.now(), { active: !!rec.active, noteId: rec.noteId || null }); if (why) cur.stop(why); else clipButton(); }, 500);
  display.getVideoTracks()[0]?.addEventListener('ended', () => cur.stop('ended'));
  clip = cur;
  mr.start(1000);
  clipButton();
}
/** Clip lớn hơn chừng này thì nhắc (kho trên máy phình nhanh) */
export const CLIP_WARN_BYTES = 50 * 1024 * 1024;
/** Một khung hình PNG từ luồng video */
async function frameOf(stream: MediaStream): Promise<Blob> {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
  await v.play();
  if (!v.videoWidth) await new Promise(r => v.addEventListener('loadedmetadata', r, { once: true }));
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d')!.drawImage(v, 0, 0); v.pause(); v.srcObject = null;
  const b: Blob | null = await new Promise(res => c.toBlob(res, 'image/png'));
  if (!b) throw new Error('frame');
  return b;
}

/** Cài đặt › Dữ liệu: điền số ảnh và dung lượng vào dòng Ảnh trong ghi chú */
export async function fillMediaUsage() {
  const el = $('[data-media-usage]'); if (!el) return;
  const u = await mediaUsage();
  el.textContent = t('media.settings.hint', { count: u.count, size: fmtBytes(u.size) });
}
