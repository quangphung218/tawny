import { downloadBlob, slug } from '../core/files';
import { fmtTimer } from '../core/format';
import { MediaDB, type MediaRecord } from '../data/media-db';
import type { Note } from '../data/types';
import { noteMarkdown } from '../export';
import { t } from '../i18n';
import { mediaRefs } from './store';
import { makeZip, type ZipEntry } from './zip';

/* ---------- Xuất Markdown kèm ảnh (#58): note.md + assets/ trong một file .zip ----------
   Đường dẫn `media:<id>` trong Markdown đổi thành `assets/<id>.<đuôi>`, ảnh chụp màn hình thêm mục riêng kèm mốc. */

const extOf = (mime: string) => (mime === 'image/jpeg' ? 'jpg' : 'png');
export const assetPath = (id: string, mime: string) => `assets/${id}.${extOf(mime)}`;

/** Id ảnh ghi chú dùng (ghi chú tay rồi ảnh chụp), không trùng, theo thứ tự */
export function noteMediaIds(n: Note): string[] {
  return [...new Set([...mediaRefs(n.raw).map(r => r.id), ...(n.shots || []).map(s => s.id)])];
}
/** Markdown của ghi chú với link ảnh tương đối. mimes: id → mime của ảnh có trong kho; ảnh thiếu thì giữ link media: cũ. */
export function noteMarkdownWithAssets(n: Note, mimes: Record<string, string>): string {
  let md = noteMarkdown(n).replace(/\]\(media:([A-Za-z0-9_-]+)\)/g, (all, id) => (mimes[id] ? `](${assetPath(id, mimes[id])})` : all));
  const shots = (n.shots || []).filter(s => mimes[s.id]);
  if (shots.length) md += `\n## ${t('media.shot.label')}\n${shots.map(s => `- [${fmtTimer(s.t)}] ![${t('media.shot.caption', { time: fmtTimer(s.t) })}](${assetPath(s.id, mimes[s.id])})`).join('\n')}\n`;
  return md;
}
/** Các file của zip: note.md và ảnh trong assets/ */
export async function noteZipEntries(n: Note, recs: MediaRecord[]): Promise<ZipEntry[]> {
  const enc = new TextEncoder();
  const mimes: Record<string, string> = {}; recs.forEach(r => { mimes[r.id] = r.mime; });
  const files: ZipEntry[] = [{ name: 'note.md', data: enc.encode(noteMarkdownWithAssets(n, mimes)) }];
  for (const r of recs) files.push({ name: assetPath(r.id, r.mime), data: new Uint8Array(await r.blob.arrayBuffer()) });
  return files;
}
export async function exportNoteZip(n: Note) {
  const recs: MediaRecord[] = [];
  for (const id of noteMediaIds(n)) { const r = await MediaDB.get(id).catch(() => undefined); if (r && r.blob) recs.push(r); }
  const zip = makeZip(await noteZipEntries(n, recs));
  downloadBlob(`${slug(n.title) || 'note'}.zip`, new Blob([zip as BlobPart], { type: 'application/zip' }));
}
