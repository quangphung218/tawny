import { $$, esc, icon, setText } from '../core/dom';
import { rec } from '../core/state';
import { noteLang } from '../data/meeting-lang';
import { noteById } from '../data/query';
import type { Note } from '../data/types';
import { eta, modelErrText, modelPart, sizeText } from '../desktop/model-text';
import { models, onModels, pct, rowTotal } from '../desktop/model-status';
import { t } from '../i18n';
import type { WModelRow } from '../platform/bridge';
import { mascot } from '../shell/widgets';
import { liveTailBusy } from './live';
import { gaveUp, willRun } from './queue';
import { usesBundled, usesWhisper, whisperRunning } from './whisper';

/* =====================================================================
   GHI CHÚ CHỜ LỜI THOẠI (#321): bản ghi xong khi model chép lời chưa có (n.whisperQueue, transcript/queue.ts).
   Khung lời thoại báo tiến độ tải, lúc tải bị dừng, hay chưa tải. Tải xong thì hàng chờ tự chép lời, không cần bấm.
   Tiến độ tới 4 lần mỗi giây trong lúc người dùng có thể đang gõ ghi chú: patchWait chỉ đổi chữ, thuộc tính và hidden,
   không gỡ node nào (gỡ node làm Chromium cắt nhóm hoàn tác, #233).
   ===================================================================== */
/** download: đang nhận dữ liệu. stopped: tải dở và không nhận dữ liệu. none: chưa tải model nào. turn: có model, chờ tới lượt chép. */
export type WaitKind = 'download' | 'stopped' | 'none' | 'turn';
export interface WaitState { kind: WaitKind; row: WModelRow | null }

/** Ghi chú có đang chờ lời thoại không, và chờ gì. null: không chờ (không có bản ghi, đang chép, đã thử mà lỗi, dùng cách chép khác). */
export function waitState(n: Note): WaitState | null { return n.transcript.length ? null : queueState(n); }
function queueState(n: Note): WaitState | null {
  if (!n.whisperQueue || !n.audio || n.noSpeech === n.audio.id || whisperRunning(n.id) || (rec.active && rec.noteId === n.id) || gaveUp(n)) return null;
  // Vừa dừng ghi, đang chép nốt đoạn cuối (recording/capture.ts liveDone)
  if (liveTailBusy(n.id)) return { kind: 'turn', row: null };
  const l = models.list;
  if (l && !l.ready && usesWhisper() && usesBundled()) {
    const row = l.models.find(r => r.state === 'downloading') || l.models.find(r => r.error) || l.models.find(r => r.state === 'partial') || l.models.find(r => r.recommended) || null;
    // Vừa tải xong, app đang chuyển sang dùng model này
    if (row?.state === 'ready') return { kind: 'turn', row: null };
    return { kind: row?.state === 'downloading' ? 'download' : row && (row.error || row.state === 'partial') ? 'stopped' : 'none', row };
  }
  return willRun(n) ? { kind: 'turn', row: null } : null;
}

/** Lời thoại của file ghi âm chưa đủ (#358). busy: đang chép. waiting: sẽ tự chép. none: không có gì tự chạy, người dùng bấm Tạo lời thoại.
    silent: đã chép mà không có lời nói. '': không có file ghi âm, hay lời thoại đã xong. */
export function textState(n: Note): 'busy' | 'waiting' | 'none' | 'silent' | '' {
  if (liveTailBusy(n.id)) return 'waiting'; // file ghi âm có thể còn đang lưu
  if (!n.audio || (n.transcript.length && n.tsource !== 'whisper-pending') || (rec.active && rec.noteId === n.id)) return '';
  if (whisperRunning(n.id)) return 'busy';
  return queueState(n) ? 'waiting' : n.noSpeech === n.audio.id ? 'silent' : 'none';
}

function view(n: Note, { kind, row }: WaitState) {
  const part = modelPart(noteLang(n));
  const later = t(n.whisperQueue?.then === 'enhance' ? 'editor.wait.laterSummary' : 'editor.wait.later');
  const total = row ? rowTotal(row) : 0;
  const count = row && row.have ? t('editor.wait.count', { pct: pct(row.have, total), size: sizeText(total) }) : '';
  const bar = kind === 'download' || (kind === 'stopped' && !!count);
  return {
    mood: kind === 'download' || kind === 'turn' ? 'listening' : 'sleep',
    title: kind === 'turn' ? t('editor.wait.turn') : t(kind === 'download' ? 'editor.wait.getting' : kind === 'stopped' ? 'editor.wait.stopped' : 'editor.wait.need', { part }),
    hint: kind === 'stopped' ? (row?.error ? modelErrText(row.error) : t('editor.wait.paused')) : [kind === 'download' && row ? eta(row) : '', later].filter(Boolean).join(' '),
    bar, p: bar && total ? Math.min(1, row!.have / total).toFixed(4) : '0', count: bar ? count : '',
    btn: !row || kind === 'download' || kind === 'turn' ? '' : kind === 'none' ? t('transcript.queue.get', { size: row.sizeMB }) : row.error ? t('common.retry') : t('firstRun.model.resume'),
    model: row?.id || '',
  };
}

export function waitHtml(n: Note, w: WaitState) {
  const v = view(n, w); const off = (on: unknown) => (on ? '' : ' hidden');
  return `<div class="listen-state wait-state" data-wait="${esc(n.id)}" data-kind="${esc(w.kind)}" tabindex="-1">${mascot(v.mood)}<strong data-w="title" aria-live="polite">${v.title}</strong><span class="small" data-w="hint">${v.hint}</span>
    <span class="progress" data-w="bar" aria-hidden="true"${off(v.bar)}><span style="--p:${esc(v.p)}"></span></span><span class="small" data-w="count"${off(v.count)}>${v.count}</span>
    <button type="button" class="btn btn-sm btn-primary" data-w="btn" data-action="wm-download" data-model="${esc(v.model)}"${off(v.btn)}>${icon('download', 'icon icon-sm')}<span>${v.btn}</span></button></div>`;
}

/** Vá khung chờ của ghi chú đang mở khi trạng thái model đổi. */
export function patchWait() {
  if (typeof document === 'undefined') return;
  for (const box of $$('[data-wait]')) {
    const n = noteById(box.dataset.wait); const w = n && waitState(n); if (!w) continue; // hết chờ: nơi đổi trạng thái (whisper.ts) vẽ lại
    const v = view(n, w); const el = (k: string) => box.querySelector('[data-w="' + k + '"]') as HTMLElement;
    const m = box.querySelector('.mascot');
    if (m && !m.classList.contains('mascot--' + v.mood)) { m.classList.remove('mascot--listening', 'mascot--sleep'); m.classList.add('mascot--' + v.mood); }
    box.dataset.kind = w.kind;
    setText(el('title'), v.title); setText(el('hint'), v.hint); setText(el('count'), v.count);
    el('count').hidden = !v.count; el('bar').hidden = !v.bar;
    (el('bar').firstElementChild as HTMLElement).style.setProperty('--p', v.p);
    const btn = el('btn'); btn.dataset.model = v.model; setText(btn.lastElementChild!, v.btn);
    // Bấm Thử lại thì nút ẩn: giữ focus ở khung này, không rơi về đầu trang
    if (!v.btn && document.activeElement === btn) box.focus();
    btn.hidden = !v.btn;
  }
}
onModels(patchWait);
