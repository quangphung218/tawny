import { isLocalSummary } from '../ai/local-summary';
import { $, esc, icon } from '../core/dom';
import { downloadBlob } from '../core/files';
import { fmtBytes, fmtTimer } from '../core/format';
import { setEditorPane } from '../core/pane';
import { ui } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { MediaDB } from '../data/media-db';
import { folderOf, noteById } from '../data/query';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { blobDataURL, noteMediaIds } from '../media/export';
import { focusables, focusBack, focusWith, usingKeyboard } from '../overlays/focus';
import { closeMenu, type MenuItem, openMenu, place } from '../overlays/menu';
import { bridge } from '../platform/bridge';
import { render } from '../router';
import { audioMissingText } from '../screens/editor';
import { AUDIO, imageKey, shareFileName, shareImageIds, sharePage, shareSize, type ShareKind, type ShareOptions, type SharePart } from './share-page';
import { loadSends, sendMinutes, sends, sendToHtml } from './send-to';
import { hasQuotes, shareDefaults, shareParts, type SharePartName, sumSections } from './share-parts';

/* ---------- Gửi biên bản (#350, trước là hộp chọn của #158) ----------
   Người dùng gửi file cho người ngoài: lời thoại, ghi chú riêng, ảnh, file ghi âm, thư mục và nhãn tắt sẵn, phải tự bật.
   Trong lúc menu hay bảng Chọn phần đưa vào mở, phần sẽ ra file giữ sáng, phần còn lại của cửa sổ mờ đi (styles/send.css).
   Vùng sáng ghi ở thuộc tính data-send của <html>, ngoài vùng render() vẽ lại, và tính từ đúng ShareOptions sẽ đưa cho sharePage. */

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

/** File nhúng được của ghi chú. sound: có đọc file ghi âm (PDF không dùng) */
async function loadAssets(n: Note): Promise<Blobs> {
  const assets: Blobs = {};
  if (n.audio) { const b = await AudioDB.get(n.audio.id).catch(() => null); if (b) assets[AUDIO] = b; }
  for (const id of shareImageIds(n, true)) { const r = await MediaDB.get(id).catch(() => undefined); if (r?.blob) assets[imageKey(id)] = r.blob; }
  return assets;
}
/** Tạo file; stopped() thì dừng, trả null */
async function makeFile(n: Note, opts: ShareOptions, assets: Blobs, kind: ShareKind, stopped?: () => boolean): Promise<Blob | null> {
  const page = await writeShare(sharePage(n, opts, assets, kind), assets, stopped);
  return page && kind === 'pdf' ? new Blob([await bridge()!.sharePdf!(await page.text()) as BlobPart], { type: 'application/pdf' }) : page;
}
function saveFile(n: Note, opts: ShareOptions, kind: ShareKind, file: Blob) {
  downloadBlob(shareFileName(n, opts.redact, kind), file);
  toast(t(kind === 'pdf' ? 'exporter.share.pdfDownloading' : 'exporter.share.pageDownloading'));
}
let making = false;
/** Mục PDF, Trang web của menu: lưu ngay với lựa chọn mặc định, không hỏi */
export async function shareNow(noteId: string, kind: ShareKind) {
  const n = noteById(noteId); if (!n) return;
  // PDF của lần bấm trước đang tạo (tới 120 giây): nói lại là đang làm
  if (making) { toast(t('exporter.share.saving'), 'info'); return; }
  making = true; const opts = shareDefaults(n);
  if (kind === 'pdf') toast(t('exporter.share.saving'), 'info');
  try { saveFile(n, opts, kind, (await makeFile(n, opts, {}, kind))!); } catch (e) {
    console.error('[tawny] share export failed', e); toast(t('exporter.share.failed'), 'error');
  } finally { making = false; }
}

