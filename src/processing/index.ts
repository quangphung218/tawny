import { announce } from '../core/announce';
import { $, setText } from '../core/dom';
import { fmtTimer } from '../core/format';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { enhance } from '../ai/summary';
import { renderDetect } from '../detect';
import { withFirstRun } from '../screens/first-run';
import { renderRecbar } from '../shell';
import { needsRedo } from '../transcript/live';
import { postLive, whisperTranscribe } from '../transcript/whisper';

/* ---------- Xử lý sau khi ghi: tạo lời thoại rồi tóm tắt, chạy nền ---------- */
export const proc: Record<string, any> = { noteId: null, stage: '', detail: '', ctrl: null, t0: 0, timer: null };
export function procStart(n, stage, detail, ctrl?) {
  clearInterval(proc.timer); Object.assign(proc, { noteId: n.id, stage, detail: detail || '', ctrl: ctrl || null, t0: Date.now() });
  proc.timer = setInterval(() => { const el = $('#proc-time'); if (el) setText(el, fmtTimer(Math.round((Date.now() - proc.t0) / 1000))); }, 1000);
  renderRecbar(); renderDetect(); announce(withFirstRun(`${stage}: ${n.title}`));
}
export function procSet(detail) { proc.detail = detail; const el = $('#proc-detail'); if (el) setText(el, detail); }
export function procEnd() { clearInterval(proc.timer); Object.assign(proc, { noteId: null, ctrl: null, detail: '' }); renderRecbar(); renderDetect(); }
export function autoProcess(n) {
  if (n.tsource === 'whisper-pending' || needsRedo(n)) { whisperTranscribe(n.id, { then: 'enhance', confirmed: true, bg: true }); return; }
  // Lời thoại trực tiếp xong, còn tách người nói (#61): tách, gộp dòng, rồi tóm tắt
  if (n.whisper && n.whisper.post) { postLive(n.id, { then: 'enhance', bg: true }); return; }
  if (n.raw.trim() || n.transcript.length) { enhance(n.id, { bg: true, auto: true }); return; }
  toast(t('ai.proc.saved'), 'success');
}
