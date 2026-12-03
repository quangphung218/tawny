import { isDesktop } from '../config/platform';
import { $, esc } from '../core/dom';
import { state } from '../core/state';
import { toast } from '../core/toast';
import { AudioDB } from '../data/audio-db';
import { blankNote, noteById, uid } from '../data/query';
import { save } from '../data/save';
import { confirmModal } from '../overlays/modal';
import { dropAudio } from '../recording/files';
import { genericScript } from '../recording/live';
import { go, render, route } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { usesWhisper, whisperTranscribe } from './whisper';
import { t } from '../i18n';

/* ---------- Tải file ghi âm có sẵn ---------- */
let importTarget = null;
export function importFailText() { return isDesktop() ? t('transcript.import.failDesktop') : t('transcript.import.failWeb'); }
export function pickAudioFile(noteId) {
  importTarget = noteId || null;
  let inp = $('#audio-import') as HTMLInputElement;
  if (!inp) { inp = Object.assign(document.createElement('input'), { type: 'file', id: 'audio-import', accept: 'audio/*,.m4a,.mp3,.wav,.webm,.ogg,.aac', hidden: true }); inp.dataset.action = 'audio-import'; document.body.appendChild(inp); }
  inp.value = ''; inp.click();
}
export async function importAudio(file) {
  if (!file) return;
  if (!/^audio\//.test(file.type) && !/\.(m4a|mp3|wav|webm|ogg|aac)$/i.test(file.name)) { toast(t('transcript.import.notAudio'), 'error', 4500); return; }
  if (file.size > 500 * 1024 * 1024) { toast(t('transcript.import.tooBig'), 'error', 4500); return; }
  const duration: number = await new Promise(res => { const a = new Audio(); const url = URL.createObjectURL(file); a.preload = 'metadata'; a.onloadedmetadata = () => { res(isFinite(a.duration) ? Math.round(a.duration) : 0); URL.revokeObjectURL(url); }; a.onerror = () => { res(0); URL.revokeObjectURL(url); }; a.src = url; });
  let n: any = importTarget ? noteById(importTarget) : null;
  const run = async () => {
    if (!n) { n = blankNote(file.name.replace(/\.[^.]+$/, '').slice(0, 80) || t('transcript.import.defaultTitle')); state.notes.unshift(n); }
    dropAudio(n); const id = uid('a');
    try { await AudioDB.put(id, file); } catch (e) { toast(importFailText(), 'error', 4500); return; }
    n.audio = { id, mime: file.type || 'audio/mpeg', size: file.size, duration, createdAt: Date.now(), imported: true, name: file.name };
    const script = genericScript(); const step = duration ? Math.max(4, Math.floor(duration / script.length)) : 20;
    n.marks = []; n.duration = Math.max(1, Math.round(duration / 60));
    if (usesWhisper()) { n.transcript = []; n.tsource = 'whisper-pending'; } else { n.transcript = script.map((l, i) => [l[0], l[1], i * step]); n.tsource = 'import'; }
    save(); firstRunStep('record', n.id);
    if (route().name === 'note' && route().arg.split('?')[0] === n.id) render(); else go('note/' + n.id);
    announceFirstRun();
    if (usesWhisper()) setTimeout(() => whisperTranscribe(n.id, { confirmed: true }), 300);
    else toast(t('transcript.import.uploadedSample', { file: esc(file.name) }), 'success', 5000);
  };
  if (n && (n.audio || n.transcript.length)) confirmModal({ title: t('transcript.import.replaceTitle'), text: t('transcript.import.replaceText', { title: esc(n.title), file: esc(file.name) }), okLabel: t('transcript.import.replaceOk'), onOk: run });
  else run();
}
