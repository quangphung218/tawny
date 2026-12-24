import { esc, icon } from '../core/dom';
import { downloadBlob } from '../core/files';
import { fmtBytes, fmtTimer } from '../core/format';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { MediaDB } from '../data/media-db';
import { folderOf, noteById } from '../data/query';
import { t } from '../i18n';
import { blobDataURL } from '../media/export';
import { closeModal, openModal } from '../overlays/modal';
import { bridge } from '../platform/bridge';
import { audioMissingText } from '../screens/editor';
import { AUDIO, imageKey, shareFileName, shareImageIds, sharePage, shareSize, type ShareKind, type ShareOptions, type SharePart } from './share-page';

/* ---------- Hộp chọn của Chia sẻ dạng trang và Xuất PDF (#158) ----------
   Người dùng gửi file cho người ngoài: lời thoại, ghi chú riêng, ảnh, file ghi âm, thư mục và nhãn tắt sẵn, phải tự bật (#350).
   Mục ghi chú không có dữ liệu thì khoá kèm lý do. Trang HTML hiện cỡ file trước khi lưu. */

type Blobs = Record<string, Blob>;

/** Mẩu đọc mỗi lượt: bội của 3 byte để base64 các mẩu nối lại thành base64 của cả file */
const CHUNK = 3 * 512 * 1024;
/** File ghi âm lớn hơn thì không nhúng: trình duyệt phải giữ cả file dạng chữ trong một thuộc tính HTML. Đã mở thử 300 MB ở
    Chromium và Firefox. WebKit chỉ phát được tới khoảng 48 MB (64 triệu ký tự base64): quá mức đó trang hiện câu báo và khoá mốc giờ (share-page.ts) */
export const MAX_AUDIO = 300 * 1024 * 1024;

/** Ghép các mảnh thành file. File ghi âm dài đọc từng mẩu, giữa các mẩu giao diện vẫn chạy; stopped() thì dừng, trả null. */
export async function writeShare(parts: SharePart[], assets: Blobs, stopped: () => boolean = () => false): Promise<Blob | null> {
  const out: BlobPart[] = [];
  for (const p of parts) {
    if (typeof p === 'string') { out.push(p); continue; }
    const b = assets[p.asset];
    for (let at = 0; at < b.size; at += CHUNK) {
      if (stopped()) return null;
      const url = await blobDataURL(b.slice(at, at + CHUNK));
      out.push(new Blob([url.slice(url.indexOf(',') + 1)]));
    }
  }
  return new Blob(out, { type: 'text/html;charset=utf-8' });
}

