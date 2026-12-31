import { esc, icon } from '../core/dom';
import { rec, state } from '../core/state';
import { stay } from '../core/stay';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { overlayState } from '../overlays/focus';
import { bridge, type OpenedFile } from '../platform/bridge';
import { go, route } from '../router';
import { importFile, importMaxBytes, isImportFile, isMediaFile, tooBigText } from '../transcript/import';
import { usesWhisper, whisperRunning, whisperTranscribe } from '../transcript/whisper';
import { enhance } from '../ai/summary';
import { t } from '../i18n';

/* Kéo thả file ghi âm vào cửa sổ (#75), và file mở từ Finder/Dock ở bản desktop (electron/open-files.ts).
   Điều kiện chặn giống đường cũ (nút Tải file lên, phím tắt): chưa làm quen; có hộp thoại, menu kéo, bảng lệnh hay đếm ngược;
   gắn vào ghi chú khi đang ghi âm (nút trong trình soạn ẩn khi rec.active). Tạo ghi chú mới khi đang ghi thì được (nút ở màn Ghi âm).
   Chỉ xử lý khi kéo file (dataTransfer.types có 'Files'): kéo chữ hay kéo trong app không bị chặn.
   Ở màn ghi chú: một file thì gắn vào ghi chú đó (có hộp "Ghi đè" như khi chọn file). Còn lại: mỗi file một ghi chú mới,
   nhập lần lượt; nhiều file thì tạo lời thoại lần lượt ở thanh xử lý (whisper chạy nền, từng file một).
   File nhận: âm thanh, video (chỉ lấy tiếng) và lời thoại .vtt/.srt/.txt (#164). Trộn nhiều loại thì mỗi file vẫn một ghi chú riêng,
   không ghép lời thoại vào bản ghi. */

export const MIME: Record<string, string> = { m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg', aac: 'audio/aac',
  mp4: 'video/mp4', m4v: 'video/x-m4v', mov: 'video/quicktime', vtt: 'text/vtt', srt: 'application/x-subrip', txt: 'text/plain' };

/** Ghi chú đang mở để gắn file vào, hoặc null (tạo ghi chú mới) */
function dropTarget(): string | null {
  const r = route(); if (r.name !== 'note') return null;
  const id = r.arg.split('?')[0]; return noteById(id) ? id : null;
}

let depth = 0;
function zone(show: boolean) {
  let el = document.getElementById('drop-root');
  if (!show) { el?.remove(); return; }
  const text = dropTarget() ? t('transcript.drop.attach') : t('transcript.drop.new');
  if (!el) { el = document.createElement('div'); el.id = 'drop-root'; el.className = 'drop-zone'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  const html = `<div class="drop-card">${icon('upload')}<strong>${esc(text)}</strong><span class="small muted">${esc(t('transcript.drop.types'))}</span></div>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}

const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');

/** Nhập các file đã thả/mở. target: ghi chú để gắn (chỉ khi đúng một file nhập được) */
export async function importFiles(files: File[], target: string | null = null) {
  if (!files.length) return;
  if (!state.settings.onboarded) { toast(t('desktop.finishOnboarding'), 'info', 3500); return; }
  // Như nút Tải file lên: đang có hộp thoại hay đếm ngược thì không mở thêm (hộp Ghi đè, hộp whisper thay hộp đang gõ dở)
  const ov = overlayState();
  if (ov.modal || ov.cd || ov.drawer || ov.pal) { toast(t('desktop.menu.closeDialogFirst'), 'info', 3500); return; }
  // Như nút Tải file lên trong trình soạn (ẩn khi đang ghi): không gắn file vào ghi chú khi đang ghi; ghi chú mới thì vẫn được
  if (target && rec.active) { toast(t('transcript.drop.recording'), 'error', 4500); return; }
  const ok = files.filter(isImportFile);
  const rejected = files.length - ok.length;
  if (rejected) toast(ok.length ? t('transcript.drop.skipped', { count: rejected }) : t('transcript.import.notAudio'), 'error', 4500);
  if (!ok.length) return;
  if (ok.length === 1) { await importFile(ok[0], { target }); return; }
  const was = stay(); const ids: string[] = [];
  for (const f of ok) { const id = await importFile(f, { target: null, batch: true }); if (id) ids.push(id); }
  if (!ids.length) return;
  if (was.here()) go('note/' + ids[0]); // người dùng đã sang chỗ khác hay đang gõ trong lúc đọc file thì ở yên
  toast(t('transcript.drop.imported', { count: ids.length }), 'success', 4500);
  // Tạo lời thoại lần lượt ở thanh xử lý; ghi chú nào lỗi thì hộp lỗi hiện, các file sau vẫn chạy.
  // Ghi chú nhập từ file lời thoại đã có lời thoại: tự tóm tắt như sau khi ghi (autoEnhance)
  for (const id of ids) {
    const n = noteById(id); if (!n) continue;
    if (n.tsource === 'file') { if (state.settings.autoEnhance) await enhance(id, { auto: true }); continue; }
    // Hàng chờ có thể đã lấy ghi chú này (model vừa tải xong)
    if (usesWhisper() && n.tsource === 'whisper-pending' && !whisperRunning(id)) await whisperTranscribe(id, { confirmed: true, bg: true });
  }
}

/** File từ tiến trình chính (Finder/Dock): đổi thành File như khi chọn file; file không đọc được thì báo lý do */
export function openedToFiles(list: OpenedFile[]): File[] {
  const out: File[] = [];
  for (const f of list) {
    if (f.data) { const ext = (f.name.split('.').pop() || '').toLowerCase(); out.push(new File([f.data as BlobPart], f.name, { type: MIME[ext] || '' })); continue; }
    // Không có byte: file lạ (đi đường báo lỗi chung bằng File rỗng), quá lớn, hay không đọc được (kể cả file 0 byte)
    if (!isImportFile({ name: f.name })) out.push(new File([], f.name));
    // Finder: electron/open-files.ts đọc cả file vào bộ nhớ nên giữ giới hạn không theo luồng (#224)
    else if (!f.size && isMediaFile({ name: f.name })) toast(t('transcript.import.unreadableName', { file: esc(f.name) }), 'error', 8000);
    else toast(f.size > importMaxBytes({ name: f.name }) ? tooBigText({ name: f.name }, false) : t('transcript.drop.unreadable', { file: esc(f.name) }), 'error', 4500);
  }
  return out;
}

export function installDrop() {
  window.addEventListener('dragenter', e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth++;
    if (!overlayState().modal) zone(true);
  });
  window.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    // Không preventDefault thì Chromium mở file (bản desktop chặn điều hướng nên thả xong không có gì xảy ra)
    e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', e => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1); if (!depth) zone(false);
  });
  window.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    // Ảnh thả vào ô ghi chú tay đã được events/content.ts nhận (#58): chỉ ẩn vùng thả
    const taken = e.defaultPrevented;
    e.preventDefault(); depth = 0; zone(false);
    if (taken) return;
    void importFiles(Array.from(e.dataTransfer!.files || []), dropTarget());
  });
  bridge()?.files?.onOpen(list => { void importFiles(openedToFiles(list)); });
}
