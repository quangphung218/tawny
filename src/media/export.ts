import { downloadBlob, slug } from '../core/files';
import { fmtTimer } from '../core/format';
import { MediaDB, type MediaRecord } from '../data/media-db';
import type { Note } from '../data/types';
import { noteMarkdown } from '../export';
import { t } from '../i18n';
import { baseMime, mediaRefs } from './store';
import { makeZip, type ZipEntry } from './zip';

/* ---------- Xuất Markdown kèm ảnh (#58): note.md + assets/ trong một file .zip ----------
   Đường dẫn `media:<id>` trong Markdown đổi thành `assets/<id>.<đuôi>`, ảnh chụp màn hình thêm mục riêng kèm mốc. */

const extOf = (mime: string) => { const m = baseMime(mime); return m === 'image/jpeg' ? 'jpg' : m === 'video/webm' ? 'webm' : 'png'; };
export const assetPath = (id: string, mime: string) => `assets/${id}.${extOf(mime)}`;

/** Id ảnh ghi chú dùng (ghi chú tay rồi ảnh chụp), không trùng, theo thứ tự */
export function noteMediaIds(n: Note): string[] {
  return [...new Set([...mediaRefs(n.raw).map(r => r.id), ...(n.shots || []).map(s => s.id)])];
}
/** Markdown của ghi chú với link ảnh tương đối. mimes: id → mime của ảnh có trong kho; ảnh thiếu thì giữ link media: cũ. */
export function noteMarkdownWithAssets(n: Note, mimes: Record<string, string>, shown = false): string {
  let md = noteMarkdown(n, shown).replace(/\]\(media:([A-Za-z0-9_-]+)\)/g, (all, id) => (mimes[id] ? `](${assetPath(id, mimes[id])})` : all));
  const shots = (n.shots || []).filter(s => mimes[s.id]);
  // Clip WebM là link thường (trình xem Markdown không hiện video bằng cú pháp ảnh)
  if (shots.length) md += `\n## ${t('media.shot.label')}\n${shots.map(s => s.kind === 'video'
    ? `- [${fmtTimer(s.t)}] [${t('media.clip.caption', { time: fmtTimer(s.t) })}](${assetPath(s.id, mimes[s.id])})`
    : `- [${fmtTimer(s.t)}] ![${t('media.shot.caption', { time: fmtTimer(s.t) })}](${assetPath(s.id, mimes[s.id])})`).join('\n')}\n`;
  return md;
}
/** Các file của zip: note.md và ảnh trong assets/ */
export async function noteZipEntries(n: Note, recs: MediaRecord[]): Promise<ZipEntry[]> {
  const enc = new TextEncoder();
  const mimes: Record<string, string> = {}; recs.forEach(r => { mimes[r.id] = r.mime; });
  const files: ZipEntry[] = [{ name: 'note.md', data: enc.encode(noteMarkdownWithAssets(n, mimes, true)) }];
  for (const r of recs) files.push({ name: assetPath(r.id, r.mime), data: new Uint8Array(await r.blob.arrayBuffer()) });
  return files;
}
export async function exportNoteZip(n: Note) {
  const recs: MediaRecord[] = [];
  for (const id of noteMediaIds(n)) { const r = await MediaDB.get(id).catch(() => undefined); if (r && r.blob) recs.push(r); }
  const zip = makeZip(await noteZipEntries(n, recs));
  downloadBlob(`${slug(n.title) || 'note'}.zip`, new Blob([zip as BlobPart], { type: 'application/zip' }));
}

/** Ảnh để in PDF (docs/view.ts printDoc): id → data URL, chỉ ảnh PNG/JPEG có trong kho. Clip không nhúng được vào PDF. */
export async function printImages(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const id of [...new Set(ids)]) {
    const r = await MediaDB.get(id).catch(() => undefined);
    if (!r || !r.blob || !['image/png', 'image/jpeg'].includes(baseMime(r.mime))) continue;
    out[id] = await blobDataURL(r.blob);
  }
  return out;
}
export function blobDataURL(b: Blob): Promise<string> {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(fr.error); fr.readAsDataURL(b); });
}
