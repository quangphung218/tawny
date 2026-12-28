import { recCfg } from '../config/recording';
import { $, esc, icon, setText } from '../core/dom';
import { rec } from '../core/state';
import { toast } from '../core/toast';
import { noteById } from '../data/query';
import { save } from '../data/save';
import { keepWords, wordsFor } from '../data/terms';
import type { Note, TranscriptLine } from '../data/types';
import { models, onModels, pct, refreshModels, rowTotal, setList } from '../desktop/model-status';
import { modelErrText, sizeText } from '../desktop/model-text';
import { syncCompanion } from '../detect/companion';
import { t } from '../i18n';
import { confirmModal } from '../overlays/modal';
import { bridge, type WModelRow } from '../platform/bridge';
import { render } from '../router';
import type { Track } from '../transcript/segmenter';
import { linesBefore, lineTr, Translator } from '../transcript/translate';
import { yieldTranslate } from '../transcript/translate-note';
import { media, recHasTracks } from './capture';
import { stageTranslated } from './live-stage';
import { lineVoice } from './line-voice';

/* =====================================================================
   NÚT DỊCH VÀ PHẦN NỐI DỊCH VỚI BẢN ĐANG GHI (#287, #328, #329): câu tiếng Anh, tiếng Nhật của "Người khác" → tiếng Việt.
   Mặc định tắt. Bật lần đầu thì hỏi rồi tải model (dùng trình tải model sẵn có); tải xong lúc còn đang ghi thì dịch từ câu sau.
   llama-server chỉ chạy từ lúc bắt đầu ghi (hay lúc bật) tới lúc dừng ghi (hay lúc tắt).
   ===================================================================== */
const row = (): WModelRow | null => models.list?.translate || null;
const retrying = (r: WModelRow) => r.error === 'network' || r.error === 'stalled';
/** Có nút dịch: bản desktop có llama-server, đang ghi hai kênh có lời thoại trực tiếp. Còn lại (chỉ micro, chưa có model chép lời, trình duyệt
    chép, bản mẫu, bản web) thì không có câu nào của "Người khác" để dịch: ẩn nút, không khoá */
export const canTranslate = (n: Note) => !!row() && !!bridge()?.translate && recHasTracks(n) && !!media.live?.session.ok;
/** off: tắt, hay đã bật mà model bị xoá. loading: đang tải model */
export function translateState(): 'off' | 'loading' | 'on' {
  const r = row(); if (!r || !recCfg().translate) return 'off';
  return r.state === 'ready' ? 'on' : r.state === 'downloading' || retrying(r) ? 'loading' : 'off';
}
/** Đang dịch cho bản đang ghi: cửa sổ nổi và màn đang ghi chừa chỗ cho câu gốc cỡ nhỏ */
export const translating = () => !!now;

let now: { t: Translator; noteId: string } | null = null;
/** Bật hay dừng cho khớp với bản ghi, cài đặt và model. Gọi khi một trong ba thứ đổi. */
export function syncTranslate() {
  const n = rec.active ? noteById(rec.noteId) as Note | null : null; const api = bridge()?.translate;
  // Bật dịch trong lúc ghi thì sau cuộc họp app dịch cả lời thoại (transcript/translate-note.ts). Nhớ vào ghi chú ngay, vì app có thể tắt giữa chừng
  if (n && api && canTranslate(n)) { const on = translateState() !== 'off'; if (on !== !!n.tr?.on) { if (on) n.tr = { on: true }; else delete n.tr; save(); } }
  const want = !!n && !!api && canTranslate(n) && translateState() === 'on';
  if (now && (!want || now.noteId !== n!.id)) { const { t: old } = now; now = null; old.stop(); api?.stop(); }
  if (!want || now) return;
  now = { noteId: n!.id, t: new Translator({ send: async a => (await api!.line(a)) || '', abort: id => api!.abort(id), onChange: l => { keepCaption(l); shown(l); } }) };
  void api!.start();
}
const shown = (l: TranscriptLine) => { stageTranslated(l); syncCompanion(); };
/** Nhớ phụ đề đã hiện: sau cuộc họp, bản dịch cuối đánh dấu các dòng khác với nó. Lưu cùng lần lưu của câu sau hay lúc dừng ghi */
function keepCaption(l: TranscriptLine) {
  const tr = lineTr(l)?.tr; const n = rec.active ? noteById(rec.noteId) as Note | null : null; if (!tr || !n || typeof l[2] !== 'number') return;
  (n.captions ??= []).push([l[2], l[3] ?? l[2], tr]);
}
/** Câu vừa hiện. lang: ngôn ngữ đã dùng để chép câu này */
export function translateNew(n: Note, line: TranscriptLine, track?: Track, lang?: string) {
  if (now?.noteId !== n.id || track !== 'them' || (lang !== 'en' && lang !== 'ja')) return;
  now.t.add(line, linesBefore(n.transcript, line, l => lineVoice(l) === 'them'), wordsFor(line[1], keepWords(n))); shown(line);
}
/** Phần cuối của câu vừa đổi (live.ts fixLine). was: chữ cũ */
export function translateFixed(n: Note, line: TranscriptLine, was: string) {
  if (now?.noteId !== n.id) return;
  if (now.t.change(line, was)) now.t.add(line, linesBefore(n.transcript, line, l => lineVoice(l) === 'them'), wordsFor(line[1], keepWords(n)));
  shown(line);
}
/** Whisper bắt đầu hay xong một đoạn: nhường GPU */
export function holdTranslate(busy: boolean) {
  // Lời thoại trực tiếp đã lỗi: không còn câu nào để dịch, tắt server thay vì để chạy tới hết bản ghi
  if (now && !media.live?.session.ok) { syncTranslate(); render(); return; }
  now?.t.hold(busy);
}

