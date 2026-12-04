import { $, $$, esc, icon } from '../core/dom';
import { fmtBytes, fmtTimer } from '../core/format';
import { rec } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { save, saveSoon } from '../data/save';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { addMedia, hasPreview, IMAGE_TYPES, mediaRefs, mediaURL, mediaUsage, mermaidBlocks } from './store';

/* ---------- Ảnh và sơ đồ trong ghi chú (#58): khung xem trước dưới ô ghi chú tay, dán/kéo thả ảnh, chụp màn hình ----------
   Khung xem trước chỉ có khi ghi chú có ảnh, ảnh chụp hay khối ```mermaid, nên màn ghi chú của dữ liệu mẫu không đổi. */

/** Khung xem trước: ảnh theo thứ tự trong ghi chú tay, sơ đồ mermaid, rồi ảnh chụp màn hình kèm mốc */
export function previewHtml(n: Note): string {
  if (!hasPreview(n)) return '';
  const imgs = mediaRefs(n.raw).map(r => `<figure class="media-fig"><img data-media-id="${esc(r.id)}" alt="${esc(r.caption || t('media.caption.default'))}" loading="lazy"><figcaption class="small muted">${esc(r.caption)}</figcaption></figure>`);
  const dias = mermaidBlocks(n.raw).map((src, i) => `<figure class="media-fig media-diagram" aria-label="${t('media.diagram.label')} ${i + 1}"><div class="mermaid-box" data-mermaid="${esc(src)}"></div></figure>`);
  const shots = (n.shots || []).map(s => `<figure class="media-fig media-shot"><img data-media-id="${esc(s.id)}" alt="${esc(t('media.shot.open', { time: fmtTimer(s.t) }))}" loading="lazy"><figcaption class="small muted">${n.audio ? `<button class="t-seek" data-action="seek" data-t="${s.t}">${icon('play', 'icon icon-xs')}${fmtTimer(s.t)}</button>` : `<span class="t-seek is-static">${fmtTimer(s.t)}</span>`}</figcaption></figure>`);
  return `<div class="media-preview" role="group" aria-label="${t('media.preview.label')}" data-note="${n.id}" data-sig="${esc(previewSig(n))}">${[...imgs, ...dias, ...shots].join('')}</div>`;
}
/** Dấu của nội dung khung xem trước: đổi khi ảnh, sơ đồ hay ảnh chụp đổi; gõ chữ thường không đổi */
export function previewSig(n: Note): string { return JSON.stringify([mediaRefs(n.raw), mermaidBlocks(n.raw), (n.shots || []).map(s => s.id)]); }

/** Vẽ lại riêng khung xem trước (sau khi dán ảnh, gõ ghi chú) mà không vẽ lại ô ghi chú đang gõ */
export function refreshPreview(n: Note) {
  const area = $('#notes-area'); if (!area || area.dataset.note !== n.id) return;
  const old = $('.media-preview'); const html = previewHtml(n);
  if (old) { if (!html) old.remove(); else if (old.dataset.sig !== previewSig(n)) old.outerHTML = html; }
  else if (html) area.insertAdjacentHTML('afterend', html);
  void fillMedia();
}
/** Chữ ghi chú vừa đổi: vẽ lại khung xem trước chỉ khi ảnh hay sơ đồ đổi (so dấu với khung đang hiện) */
export function onRawChanged(n: Note) {
  const old = $('.media-preview');
  if ((old ? old.dataset.sig : '') === (hasPreview(n) ? previewSig(n) : '')) return;
  refreshPreview(n);
}

/** Gắn file vào ảnh và vẽ sơ đồ trong khung xem trước. Gọi sau mỗi lần vẽ màn ghi chú (router afterRender). */
export async function fillMedia() {
  for (const img of $$('img[data-media-id]') as HTMLImageElement[]) {
    if ((img as any)._filled) continue; (img as any)._filled = true;
    const url = await mediaURL(img.dataset.mediaId!);
    if (url) { img.src = url; continue; }
    const miss = document.createElement('span'); miss.className = 'small muted media-missing'; miss.textContent = t('media.preview.missing');
    img.replaceWith(miss);
  }
  const boxes = ($$('.mermaid-box[data-mermaid]') as HTMLElement[]).filter(b => !(b as any)._drawn);
  if (boxes.length) await drawDiagrams(boxes);
}

/* Mermaid nạp lúc cần (chunk riêng, không tải gì từ mạng). securityLevel strict: nhãn không chạy script, không có link. */
let mermaidLib: Promise<any> | null = null;
let seq = 0;
async function drawDiagrams(boxes: HTMLElement[]) {
  if (!mermaidLib) mermaidLib = import('mermaid').then(m => { const mm = m.default; mm.initialize({ startOnLoad: false, securityLevel: 'strict', theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'default' }); return mm; });
  let mm: any;
  try { mm = await mermaidLib; } catch { boxes.forEach(b => { b.textContent = t('media.diagram.fail'); }); return; }
  for (const b of boxes) {
    (b as any)._drawn = true;
    try { const { svg } = await mm.render('tawny-mmd-' + (++seq), b.dataset.mermaid); b.innerHTML = svg; b.classList.add('is-drawn'); }
    catch { b.textContent = t('media.diagram.fail'); b.classList.add('is-failed'); document.querySelectorAll('[id^="dtawny-mmd-"]').forEach(x => x.remove()); }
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
  inp.addEventListener('change', () => { void addImages(n, [...(inp.files || [])], $('#notes-area') as HTMLTextAreaElement | null); });
  inp.click();
}

/** Chụp một khung hình màn hình đang ghi (#58) và gắn vào mốc giây hiện tại của bản ghi. Trình duyệt hỏi chọn màn hình,
    cửa sổ hay tab; bản desktop dùng bộ chọn nguồn có sẵn (electron/main.ts setDisplayMediaRequestHandler). */
export async function captureScreen(noteId: string) {
  const n = noteById(noteId); if (!n) return;
  const at = Math.max(0, Math.round(rec.active && rec.noteId === n.id ? rec.seconds : 0));
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    const blob = await frameOf(stream);
    const id = await addMedia(n, blob, { caption: t('media.shot.caption', { time: fmtTimer(at) }), t: at });
    n.shots = [...(n.shots || []), { id, t: at }]; save();
    refreshPreview(n);
    toast(t('media.shot.saved', { time: fmtTimer(at) }), 'success', 2500);
  } catch { toast(t('media.shot.fail'), 'error', 3500); }
  finally { stream?.getTracks().forEach(tr => tr.stop()); }
}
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