/* ---------- Vùng sáng ---------- */
interface Session { id: string; trigger: HTMLElement; opts: ShareOptions; /** chỗ người dùng đang xem trước khi mở */ was: Record<string, any>; /** bản tóm tắt đang dùng lúc mở; lấy sau lần vẽ đầu vì ghi chú cũ tới lúc đó mới có mã phiên bản */ ver: Note['vActive']; /** chỗ cuộn của ô ghi chú: Chromium đưa về 0 khi ô bị ẩn */ top: number;
  /** false: menu đang mở; true: bảng công tắc đang mở (hay đang đọc file để mở) */ choosing: boolean; panel: HTMLElement | null; kb: boolean;
  /** đã bấm Lưu và file đang tạo; đóng bảng thì file vẫn lưu, trừ khi người dùng bấm Esc */ busy: boolean; cancelled: boolean }
let cur: Session | null = null;
const SHEET: SharePartName[] = ['summary', 'notes', 'pics', 'shots'];
const sendButton = () => $('.toolbar [data-action="open-share"]') as HTMLElement | null;

function light(n: Note, opts: ShareOptions) {
  const parts = shareParts(n, opts);
  document.documentElement.dataset.send = [...parts, ...(parts.some(p => SHEET.includes(p)) ? ['sheet'] : [])].join(' ');
}
/** Đưa phần sẽ gửi ra trước mắt: tab Tóm tắt (chưa tóm tắt thì Ghi chú của tôi), bản tóm tắt đang dùng, khung ghi chú. */
function begin(n: Note, trigger: HTMLElement): Session {
  const was = { noteTab: ui.noteTab, editorPane: ui.editorPane, chatOpen: ui.chatOpen, viewVer: ui.viewVer };
  cur = { id: n.id, trigger, opts: shareDefaults(n), was, ver: n.vActive, top: $('#notes-area')?.scrollTop || 0, choosing: false, panel: null, kb: usingKeyboard(), busy: false, cancelled: false };
  ui.send = { id: n.id, panel: false, area: was.noteTab === 'mine' };
  const tab = n.enhanced ? 'enhanced' : 'mine'; const seen = (ui.viewVer || {})[n.id];
  if (ui.noteTab !== tab || (seen && seen !== n.vActive)) { ui.noteTab = tab; ui.viewVer = { ...(ui.viewVer || {}), [n.id]: null }; render(); }
  if (ui.editorPane !== 'notes') setEditorPane('notes');
  cur.ver = n.vActive; light(n, cur.opts);
  return cur;
}
/** back: trả lại tab, khung, phiên bản như trước khi mở; có bản tóm tắt mới xong trong lúc mở thì ở lại với bản mới. Bấm ra ngoài thì không: màn không được đổi dưới con trỏ giữa hai nửa cú bấm. */
function end(back: boolean, draw = true) {
  const c = cur; if (!c) return; cur = null;
  const same = noteById(c.id)?.vActive === c.ver; const focus = back && c.choosing; back = back && same;
  delete document.documentElement.dataset.send; document.documentElement.style.removeProperty('--send-pad');
  if (c.busy && !c.cancelled) toast(t('exporter.share.saving'), 'info');
  const extra = ui.send?.panel; ui.send = null;
  if (c.panel) {
    const p = c.panel; c.trigger.removeAttribute('aria-expanded'); c.trigger.removeAttribute('aria-controls');
    p.classList.add('is-leaving'); p.setAttribute('inert', ''); p.removeAttribute('role'); setTimeout(() => p.remove(), 90);
  }
  const moved = back && (['noteTab', 'chatOpen', 'viewVer'] as const).some(k => ui[k] !== c.was[k]);
  if (back) { const pane = c.was.editorPane; Object.assign(ui, c.was); if (draw && !moved) setEditorPane(pane); }
  if (draw && (moved || extra)) render();
  const area = back && draw ? $('#notes-area') : null; if (area) area.scrollTop = c.top;
  if (focus) focusBack(c.trigger, c.kb);
}
/** Gọi sau mỗi lần vẽ màn: nút Gửi biên bản không còn (đổi màn, bắt đầu ghi, xoá ghi chú) thì đóng; còn thì tính lại vùng sáng. */
export function syncSend() {
  const c = cur; if (!c) return; const n = noteById(c.id);
  if (n && c.trigger.isConnected) { light(n, c.opts); if (c.panel) expand(c); return; }
  if (c.choosing) end(false, false); else closeMenu(false);
}
function expand(c: Session) { c.trigger.setAttribute('aria-expanded', 'true'); c.trigger.setAttribute('aria-controls', c.panel!.id); }

