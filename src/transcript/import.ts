import { isDesktop } from '../config/platform';
import { $, esc } from '../core/dom';
import { state } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { blankNote, noteById, uid } from '../data/query';
import { save } from '../data/save';
import { confirmModal } from '../overlays/modal';
import { dropAudio } from '../recording/files';
import { GENERIC_SCRIPT } from '../recording/live';
import { go, render, route } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { usesWhisper, whisperTranscribe } from './whisper';

/* ---------- Tải file ghi âm có sẵn ---------- */
let importTarget = null;
export function importFailText() { return `Không lưu được file vào ${isDesktop() ? 'Cú Nốt' : 'trình duyệt'}, có thể bộ nhớ đã đầy.`; }
export function pickAudioFile(noteId) {
  importTarget = noteId || null;
  let inp = $('#audio-import') as HTMLInputElement;
  if (!inp) { inp = Object.assign(document.createElement('input'), { type: 'file', id: 'audio-import', accept: 'audio/*,.m4a,.mp3,.wav,.webm,.ogg,.aac', hidden: true }); inp.dataset.action = 'audio-import'; document.body.appendChild(inp); }
  inp.value = ''; inp.click();
}
export async function importAudio(file) {
  if (!file) return;
  if (!/^audio\//.test(file.type) && !/\.(m4a|mp3|wav|webm|ogg|aac)$/i.test(file.name)) { toast('File này không phải file âm thanh. Hãy chọn .mp3, .m4a, .wav, .webm hoặc .ogg.', 'error', 4500); return; }
  if (file.size > 500 * 1024 * 1024) { toast('File lớn hơn 500 MB. Hãy cắt nhỏ rồi tải lên lại.', 'error', 4500); return; }
  const duration: number = await new Promise(res => { const a = new Audio(); const url = URL.createObjectURL(file); a.preload = 'metadata'; a.onloadedmetadata = () => { res(isFinite(a.duration) ? Math.round(a.duration) : 0); URL.revokeObjectURL(url); }; a.onerror = () => { res(0); URL.revokeObjectURL(url); }; a.src = url; });
  let n: any = importTarget ? noteById(importTarget) : null;
  const run = async () => {
    if (!n) { n = blankNote(file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'File tải lên'); state.notes.unshift(n); }
    dropAudio(n); const id = uid('a');
    try { await AudioDB.put(id, file); } catch (e) { toast(importFailText(), 'error', 4500); return; }
    n.audio = { id, mime: file.type || 'audio/mpeg', size: file.size, duration, createdAt: Date.now(), imported: true, name: file.name };
    const step = duration ? Math.max(4, Math.floor(duration / GENERIC_SCRIPT.length)) : 20;
    n.marks = []; n.duration = Math.max(1, Math.round(duration / 60));
    if (usesWhisper()) { n.transcript = []; n.tsource = 'whisper-pending'; } else { n.transcript = GENERIC_SCRIPT.map((l, i) => [l[0], l[1], i * step]); n.tsource = 'import'; }
    save(); firstRunStep('record', n.id);
    if (route().name === 'note' && route().arg.split('?')[0] === n.id) render(); else go('note/' + n.id);
    announceFirstRun();
    if (usesWhisper()) setTimeout(() => whisperTranscribe(n.id, { confirmed: true }), 300);
    else toast(`Đã tải lên “${esc(file.name)}”. Lời thoại hiện là mẫu. Bấm Tạo lời thoại để dùng whisper.cpp trên máy.`, 'success', 5000);
  };
  if (n && (n.audio || n.transcript.length)) confirmModal({ title: 'Thay bằng file tải lên?', text: `File ghi âm và lời thoại hiện có của “${esc(n.title)}” sẽ được thay bằng file “${esc(file.name)}”.`, okLabel: 'Thay file', onOk: run });
  else run();
}