export async function openShare(noteId: string, kind: ShareKind) {
  const n = noteById(noteId); if (!n) return;
  const assets: Blobs = {};
  if (kind === 'html' && n.audio) { const b = await AudioDB.get(n.audio.id).catch(() => null); if (b) assets[AUDIO] = b; }
  for (const id of shareImageIds(n, true)) { const r = await MediaDB.get(id).catch(() => undefined); if (r?.blob) assets[imageKey(id)] = r.blob; }

  const images = (notes: boolean) => shareImageIds(n, notes).filter(id => assets[imageKey(id)]).length;
  const opts: ShareOptions = { summary: !!n.enhanced, transcript: false, notes: false, images: false, audio: false, filed: false, redact: false };
  const sound = assets[AUDIO];
  const audioLock = !n.audio ? t('editor.exp.noAudio') : !sound ? audioMissingText() : sound.size > MAX_AUDIO ? t('exporter.share.audioTooLarge', { size: fmtBytes(sound.size) }) : '';
  const imagesLock = () => (images(opts.notes) ? '' : images(true) ? t('exporter.share.imagesInNotes') : t('media.export.noImages'));
  /** lock: lý do khoá, rỗng là dùng được */
  const row = (key: keyof ShareOptions, label: string, lock: string, hint = '') => `<label class="switch"><input type="checkbox" name="${esc(key)}"${opts[key] ? ' checked' : ''}${lock ? ' disabled' : ''}><span class="track"></span><span class="sw-text"><strong>${label}</strong><span data-hint>${lock || hint}</span></span></label>`;

  let busy = false, closed = false;
  openModal({
    title: t(kind === 'pdf' ? 'exporter.share.titlePdf' : 'exporter.share.titlePage'),
    focus: '.modal-body input:not(:disabled)',
    body: `<div class="share-options od-stack" style="--od-gap:12px">${[
      row('summary', t('exporter.share.summary'), n.enhanced ? '' : t('editor.exp.noSummary')),
      row('transcript', t('exporter.transcript'), n.transcript.length ? '' : t('editor.exp.noTranscript')),
      row('notes', t('exporter.myNotes'), n.raw.trim() ? '' : t('exporter.share.noNotes')),
      row('images', t('exporter.share.images'), imagesLock(), t('exporter.share.imageCount', { count: images(false) })),
      kind === 'html' ? row('audio', t('exporter.share.audio'), audioLock, n.audio && sound ? `${fmtTimer(n.audio.duration)} · ${fmtBytes(sound.size)}` : '') : '',
      row('filed', t('exporter.share.filed'), (n.folder && folderOf(n.folder)) || (n.tags || []).length ? '' : t('exporter.share.noFiled')),
      row('redact', t('exporter.share.redact'), '', t('exporter.share.redactHint')),
    ].join('')}</div>${kind === 'html' ? '<p class="small muted" id="share-size" role="status"></p>' : ''}`,
    foot: `<button class="btn" data-action="close-modal">${t('common.cancel')}</button><button class="btn btn-primary" id="share-save">${icon('download', 'icon icon-sm')}<span>${t(kind === 'pdf' ? 'exporter.share.savePdf' : 'exporter.share.savePage')}</span></button>`,
    onClose() { closed = true; },
    // Gán onchange, onclick (không addEventListener) như confirmModal: node có thể còn giữ từ hộp trước
    onOpen(root) {
      const box = root.querySelector<HTMLElement>('.share-options')!; const go = root.querySelector<HTMLElement>('#share-save')!;
      const refresh = () => {
        const im = box.querySelector<HTMLInputElement>('[name="images"]')!; const lock = imagesLock();
        if (lock) opts.images = false;
        im.disabled = !!lock; im.checked = opts.images;
        im.closest('label')!.querySelector('[data-hint]')!.textContent = lock || t('exporter.share.imageCount', { count: images(opts.notes) });
        const size = root.querySelector('#share-size'); if (size) size.textContent = t('exporter.share.size', { size: fmtBytes(shareSize(sharePage(n, opts, assets), assets)) });
      };
      box.onchange = e => { const el = e.target as HTMLInputElement; opts[el.name as keyof ShareOptions] = el.checked; refresh(); };
      go.onclick = async () => {
        if (busy) return;
        busy = true;
        const label = go.querySelector('span')!; const was = label.textContent;
        const set = (on: boolean) => { go.setAttribute('aria-disabled', String(on)); label.textContent = on ? t('exporter.share.saving') : was; box.querySelectorAll('input').forEach(i => { i.disabled = on || i.dataset.locked === '1'; }); };
        box.querySelectorAll('input').forEach(i => { i.dataset.locked = i.disabled ? '1' : ''; });
        set(true);
        try {
          const page = await writeShare(sharePage(n, opts, assets, kind), assets, () => closed);
          let file = page;
          if (page && kind === 'pdf') file = new Blob([await bridge()!.sharePdf!(await page.text()) as BlobPart], { type: 'application/pdf' });
          if (closed || !file) return;
          closeModal();
          downloadBlob(shareFileName(n, opts.redact, kind), file);
          toast(t(kind === 'pdf' ? 'exporter.share.pdfDownloading' : 'exporter.share.pageDownloading'));
        } catch (e) {
          console.error('[tawny] share export failed', e);
          if (closed) return;
          busy = false; set(false); toast(t('exporter.share.failed'), 'error');
        }
      };
      refresh();
    },
  });
}