/* ---------- Menu ---------- */
/** Nút Gửi biên bản; ghi chú chưa tóm tắt thì là nút Xuất file: chỉ có các file khác, mục chưa dùng được thì khoá kèm lý do */
export function exportMenu(noteId: string, btn: HTMLElement) {
  const n = noteById(noteId); if (!n) return; const data = { note: n.id };
  const noSum = n.enhanced ? '' : t('editor.exp.noSummary'); const noT = n.transcript.length ? '' : t('editor.exp.noTranscript'); const noPics = noteMediaIds(n).length ? '' : t('media.export.noImages');
  const pdf = !!bridge()?.sharePdf;
  const copy: MenuItem = { label: t('editor.send.copy'), icon: 'copy', action: 'copy-minutes', data, disabled: !!noSum, hint: noSum };
  const files: MenuItem[] = [
    { label: t('editor.exp.summaryMd'), icon: 'download', action: 'export-summary-md', data, disabled: !!noSum, hint: noSum },
    { label: t('editor.exp.fullMd'), icon: 'notes', action: 'export-md', data },
    { label: t('media.export.zip'), icon: 'download', action: 'export-zip', data, disabled: !!noPics, hint: noPics },
    { label: t('editor.exp.txt'), icon: 'notes', action: 'export-txt', data, disabled: !!noT, hint: noT },
    { label: t('editor.exp.srt'), icon: 'clock', action: 'export-srt', data, disabled: !!noT, hint: noT },
    { label: t('editor.exp.audio'), icon: 'mic', action: 'download-audio', data, disabled: !n.audio, hint: n.audio ? '' : t('editor.exp.noAudio') },
  ];
  closeMenu(false);
  if (!n.enhanced) {
    openMenu(btn, [copy, { label: t(pdf ? 'editor.send.pageOrPdf' : 'editor.send.pageOnly'), icon: 'globe', action: 'share-parts', data, dialog: true }, ...files.map((f, i) => (i ? f : { ...f, sepBefore: true }))], { label: t('editor.export') });
    return;
  }
  const c = begin(n, btn);
  openMenu(btn, [
    ...(pdf ? [{ label: t('editor.send.pdf'), icon: 'download', action: 'share-pdf', data }] : []),
    { label: t('editor.send.page'), icon: 'globe', action: 'share-page', data },
    copy,
    // keep: bảng công tắc thay chỗ menu, vùng sáng không tắt ở giữa
    { label: t('editor.send.parts'), icon: 'tasks', action: 'share-parts', data, dialog: true, keep: true, sepBefore: true },
    { label: t('editor.send.files'), icon: 'folder', sub: () => files },
  ], {
    label: t('editor.send.label', { parts: sumSections(n.enhanced).map(k => (k === 'decisions' && isLocalSummary(n.enhanced) ? t('editor.quote.maybeTitle').toLocaleLowerCase() : t(`editor.send.part.${k}`))).join(', ') }), subLabel: t('editor.send.files'), title: t('editor.send.title'),
    onClose(back) { if (cur === c && !c.choosing) end(back); },
  });
}

/* ---------- Bảng Chọn phần đưa vào ---------- */
/** Phần trên màn mà mỗi công tắc đổi, để cuộn tới khi bật hay tắt */
const SHOWS: Partial<Record<keyof ShareOptions, SharePartName[]>> = { summary: ['summary'], quotes: ['quotes'], notes: ['notes'], images: ['shots', 'pics'], audio: ['audio'], transcript: ['transcript'], filed: ['folder', 'tags'] };
const narrow = () => innerWidth < 768;

