import { esc, icon } from '../core/dom';
import { rec, state } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { overlayState } from '../overlays/focus';
import { bridge, type OpenedFile } from '../platform/bridge';
import { go, route } from '../router';
import { importAudio, isAudioFile } from '../transcript/import';
import { usesWhisper, whisperTranscribe } from '../transcript/whisper';
import { t } from '../i18n';

/* Kéo thả file ghi âm vào cửa sổ (#75), và file mở từ Finder/Dock ở bản desktop (electron/open-files.ts).
   Điều kiện chặn giống đường cũ (nút Tải file lên, phím tắt): chưa làm quen; có hộp thoại, menu kéo, bảng lệnh hay đếm ngược;
   gắn vào ghi chú khi đang ghi âm (nút trong trình soạn ẩn khi rec.active). Tạo ghi chú mới khi đang ghi thì được (nút ở màn Ghi âm).
   Chỉ xử lý khi kéo file (dataTransfer.types có 'Files'): kéo chữ hay kéo trong app không bị chặn.
   Ở màn ghi chú: một file thì gắn vào ghi chú đó (có hộp "Ghi đè" như khi chọn file). Còn lại: mỗi file một ghi chú mới,
   nhập lần lượt; nhiều file thì tạo lời thoại lần lượt ở thanh xử lý (whisper chạy nền, từng file một). */

const MIME: Record<string, string> = { m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg', aac: 'audio/aac' };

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

/** Nhập các file đã thả/mở. target: ghi chú để gắn (chỉ khi đúng một file âm thanh) */
export async function importFiles(files: File[], target: string | null = null) {
  if (!files.length) return;
  if (!state.settings.onboarded) { toast(t('desktop.finishOnboarding'), 'info', 3500); return; }
  // Như nút Tải file lên: đang có hộp thoại hay đếm ngược thì không mở thêm (hộp Ghi đè, hộp whisper thay hộp đang gõ dở)
  const ov = overlayState();
  if (ov.modal || ov.cd || ov.drawer || ov.pal) { toast(t('desktop.menu.closeDialogFirst'), 'info', 3500); return; }
  // Như nút Tải file lên trong trình soạn (ẩn khi đang ghi): không gắn file vào ghi chú khi đang ghi; ghi chú mới thì vẫn được
  if (target && rec.active) { toast(t('transcript.drop.recording'), 'error', 4500); return; }
  const audio = files.filter(isAudioFile);
  const rejected = files.length - audio.length;
  if (rejected) toast(audio.length ? t('transcript.drop.skipped', { count: rejected }) : t('transcript.import.notAudio'), 'error', 4500);
  if (!audio.length) return;
  if (audio.length === 1) { await importAudio(audio[0], { target }); return; }
  const ids: string[] = [];
  for (const f of audio) { const id = await importAudio(f, { target: null, batch: true }); if (id) ids.push(id); }
  if (!ids.length) return;
  go('note/' + ids[0]);
  toast(t('transcript.drop.imported', { count: ids.length }), 'success', 4500);
  // Tạo lời thoại lần lượt ở thanh xử lý; ghi chú nào lỗi thì hộp lỗi hiện, các file sau vẫn chạy
  if (usesWhisper()) for (const id of ids) await whisperTranscribe(id, { confirmed: true, bg: true });
}

/** File từ tiến trình chính (Finder/Dock): đổi thành File như khi chọn file; file không đọc được thì báo lý do */
export function openedToFiles(list: OpenedFile[]): File[] {
  const out: File[] = [];
  for (const f of list) {
    if (f.data) { const ext = (f.name.split('.').pop() || '').toLowerCase(); out.push(new File([f.data as BlobPart], f.name, { type: MIME[ext] || '' })); continue; }
    if (!isAudioFile({ name: f.name })) out.push(new File([], f.name));
    else toast(f.size > 500 * 1024 * 1024 ? t('transcript.import.tooBig') : t('transcript.drop.unreadable', { file: esc(f.name) }), 'error', 4500);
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
