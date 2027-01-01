import { state } from '../core/state';
import { toast } from '../core/toast';
import { MediaDB, type MediaRecord } from '../data/media-db';
import { attendeesOf } from '../data/attendees';
import { folderOf, whoName } from '../data/query';
import { isSampleNote } from '../data/sample';
import { save } from '../data/save';
import { storeIssue } from '../data/store';
import type { Note } from '../data/types';
import { t } from '../i18n';
import { assetPath, noteMarkdownWithAssets, noteMediaIds } from '../media/export';
import { confirmModal } from '../overlays/modal';
import { bridge, type MdSyncNote, type MdSyncResult } from '../platform/bridge';
import { esc } from '../core/dom';

/* ---------- Bản Markdown của ghi chú trong một thư mục (#165, bản desktop) ----------
   Bật ở Cài đặt › Dữ liệu: mỗi ghi chú một file .md trong thư mục đã chọn (electron/md-folder-core.ts lo tên file và ghi an toàn).
   Mỗi lần lưu (data/save.ts onSaved) hẹn đồng bộ sau SYNC_DELAY_MS. Lần đồng bộ gửi id, ngày, tiêu đề và hash nội dung của
   mọi ghi chú; tiến trình chính trả các id cần ghi (need), rồi mới gửi nội dung của đúng các ghi chú đó. File không đổi không
   bị ghi lại (mtime giữ nguyên).
   Không đồng bộ khi kho đang có sự cố (storeIssue: dữ liệu hỏng mở bằng dữ liệu mẫu hay dữ liệu trống) và không ghi ghi chú mẫu:
   lúc đó state không phải dữ liệu thật của người dùng, bản Markdown có thể là bản cuối còn lại. */

export const SYNC_DELAY_MS = 5000;
let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
let again = false;
/** Lần đồng bộ gần nhất: lỗi để Cài đặt hiện (missing: thư mục không còn; not-picked: chọn lại) */
export const mdStatus: { kind: '' | 'missing' | 'not-picked' | 'unsafe' | 'failed'; at: number } = { kind: '', at: 0 };
let warned = '';
/** Đã hỏi chuyển nhiều file vào .trash/ trong phiên này mà người dùng chọn Giữ: không hỏi lại tới khi mở app lần sau */
let keepAsked = false;
/** Tăng mỗi lần bật (#216): lần đồng bộ bắt đầu trước đó không báo kết quả, kể cả khi tắt rồi bật lại đúng thư mục cũ (tắt thì
    mdFolderDir() đã đổi thành '') */
let epoch = 0;

export function mdFolderAvailable() { return !!bridge()?.mdFolder; }
export function mdFolderDir(): string { return (bridge()?.mdFolder && state.settings.mdFolder && state.settings.mdFolder.dir) || ''; }

/** Thư mục nằm trong iCloud Drive, Dropbox, Google Drive, OneDrive: file sẽ được đồng bộ lên mạng bởi app đó */
export function cloudFolder(dir: string): boolean {
  return /\/Library\/Mobile Documents\/|\/Library\/CloudStorage\/|\/(Dropbox|Google Drive|OneDrive)(\/|$)|\/iCloud Drive\//i.test(dir);
}

/** Hash 53 bit (cyrb53) của chữ: đủ để biết nội dung đổi, không dùng cho bảo mật */
export function hashText(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + s.length.toString(36);
}

/** Một giá trị YAML: chuỗi JSON là chuỗi YAML hợp lệ (ngoặc kép, escape theo JSON) */
const y = (v: string) => JSON.stringify(String(v ?? ''));
/** Nguồn của ghi chú cho front matter */
function sourceOf(n: Note): string {
  if (n.tsource === 'file') return 'transcript-file';
  if (n.audio && n.audio.imported) return 'upload';
  if (n.calendar) return 'calendar';
  return n.audio || (n.transcript || []).length ? 'recording' : 'notes';
}
/** Front matter YAML: tawny_id (để tìm lại file khi đổi tên), ngày giờ, người dự, nhãn, thư mục, nguồn */
export function frontMatter(n: Note): string {
  const f = n.folder ? folderOf(n.folder) : null;
  const lines = ['---', `tawny_id: ${y(n.id)}`, `title: ${y(n.title)}`, `date: ${y(n.date)}`];
  if (n.start) lines.push(`start: ${y(n.start)}`);
  lines.push(`attendees: [${attendeesOf(n).map(id => y(whoName(n, id))).join(', ')}]`);
  lines.push(`tags: [${(n.tags || []).map(y).join(', ')}]`);
  if (f) lines.push(`folder: ${y(f.name)}`);
  lines.push(`source: ${y(sourceOf(n))}`, '---');
  return lines.join('\n');
}
/** Nội dung file của một ghi chú. mimes: id ảnh → mime (ảnh có trong kho) */
export function noteFileContent(n: Note, mimes: Record<string, string>): string {
  return `${frontMatter(n)}\n<!-- ${t('exporter.md.generated')} -->\n\n${noteMarkdownWithAssets(n, mimes)}`;
}

async function mediaOf(n: Note): Promise<MediaRecord[]> {
  const out: MediaRecord[] = [];
  for (const id of noteMediaIds(n)) { const r = await MediaDB.get(id).catch(() => undefined); if (r && r.blob) out.push(r); }
  return out;
}