export async function openParts(noteId: string) {
  const n = noteById(noteId); const trigger = sendButton(); if (!n || !trigger) return;
  if (cur?.choosing) return;
  const c = cur?.id === n.id ? cur : begin(n, trigger);
  c.choosing = true; closeMenu(true);
  ui.send = { ...ui.send, panel: true }; if (n.enhanced) render();
  const [assets] = await Promise.all([loadAssets(n), loadSends()]); if (cur !== c) return;

  const opts = c.opts; const sound = assets[AUDIO]; const pdf = !!bridge()?.sharePdf;
  const images = (notes: boolean) => shareImageIds(n, notes).filter(id => assets[imageKey(id)]).length;
  const audioLock = !n.audio ? t('editor.exp.noAudio') : !sound ? audioMissingText() : sound.size > MAX_AUDIO ? t('exporter.share.audioTooLarge', { size: fmtBytes(sound.size) }) : '';
  const audioInfo = n.audio && sound ? `${fmtTimer(n.audio.duration)} · ${fmtBytes(sound.size)}` : '';
  const imagesLock = () => (images(opts.notes) ? '' : images(true) ? t('exporter.share.imagesInNotes') : t('media.export.noImages'));
  const quotesLock = () => (!n.enhanced ? t('editor.exp.noSummary') : isLocalSummary(n.enhanced) ? t('editor.quote.noAi') : !n.transcript.length ? t('editor.exp.noTranscript') : !hasQuotes(n) ? t('editor.quote.none') : opts.summary ? '' : t('exporter.share.quotesInSummary'));
  /** lock: lý do khoá, rỗng là dùng được */
  const row = (key: keyof ShareOptions, label: string, lock: string, hint = '') => `<label class="switch"><input type="checkbox" name="${esc(key)}"${opts[key] ? ' checked' : ''}${lock ? ' disabled' : ''}><span class="track"></span><span class="sw-text"><strong>${label}</strong><span data-hint>${lock || hint}</span></span></label>`;
  const save = (kind: ShareKind, main: boolean) => `<button type="button" class="btn${main ? ' btn-primary' : ''}" data-save="${esc(kind)}">${icon('download', 'icon icon-sm')}<span>${t(kind === 'pdf' ? 'exporter.share.savePdf' : 'exporter.share.savePage')}</span></button>`;
  const panel = document.createElement('div');
  panel.className = 'send-panel'; panel.id = 'send-panel'; panel.tabIndex = -1; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'send-panel-title');
  panel.innerHTML = `<h2 class="menu-title" id="send-panel-title">${t('editor.send.partsTitle')}</h2><div class="share-options">${[
    row('summary', t('exporter.share.summary'), n.enhanced ? '' : t('editor.exp.noSummary')),
    row('quotes', t('exporter.share.quotes'), quotesLock()),
    row('transcript', t('exporter.transcript'), n.transcript.length ? '' : t('editor.exp.noTranscript')),
    row('notes', t('exporter.myNotes'), n.raw.trim() ? '' : t('exporter.share.noNotes')),
    row('images', t('exporter.share.images'), imagesLock()),
    row('audio', t('exporter.share.audio'), audioLock, pdf && audioInfo ? t('exporter.share.audioPageOnly', { info: audioInfo }) : audioInfo),
    row('filed', t('exporter.share.filed'), (n.folder && folderOf(n.folder)) || (n.tags || []).length ? '' : t('exporter.share.noFiled')),
    row('redact', t('exporter.share.redact'), '', t('exporter.share.redactHint')),
  ].join('')}</div><p class="small muted" id="share-size" role="status"></p><div class="send-acts">${pdf ? save('pdf', true) : ''}${save('html', !pdf)}</div><div data-send-to></div>`;
  document.body.append(panel); c.panel = panel; expand(c);

  // Gửi tới Slack, Notion (#155). Lần đầu tới mỗi nơi thì hỏi lại trong bảng: gửi gì, tới đâu
  let ask = ''; let sending = ''; let failed = ''; const to = panel.querySelector<HTMLElement>('[data-send-to]')!;
  const drawTo = (focus = '') => { to.innerHTML = sendToHtml(n, opts, ask, sending, failed); if (focus) to.querySelector<HTMLElement>(focus)?.focus(); layout(); };
  to.addEventListener('click', async e => {
    const el = (e.target as Element).closest<HTMLElement>('button'); if (!el || sending) return;
    if ('toBack' in el.dataset) { const id = ask; ask = ''; drawTo(`[data-to="${CSS.escape(id)}"]`); return; }
    const id = el.dataset.to || el.dataset.toGo; const p = sends.state?.places.find(x => x.id === id); if (!p) return;
    if (el.dataset.to && !p.confirmed) { ask = p.id; drawTo('[data-to-back]'); return; }
    ask = ''; failed = ''; sending = p.id; drawTo(`[data-to="${CSS.escape(p.id)}"]`);
    const ok = await sendMinutes(n, { ...opts }, p, { confirm: !!el.dataset.toGo }, s => { if (cur === c) failed = s; else toast(s, 'error', 9000); }); await loadSends(); sending = '';
    if (cur !== c) return; // bảng đã đóng: việc gửi vẫn chạy tới cùng, kết quả ở toast
    if (ok) end(true); else drawTo(to.contains(document.activeElement) ? `[data-to="${CSS.escape(p.id)}"]` : '');
  });

  const inputs = () => [...panel.querySelectorAll<HTMLInputElement>('.share-options input')];
  const refresh = () => {
    const qu = panel.querySelector<HTMLInputElement>('[name="quotes"]')!; const why = quotesLock(); if (why) opts.quotes = false;
    qu.disabled = !!why; qu.checked = opts.quotes; qu.closest('label')!.querySelector('[data-hint]')!.textContent = why;
    const im = panel.querySelector<HTMLInputElement>('[name="images"]')!; const lock = imagesLock();
    if (lock) opts.images = false;
    im.disabled = !!lock; im.checked = opts.images;
    im.closest('label')!.querySelector('[data-hint]')!.textContent = lock || t('exporter.share.imageCount', { count: images(opts.notes) });
    panel.querySelector('#share-size')!.textContent = t('exporter.share.size', { size: fmtBytes(shareSize(sharePage(n, opts, assets), assets)) });
    // Lời dặn về tên còn sót chỉ cần khi đã bật Ẩn tên
    panel.querySelector<HTMLInputElement>('[name="redact"]')!.closest('label')!.querySelector<HTMLElement>('[data-hint]')!.hidden = !opts.redact;
    light(n, opts); drawTo();
  };
  panel.addEventListener('change', e => { const el = e.target as HTMLInputElement; const key = el.name as keyof ShareOptions; opts[key] = el.checked; refresh(); reveal(key); });
  panel.addEventListener('click', async e => {
    const go = (e.target as Element).closest<HTMLElement>('[data-save]'); if (!go || c.busy) return;
    c.busy = true; const kind = go.dataset.save as ShareKind; const label = go.querySelector('span')!; const was = label.textContent; const locked = new Set(inputs().filter(i => i.disabled));
    const set = (on: boolean) => { panel.querySelectorAll('[data-save]').forEach(b => { b.setAttribute('aria-disabled', String(on)); }); label.textContent = on ? t('exporter.share.saving') : was; inputs().forEach(i => { i.disabled = on || locked.has(i); }); };
    set(true);
    try {
      const file = await makeFile(n, opts, assets, kind, () => c.cancelled);
      if (c.cancelled || !file) return;
      c.busy = false; if (cur === c) end(true);
      saveFile(n, opts, kind, file);
    } catch (err) {
      console.error('[tawny] share export failed', err);
      c.busy = false; if (c.cancelled) return;
      if (cur === c) set(false);
      toast(t('exporter.share.failed'), 'error');
    }
  });
  panel.addEventListener('keydown', onPanelKey);
  refresh();
  const first = inputs().find(i => !i.disabled); focusWith(first || panel, usingKeyboard());
}
function reveal(key: keyof ShareOptions) {
  const parts = SHOWS[key]; if (!parts) return;
  // File ghi âm của ghi chú cuộc họp là dải trên đầu, thấy ở mọi khung (#351)
  const strip = key === 'audio' && !!$('#strip'); const side = key === 'transcript' || (key === 'audio' && !strip);
  if (side && ui.chatOpen) { ui.chatOpen = false; render(); }
  if (key !== 'filed' && !strip) setEditorPane(side ? 'side' : 'notes');
  const el = parts.map(p => $(`#view [data-part="${esc(p)}"]`) as HTMLElement | null).find(Boolean);
  // Khung cuộn của lời thoại giữ chỗ đang đọc, nên cuộn tới khung chứ không tới danh sách bên trong
  (el?.closest('#transcript-body') || el)?.scrollIntoView?.({ block: narrow() ? 'start' : 'nearest' });
}
/** Cửa sổ hẹp: bảng nằm sát đáy (send.css) để biên bản còn thấy ở trên; rộng hơn thì ở dưới nút, thẳng cột với nút */
function layout() {
  const c = cur; if (!c?.panel) return;
  const root = document.documentElement.style;
  // Chỗ trống cuối trang bằng bảng: phần nằm cuối (Ghi chú của tôi) cuộn lên trên bảng được
  if (narrow()) { c.panel.removeAttribute('style'); root.setProperty('--send-pad', `${c.panel.offsetHeight + 16}px`); return; }
  root.removeProperty('--send-pad');
  // Dưới dòng người dự, ngày giờ, nhãn khi còn đủ chỗ (dòng đó cũng sáng nên không được che); trang cuộn thì bảng vẫn ở trong cửa sổ
  const r = c.trigger.getBoundingClientRect(); const meta = $('.meta-row')?.getBoundingClientRect().bottom || 0;
  const bottom = Math.max(4, r.bottom, meta + 4 + c.panel.offsetHeight + 8 <= innerHeight ? meta : 0);
  place(c.panel, new DOMRect(r.x, Math.min(r.y, bottom), r.width, bottom - Math.min(r.y, bottom)), 'below');
}
function onPanelKey(e: KeyboardEvent) {
  const c = cur; if (!c?.panel) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); c.cancelled = true; end(true); return; }
  if (e.key === 'Tab') {
    const list = focusables(c.panel) as HTMLElement[]; const i = list.indexOf(document.activeElement as HTMLElement); if (!list.length) return;
    const next = e.shiftKey ? (i <= 0 ? list[list.length - 1] : null) : i === list.length - 1 ? list[0] : null;
    if (next) { e.preventDefault(); focusWith(next, true); }
    return;
  }
  if (!e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation(); // R, C, N… không chạy phím tắt của app
}
// Bảng chưa hiện vì còn đọc file ghi âm: Esc vẫn đóng
document.addEventListener('keydown', e => { if (e.key === 'Escape' && cur?.choosing && !cur.panel) { e.preventDefault(); e.stopPropagation(); end(true); } }, true);
document.addEventListener('mousedown', e => {
  const c = cur; if (!c?.choosing) return; const to = e.target as Element;
  if (c.panel?.contains(to)) return;
  // Bấm lại nút: đóng, và cú click theo sau không mở lại (overlays/menu.ts chặn theo dấu này)
  if (c.trigger.contains(to)) { e.preventDefault(); const tr = c.trigger; end(true); tr.dataset.menuClosing = '1'; setTimeout(() => { delete tr.dataset.menuClosing; }, 400); return; }
  end(false);
}, true);
document.addEventListener('focusout', e => {
  const c = cur; const to = e.relatedTarget as Element | null;
  if (c?.panel && to && c.panel.contains(e.target as Element) && !c.panel.contains(to) && to !== c.trigger) end(false);
});
window.addEventListener('resize', layout);
window.addEventListener('scroll', e => { if (cur?.panel && !cur.panel.contains(e.target as Element)) layout(); }, true);