/* ---------- Nút ---------- */
function face() {
  const s = translateState(); const r = row();
  if (s === 'loading' && r && retrying(r)) return { on: true, loading: true, text: t('recording.translate.offline'), label: `${t('recording.translate.label')}. ${modelErrText(r.error!)}` };
  const p = s === 'loading' && r ? pct(r.have, rowTotal(r)) : 0; const label = s === 'loading' ? t('recording.translate.loading', { pct: p }) : t('recording.translate.label');
  return { on: s !== 'off', loading: s === 'loading', text: s === 'loading' ? `${p}%` : t('recording.translate.button'), label };
}
export function translateButtonHtml(n: Note) {
  if (!canTranslate(n)) return '';
  const f = face();
  return `<button class="btn btn-sm btn-ghost rec-translate${f.loading ? ' is-getting' : ''}" id="rec-translate" data-action="rec-translate" aria-pressed="${esc(f.on)}" aria-label="${esc(f.label)}" title="${esc(f.label)}">${icon('globe', 'icon icon-sm')}<span class="rec-translate-text">${esc(f.text)}</span></button>`;
}
/** Mục trong menu "+" khi cửa sổ hẹp không có chỗ cho nút */
export const translateMenuItem = () => { const f = face(); return { label: f.label, checked: f.on, action: 'rec-translate' }; };
function paintButton() {
  const b = $('#rec-translate') as HTMLElement | null; if (!b) return;
  const f = face(); setText($('.rec-translate-text', b), f.text); b.classList.toggle('is-getting', f.loading);
  for (const [k, v] of [['aria-pressed', String(f.on)], ['aria-label', f.label], ['title', f.label]] as const) if (b.getAttribute(k) !== v) b.setAttribute(k, v);
}
function set(on: boolean) { recCfg().translate = on; save(); syncTranslate(); render(); syncCompanion(); }
async function get(r: WModelRow) { const api = bridge()!.whisperModels!; recCfg().translate = true; save(); setList(await api.download(r.id)); render(); }

/** Bấm nút. Tắt lúc đang tải là tạm dừng tải: phần đã tải còn nguyên, bật lại thì tải tiếp. */
export function toggleTranslate() {
  const r = row(); const api = bridge()?.whisperModels; if (!r || !api) return;
  const s = translateState();
  if (s === 'loading') void api.pause(r.id).then(setList);
  if (s !== 'off') { set(false); return; }
  if (r.state === 'ready') { set(true); return; }
  if (r.state !== 'none') { void get(r); return; }
  confirmModal({ title: t('recording.translate.getTitle'), text: t('recording.translate.getText', { size: sizeText(r.sizeMB * 1e6) }), okLabel: t('recording.translate.getOk'), onOk() { void get(r); } });
}
let was = '';
/** Đã nói về lần mất mạng của lượt tải này. Trình tải tự thử lại nên lỗi có thể tới nhiều lần. */
let toldOffline = false;
onModels(() => {
  const r = row(); const s = translateState();
  // Tải hỏng mà không tự thử lại (sai file, hết chỗ, máy chủ từ chối): nút về tắt và nói lý do một lần
  if (r?.error && was === 'loading' && s === 'off' && recCfg().translate) { recCfg().translate = false; save(); toast(modelErrText(r.error), 'error', 6000); }
  if (s !== 'loading') toldOffline = false;
  else if (r && retrying(r) && rec.active && !toldOffline) { toldOffline = true; toast(modelErrText(r.error!), 'error', 6000); }
  if (s !== was) { was = s; syncTranslate(); }
  paintButton();
});
/** Bắt đầu ghi: danh sách model có thể chưa đọc */
export function startTranslateRec() { yieldTranslate(); syncTranslate(); if (!models.list) void refreshModels().then(l => { if (l?.translate && rec.active) { syncTranslate(); render(); } }); }