/** Hẹn đồng bộ sau mỗi lần lưu; gọi nhiều lần liền chỉ chạy một lần */
export function scheduleMdSync(ms = SYNC_DELAY_MS) {
  if (!mdFolderDir()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void syncMdFolder(); }, ms);
}
/** Huỷ lần đồng bộ đang hẹn (tắt, Xoá toàn bộ dữ liệu) */
export function cancelMdSync() { if (timer) clearTimeout(timer); timer = null; again = false; }

/** Đồng bộ ngay. Đang chạy thì chạy thêm một lần sau khi xong. */
export function syncMdFolder(allowTrash = false): Promise<void> {
  if (running) { again = true; return running; }
  running = runSync(allowTrash).finally(() => { running = null; if (again) { again = false; scheduleMdSync(); } });
  return running;
}

async function runSync(allowTrash: boolean) {
  const api = bridge()?.mdFolder; const dir = mdFolderDir(); const ep = epoch;
  if (!api || !dir) return;
  // Kho đang có sự cố: state là dữ liệu dự phòng, không phải dữ liệu thật
  if (storeIssue.kind) return;
  const notes = state.notes.filter(n => !isSampleNote(n.id));
  const media = new Map<string, MediaRecord[]>();
  const docs = new Map<string, { meta: MdSyncNote; content: string }>();
  for (const n of notes) {
    const recs = noteMediaIds(n).length ? await mediaOf(n) : [];
    media.set(n.id, recs);
    const mimes: Record<string, string> = {}; recs.forEach(r => { mimes[r.id] = r.mime; });
    const content = noteFileContent(n, mimes);
    docs.set(n.id, { meta: { id: n.id, date: n.date, title: n.title, hash: hashText(content) }, content });
  }
  const metas = [...docs.values()].map(d => d.meta);
  // Tắt hay đổi thư mục trong lúc chờ (đọc ảnh, tiến trình chính đang ghi, #216): không gửi tiếp, không báo kết quả cũ
  const moved = () => epoch !== ep || mdFolderDir() !== dir;
  let r: MdSyncResult;
  try {
    r = await api.sync(dir, metas, allowTrash);
    if (moved()) return;
    if (r.ok && r.need.length) {
      const need = new Set(r.need);
      const full: MdSyncNote[] = [];
      for (const m of metas) {
        if (!need.has(m.id)) { full.push(m); continue; }
        const assets = await Promise.all((media.get(m.id) || []).map(async rec => ({ name: assetPath(rec.id, rec.mime).slice('assets/'.length), data: new Uint8Array(await rec.blob.arrayBuffer()) })));
        full.push({ ...m, content: docs.get(m.id)!.content, assets });
      }
      if (moved()) return;
      const r2 = await api.sync(dir, full, allowTrash);
      if (moved()) return;
      r = r2.ok ? { ...r2, renamed: [...r.renamed, ...r2.renamed], trashed: [...r.trashed, ...r2.trashed] } : r2;
    }
  } catch (e) { if (moved()) return; r = { ok: false, kind: 'unsafe' }; }
  report(r);
  if (r.ok && r.held && !allowTrash && !keepAsked) askTrash(r.held);
}

function report(r: MdSyncResult) {
  const kind = r.ok === false ? r.kind : r.failed.length ? 'failed' : '';
  mdStatus.kind = kind; mdStatus.at = Date.now();
  if (!kind) { warned = ''; return; }
  if (warned === kind) return;
  warned = kind;
  toast(t(kind === 'missing' ? 'exporter.md.missing' : kind === 'not-picked' ? 'exporter.md.notPicked' : 'exporter.md.failed'), 'error', 8000);
}

/** Nhiều ghi chú biến mất cùng lúc (khôi phục bản sao lưu, xoá nhiều): hỏi trước khi chuyển file vào .trash/ */
function askTrash(count: number) {
  keepAsked = true;
  confirmModal({ title: t('exporter.md.trashTitle'), text: t('exporter.md.trashText', { count }), okLabel: t('exporter.md.trashOk'), onOk() { keepAsked = false; void syncMdFolder(true); } });
}

/** Chọn thư mục (hộp native) rồi bật và đồng bộ ngay */
export async function pickMdFolder(): Promise<boolean> {
  const api = bridge()?.mdFolder; if (!api) return false;
  const r = await api.pick();
  if (!r) return false;
  if ('error' in r) { toast(t('exporter.md.appData'), 'error', 6000); return false; }
  state.settings.mdFolder = { dir: r.dir }; epoch++;
  warned = ''; keepAsked = false; mdStatus.kind = '';
  save();
  toast(t('exporter.md.on', { dir: esc(r.dir) }), 'success', 4500);
  await syncMdFolder();
  return true;
}
/** Tắt: không ghi nữa, file đã ghi giữ nguyên (chỉ mục ở tiến trình chính giữ lại để bật lại không sinh bản trùng) */
export function turnOffMdFolder() {
  cancelMdSync();
  // Lần ghi đang chạy ở tiến trình chính dừng (#216: ghi lần đầu kéo dài vài giây)
  void bridge()?.mdFolder?.stop?.().catch(() => {});
  delete state.settings.mdFolder;
  mdStatus.kind = ''; warned = '';
  save();
  toast(t('exporter.md.off'), 'info', 4500);
}
