import { isDesktop } from '../config/platform';
import { esc } from '../core/dom';
import { rec, recOpening, state } from '../core/state';
import { toast } from '../core/toast';
import { storeIssue } from '../data/store';
import { whisperModelMissing } from '../desktop/model-status';
import { t } from '../i18n';
import { overlayState } from '../overlays/focus';
import { bridge, type InboxFile, type InboxState } from '../platform/bridge';
import { render, settingsHome } from '../router';
import { importInboxAudio } from '../transcript/import';
import { drainQueue } from '../transcript/queue';
import { usesBundled } from '../transcript/whisper';
import { MIME } from './drop';

/* =====================================================================
   THƯ MỤC NHẬP TỰ ĐỘNG (#157, bản desktop). Tiến trình chính (electron/inbox.ts) theo dõi thư mục và cấp từng file theo mã;
   ở đây nhập lần lượt: đọc file, lưu âm thanh và ghi chú xuống đĩa, rồi mới báo xong để file được chuyển vào Imported/.
   Chép lời và tóm tắt chạy nền qua hàng chờ #56 (transcript/queue.ts).
   Chạy nền hoàn toàn: không đổi màn, không mở hộp thoại, chỉ toast. Đang ghi âm hay sắp ghi thì chờ ghi xong.
   ===================================================================== */
const PIECE = 8 * 1024 * 1024;
export const HOLD_MS = 2000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export const inbox: { state: InboxState | null } = { state: null };
export const inboxAvailable = () => isDesktop() && !!bridge()?.inbox;

/** Đang ghi, đang chuẩn bị ghi hay đếm ngược */
const held = () => !!rec.active || recOpening() || overlayState().cd;
/** Chưa qua màn chào, hay kho đang mở bằng dữ liệu dự phòng: không nhập, file ở nguyên trong thư mục */
const closed = () => !state.settings.onboarded || !!storeIssue.kind;
async function free() { while (held()) await sleep(HOLD_MS); }

/** File đã báo chưa lưu được trong phiên này: không báo lại mỗi lần thử */
const told = new Set<string>();
let pumping = false;

async function readInboxFile(f: InboxFile): Promise<File> {
  const api = bridge()!.inbox!;
  let blob = new Blob([]);
  for (let at = 0; at < f.size; at += PIECE) blob = new Blob([blob, await api.read(f.id, at, Math.min(f.size, at + PIECE)) as BlobPart]);
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  return new File([blob], f.name, { type: MIME[ext] || '' });
}

/** Nhập mọi file đang chờ, lần lượt. Gọi lại khi đang chạy thì bỏ qua: vòng đang chạy hỏi file kế tiếp tới khi hết. */
export async function pumpInbox() {
  const api = bridge()?.inbox; if (!api || pumping || closed()) return;
  pumping = true; let count = 0;
  try {
    for (;;) {
      await free(); if (closed()) break;
      const f = await api.next(); if (!f) break;
      if (f.kind === 'dup') { toast(t('recording.inbox.dup', { file: esc(f.name) }), 'info', 5000); continue; }
      // Băm file lớn mất vài giây: có thể đã bắt đầu ghi trong lúc đó
      await free();
      // replaceState (Xoá toàn bộ, đặt lại, khôi phục) thay đối tượng settings
      const who = state.settings; const alive = () => state.settings === who && !closed();
      const r = alive() ? await importInboxAudio(f, () => readInboxFile(f), alive).catch(() => ({ retry: true as const })) : { retry: true as const };
      if ('note' in r) { if (await api.done(f.id)) count++; continue; }
      if ('fail' in r) { await api.fail(f.id, r.fail); toast(t(`settings.inbox.bad.${r.fail}`, { file: esc(f.name) }), 'error', 8000); continue; }
      await api.release(f.id);
      if (alive() && !told.has(f.name)) { told.add(f.name); toast(t('recording.inbox.retry', { file: esc(f.name) }), 'error', 8000); }
    }
  } catch { /* tiến trình chính vừa tắt hay đổi thư mục: lần báo sau chạy lại */ } finally { pumping = false; }
  if (count) toast(t(usesBundled() && await whisperModelMissing() ? 'recording.inbox.importedNoModel' : 'recording.inbox.imported', { count }), 'success', 5000);
  void drainQueue();
}

function show(s: InboxState) {
  const was = inbox.state; inbox.state = { ...s, icloud: s.icloud ?? was?.icloud };
  // Chỉ vẽ lại Cài đặt khi phần nhìn thấy đổi
  const seen = (x: InboxState | null) => x && JSON.stringify([x.dir, x.status, x.downloading, x.bad, x.icloud]);
  if (seen(was) !== seen(inbox.state) && settingsHome()) render();
}
let loading = false;
/** Đọc trạng thái lần đầu Cài đặt cần; xong thì vẽ lại */
export async function loadInbox() {
  const api = bridge()?.inbox; if (!api || loading) return;
  loading = true;
  try { show(await api.state()); } catch { /* vẽ lần sau đọc lại */ } finally { loading = false; }
}

async function turnOn(get: () => Promise<InboxState | { error: 'app-data' } | null>) {
  const r = await get().catch(() => null);
  if (!r) return;
  if ('error' in r) { toast(t('recording.inbox.appData'), 'error', 6000); return; }
  show(r);
  toast(t('recording.inbox.on', { dir: esc(r.dir.split(/[\\/]/).pop() || r.dir) }), 'success', 4500);
}
export async function pickInbox() { const api = bridge()?.inbox; if (api) await turnOn(api.pick); }
export async function useIcloudInbox() {
  const api = bridge()?.inbox; if (!api) return;
  await turnOn(async () => { const r = await api.icloud().catch(() => null); if (!r) toast(t('recording.inbox.icloudFail'), 'error', 6000); return r; });
}
export async function turnOffInbox() {
  const api = bridge()?.inbox; if (!api) return;
  await api.off(); await loadInbox();
  toast(t('recording.inbox.off'), 'info', 4500);
}

export function initInbox() {
  const api = bridge()?.inbox; if (!api || !isDesktop()) return;
  api.onChange(s => { show(s); if (s.ready) void pumpInbox(); });
  void pumpInbox();
}
