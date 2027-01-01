import { isDesktop, noSystemAudio } from '../config/platform';
import { privCfg } from '../config/privacy';
import { recCfg } from '../config/recording';
import { $$, esc, setText } from '../core/dom';
import { fmtTimer } from '../core/format';
import { isTextField } from '../core/morph';
import { rec, state, ui } from '../core/state';
import { toast } from '../core/toast';
import { enhance } from '../ai/summary';
import { AudioDB } from '../data/audio-db';
import { addFromLast } from '../data/last-time';
import { allNotes } from '../data/trash';
import { lockTrackLang, mainLang, noteLang, setTrackLang, stampLang, trackLang, trackLangAuto } from '../data/meeting-lang';
import { save, saved as savedToDisk, saveResult, whenSaved } from '../data/save';
import { busySlots, hasRecording, recSaving, setLowSpace, setPartsUnsaved, setRecSaving, unsaved } from '../data/unsaved';
import { downloadBlob, slug } from '../core/files';
import { noteById, recPastCalendarEnd, uid } from '../data/query';
import { focusWith, syncInert, usingKeyboard } from '../overlays/focus';
import { confirmModal, openModal } from '../overlays/modal';
import { stay } from '../core/stay';
import { render } from '../router';
import { announceFirstRun, firstRunStep } from '../screens/first-run';
import { askPersist } from '../screens/settings';
import { micTestStop } from './sound-test';
import { resolveSpeech } from '../transcript/pack';
import { speechStart, speechStop } from '../transcript/speech';
import { drainQueue, queueEntry } from '../transcript/queue';
import { usesWhisper, whisperTranscribe } from '../transcript/whisper';
import { ensureLiveMic, getMic, listMics, micConstraints, micDevice, micErrKind, micPermState, micPlugged, needCheck, perm, stopStream } from './devices';
import { keepDraft, settleDraft } from './draft';
import { micProblemModal, permExplainModal } from './errors';
import { audioExt, dropGoneAudio, pickMime } from './files';
import type { LangSpan, Note, NoteAudio } from '../data/types';
import type { Track } from '../transcript/segmenter';
import { noteVoice } from './line-voice';
import { appendLine, dropLine, fixLine, newLines, scheduleLine } from './live';
import { finishLive, liveOn, startLiveTap, stopLiveTap } from './live-tap';
import { holdTranslate, startTranslateRec, syncTranslate, translateFixed, translateNew } from './live-translate';
import { type LiveResult, markLiveTail, mergeTurns, needsRedo } from '../transcript/live';
import { editedCount } from '../transcript/edit';
import { OTHER_NAME, OTHER_SPEAKER } from '../transcript/channels';
import { shouldDiarize } from '../transcript/diarize';
import { replaceContent } from '../transcript/voice-names';
import { autoProcess, procEnd, procStart } from '../processing';
import { bridge } from '../platform/bridge';
import { onWindowShown, windowHidden } from '../desktop/window-shown';
import { openSystemSound, stopSysAudio, sysAudioDrain, sysAudioHold, sysAudioLive, sysAudioNode, type SysAudioSession } from './sysaudio';
import { closeSysSheet, endAsk, freshSysPerm, sysPermState, sysProbe, sysSheet, sysSheetDue } from './sys-perm';
import { otherSilenceClose, otherSilencePause, otherSilenceStart, otherSilenceStep, OTHER_RMS } from './other-silence';
import type { OtherState } from './sources';
import { stage, stageStart, stageStopped } from './live-stage';
import { meetingAppOn } from '../detect';
import { comp, companionStopped, type StopReason } from '../detect/companion';
import { precheckModal } from './precheck';
import { frameLevel, MIC_WINDOW, micSilenceStart, micSilenceStep } from './mic-silence';
import { reviewModal } from './review';
import { checkRecovery } from './recovery';
import { discardHeld, holdStopped, ownNote, saveHeld } from './held';
import { t } from '../i18n';
import { dropTranslation } from '../transcript/translated';
import { scrubStorage } from '../data/compact';
import { autoShotRecStarted, autoShotRecStopped } from '../media/auto-shot';

/* =====================================================================
   GHI ÂM THẬT — MediaRecorder + IndexedDB + nhận dạng giọng nói của trình duyệt
   ===================================================================== */
export const media: Record<string, any> = { stream: null, recorder: null, chunks: [], ctx: null, analyser: null, raf: null, sr: null, srOn: false, mime: '' };

function askReplace(n, then) {
  // File ghi âm chưa lưu được còn trong bộ nhớ cũng là bản ghi của ghi chú này (#405)
  if (!hasRecording(n)) { then(); return; }
  const audio = n.audio || unsaved.files.get(n.id)?.audio;
  confirmModal({ title: audio ? t('recording.replace.overwriteTitle') : t('recording.replace.newTitle'), text: (audio ? t('recording.replace.overwriteText', { title: esc(n.title), duration: fmtTimer(audio.duration) }) : t('recording.replace.newText', { count: n.transcript.length })) + (editedCount(n) ? ' ' + t('transcript.edit.lostOnRecord', { count: editedCount(n) }) : ''), okLabel: t('recording.replace.ok'), onOk() { discardHeld(n.id); const dropOld = replaceContent(n, { audio: null, lines: [] }); n.tsource = null; n.duration = 0; save(); dropOld(); void scrubStorage(); then(); } });
}

/* ---------- Cấu hình ghi âm ---------- */
/** Lưu file lâu hơn chừng này thì giao diện báo đang lưu */
const SAVING_MS = 300;
export const QUALITY = {
  eco: { get label() { return t('recording.quality.eco'); }, bps: 32000, get hint() { return t('recording.quality.ecoHint'); }, get size() { return t('recording.quality.ecoSize'); } },
  standard: { get label() { return t('recording.quality.standard'); }, bps: 64000, get hint() { return t('recording.quality.standardHint'); }, get size() { return t('recording.quality.standardSize'); } },
  high: { get label() { return t('recording.quality.high'); }, bps: 128000, get hint() { return t('recording.quality.highHint'); }, get size() { return t('recording.quality.highSize'); } },
};

/* ---------- Đếm ngược ---------- */
function countdown(sec = 3) {
  return new Promise(resolve => {
    const root = document.createElement('div'); root.className = 'countdown'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', t('recording.countdown.label'));
    root.innerHTML = `<div class="cd-box"><span class="cd-num" aria-live="assertive">${sec}</span><span class="small">${t('recording.countdown.label')}</span><button class="btn btn-sm" type="button">${t('common.cancel')}</button></div>`;
    const was = document.activeElement as HTMLElement | null; const typing = was && (isTextField(was) || was.isContentEditable) ? was : null;
    document.body.appendChild(root); syncInert(); const btn = root.querySelector('button'); focusWith(btn, usingKeyboard()); // bấm Ghi bằng chuột: nút Huỷ có focus nhưng không vòng (#225)
    let left = sec; let done = false;
    const end = ok => { if (done) return; done = true; clearInterval(timer); document.removeEventListener('keydown', onKey, true); root.remove(); syncInert();
      // Đang gõ dở thì về đúng ô đó: focus rơi khỏi ô thì chữ gõ tiếp thành phím tắt (r dừng ghi). Ô nhãn, ô tên thư mục tự lưu rồi đóng khi mất focus: báo cho màn đang ghi
      stage.typing = false;
      if (typing?.isConnected) focusWith(typing, true); else if (typing) stage.typing = ok;
      resolve(ok); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); end(false); } };
    document.addEventListener('keydown', onKey, true); btn.addEventListener('click', () => end(false));
    const timer = setInterval(() => { left--; if (left <= 0) { end(true); return; } const num: any = root.querySelector('.cd-num'); num.textContent = left; num.classList.remove('is-pop'); void num.offsetWidth; num.classList.add('is-pop'); }, 1000);
  });
}

/* ---------- Bắt đầu ghi ---------- */
export async function recStart(noteId, opts: Record<string, any> = {}) {
  if (rec.active) { toast(t('recording.busyOther'), 'error'); return; }
  if (rec.starting) { toast(t('recording.preparing'), 'info', 2500); return; }
  const n = noteById(noteId); if (!n) return;
  // Hỏi ghi đè lúc này thì mất lời thoại của bản ghi đang được lưu
  if (recSaving(noteId)) { toast(t('recording.savingWait'), 'info', 4000); return; }
  if (!opts.confirmed) { askReplace(n, () => recStart(noteId, { ...opts, confirmed: true })); return; }
  if (opts.sample) { beginRec(n, 'sample'); return; }
  if (!window.isSecureContext) { micProblemModal('insecure', noteId); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { micProblemModal('unsupported', noteId); return; }
  // Từ đây tới beginRec có nhiều bước chờ (quyền, micro, âm thanh của máy, đếm ngược): chặn lần bắt đầu thứ hai chen vào
  rec.starting = true;
  try { await prepareRec(n, opts); } finally { rec.starting = false; settleDraft(); }
}
async function prepareRec(n, opts) {
  const noteId = n.id;
  // Lần dừng trước còn đang lưu file cuối: pending-* của nó chỉ được xoá sau khi lưu xong, đọc lúc này sẽ hỏi khôi phục nhầm
  await stopSettled();
  // Lần ghi thử và hộp hỏi quyền dùng chung phiên helper của cửa sổ này: nhả xong rồi mới ghi, không thì chúng dừng nhầm helper của bản ghi
  await Promise.all([micTestStop(), endAsk()]);
  // Còn bản ghi dang dở chưa xử lý (đóng hộp khôi phục bằng Esc): hỏi lại, ghi mới sẽ đè các mẩu pending-*
  // File của bản ghi trước còn trong bộ nhớ (#405): thử lưu ngay. Vẫn chưa được thì ghi tiếp, mẩu của nó ở chỗ riêng (slotPrefix)
  await saveHeld();
  // Bản ghi trước của chính ghi chú này vừa lưu xong trong lúc chờ: người dùng chưa trả lời hộp Ghi đè cho nó. Đồng ý Ghi đè thì bản cũ đã bị bỏ
  if (n.audio || unsaved.files.has(n.id)) { askReplace(n, () => recStart(noteId, { ...opts, confirmed: true })); return; }
  if (await checkRecovery(true)) return;
  const st = await micPermState();
  if (st === 'denied') { micProblemModal('denied', noteId); return; }
  if (st !== 'granted' && !opts.explained) { permExplainModal(noteId); return; }
  rec.requesting = true; if (st !== 'granted') toast(isDesktop() ? t('recording.permAskDesktop') : t('recording.permAskWeb'), 'info', 3000);
  let stream;
  try { stream = await getMic(); }
  catch (err) { rec.requesting = false; micPermState(); micProblemModal(micErrKind(err), noteId); return; }
  rec.requesting = false; perm.state = 'granted'; await listMics();
  /* Chưa có quyền âm thanh hệ thống (#284): một tờ xin quyền thay cho bước kiểm tra, mỗi ngày tối đa một lần */
  if (recCfg().source === 'mic-tab' && !opts.sheetDone) {
    await freshSysPerm();
    if (sysSheetDue()) { stopStream(stream); sysSheet(noteId, { fromCard: opts.fromCard }); return; }
  }
  /* Bước kiểm tra chỉ hiện lần đầu, hoặc khi micro, nguồn thu đã đổi so với lần ghi trước */
  if (recCfg().precheck && !opts.skipCheck && needCheck()) { precheckModal(n, stream); return; }
  stream = await ensureLiveMic(stream, !!opts.quick);
  rec.remind = recCfg().consentAsk && !opts.fromCard;
  await capture(n, stream, !!opts.micOnly, !!opts.quick);
}
/* Desktop không chia sẻ tab mà thu âm thanh của máy (electron/main.ts); bản web giữ chữ của prototype */
export function recStartedText(withDisplay: boolean, remind: boolean) {
  const base = t(withDisplay ? (isDesktop() ? 'recording.started.withSystem' : 'recording.started.withTab') : 'recording.started.plain');
  return remind ? `${base} ${t('recording.started.remind')}` : base;
}
export function sysAudioEndedText() { return isDesktop() ? t('recording.sysEndedDesktop') : t('recording.sysEndedWeb'); }
export function sysAudioMixFailText() { return isDesktop() ? t('recording.mixFailDesktop') : t('recording.mixFailWeb'); }
/** Chờ lần dừng ghi trước lưu xong (recStop). Quá 30 giây thì thôi chờ, để không khoá việc ghi mới mãi. */
export function stopSettled() {
  if (!media.stopping) return Promise.resolve();
  return Promise.race([media.stopping, new Promise(r => setTimeout(r, 30_000))]);
}
/** Bắt đầu thu từ luồng micro đã có (nút Bắt đầu của bước kiểm tra). Đang ghi hay đang chuẩn bị ghi thì trả micro, không thu. */
export async function startCapture(n, micStream) {
  if (rec.active || rec.starting) { stopStream(micStream); toast(t('recording.busyOther'), 'error'); return; }
  rec.starting = true;
  try { await capture(n, micStream); } finally { rec.starting = false; settleDraft(); }
}
/** quick: ghi ngay từ thẻ nổi (#288), cửa sổ chính có thể đang ẩn nên không đếm ngược */
async function capture(n, micStream, micOnly = false, quick = false) {
  closeSysSheet();
  const c = recCfg(); let disp: MediaStream | null = null; let sys: SysAudioSession | null = null; let recStream = micStream;
  // Nguồn cho lời thoại trực tiếp (#61): đồ thị trộn 2 kênh (micro, máy) hoặc chỉ micro
  let tapSrc: AudioNode | null = null; let tapStereo = false;
  // Micro bị ngắt trước khi bắt đầu ghi (đang mở âm thanh của máy, đang đếm ngược): micLost chỉ xử lý được bản ghi đang chạy (#361)
  const mics = micStream.getAudioTracks(); let micOff = mics.some(tr => tr.readyState === 'ended');
  mics.forEach(tr => { tr.onended = () => { micOff = true; }; }); media.micDev = micDevice(micStream); media.micTried = -1;
  media.speech = await resolveSpeech();
  const desktop = isDesktop(); const sysApi = desktop ? bridge()?.sysAudio : undefined;
  // Linux không thu được âm thanh của máy (config/platform.ts noSystemAudio): nguồn đã lưu từ máy khác thì chỉ ghi micro
  // other (#284): bản ghi có người khác không. Chọn Chỉ micro mà app họp đang dùng micro thì vẫn báo chỉ ghi giọng bạn
  let other: OtherState = c.source === 'mic-tab' || noSystemAudio() || meetingAppOn() ? 'off' : '';
  if (c.source === 'mic-tab' && !micOnly && !noSystemAudio() && (sysApi || navigator.mediaDevices.getDisplayMedia)) {
    if (!desktop) toast(t('recording.sysHintWeb'), 'info', 4500);
    // Vừa đổi sang nguồn này ở hộp kiểm tra: prepareRec chưa đọc quyền
    if (sysPermState() === 'checking' && !sysProbe.pending) await freshSysPerm();
    const s = await openSystemSound(sysApi, sysPermState() === 'prompt'); sys = s.sys; disp = s.disp;
    // Thiếu quyền: thanh ghi nói rõ và có nút Bật, không thêm toast
    if (s.miss === 'silent') toast(desktop ? t('recording.sysNone') : t('recording.tabNoAudio'), 'error', 5000);
    else if (s.miss === 'denied') toast(desktop ? t('recording.sysNone') : t('recording.tabNotChosen'), 'info', 4000);
  }
  if (c.countdown && !quick && !(await countdown(3))) { stopStream(micStream); stopStream(disp); stopSysAudio(sys); toast(t('recording.cancelled'), 'info', 1800); return; }
  // Ghi chú bị xoá (hay dữ liệu bị đặt lại) trong lúc chuẩn bị: không ghi vào object đã rời khỏi state
  if (noteById(n.id) !== n) { stopStream(micStream); stopStream(disp); stopSysAudio(sys); toast(t('recording.noteDeleted'), 'info', 3000); return; }
  // File nhập xong trong lúc chuẩn bị: người dùng chưa trả lời hộp Ghi đè cho nó. Đã đồng ý Ghi đè thì n.audio đã bị bỏ
  if (n.audio) { stopStream(micStream); stopStream(disp); stopSysAudio(sys); askReplace(n, () => recStart(n.id, { confirmed: true, micOnly, quick })); return; }
  let lost = false;
  try {
    // Context chạy ở tần số của helper để worklet không phải lấy mẫu lại; trình duyệt từ chối thì worklet tự nội suy
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    try { media.ctx = sys ? new AC({ sampleRate: sys.sampleRate }) : new AC(); } catch (e) { media.ctx = new AC(); }
    media.analyser = media.ctx.createAnalyser(); media.analyser.fftSize = 512;
    const micSrc = media.ctx.createMediaStreamSource(micStream); micSrc.connect(media.analyser); tapSrc = micSrc; media.micSrc = micSrc; media.merger = null;
    listenChannel('mic', micSrc);
    // Bị ngắt trước khi bắt đầu ghi (đang đếm ngược, tin nằm chờ ở port): bản ghi không có giọng người khác
    const ended = () => { if (rec.active) otherEnded(); else lost = true; };
    const other_ = sys ? await sysAudioNode(media.ctx, sys, ended) : disp ? media.ctx.createMediaStreamSource(new MediaStream(disp.getAudioTracks())) : null;
    if (other_) {
      other = disp || sysPermState() === 'on' ? 'on' : 'wait';
      // 2 kênh: kênh 0 là micro, kênh 1 là âm thanh của máy/tab. Analyser nghe cả hai để mức âm và phát hiện im lặng tính cả người bên kia
      const merger = media.merger = media.ctx.createChannelMerger(2); micSrc.connect(merger, 0, 0); other_.connect(merger, 0, 1); other_.connect(media.analyser);
      listenChannel('sys', other_);
      tapSrc = merger; tapStereo = true;
      const dest = media.ctx.createMediaStreamDestination(); dest.channelCount = 2; merger.connect(dest);
      recStream = dest.stream;
      if (disp) disp.getTracks().forEach(t => t.onended = ended);
    }
  } catch (e) {
    if (media.ctx) media.ctx.close().catch(() => {});
    dropAnalysers(); recStream = micStream; if (disp || sys) other = 'off';
    if (disp || sys) { stopStream(disp); disp = null; stopSysAudio(sys); sys = null; toast(sysAudioMixFailText(), 'error', 4000); }
    // Chỉ ghi micro: dựng lại analyser nghe micro để mức âm và phát hiện im lặng vẫn chạy. Lỗi nữa thì để null, recWatch bỏ qua phần đo tiếng
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      media.ctx = new AC(); media.analyser = media.ctx.createAnalyser(); media.analyser.fftSize = 512;
      const src = media.ctx.createMediaStreamSource(micStream); src.connect(media.analyser); listenChannel('mic', src);
      tapSrc = src; tapStereo = false;
    } catch (e2) {
      if (media.ctx) media.ctx.close().catch(() => {});
      dropAnalysers(); tapSrc = null;
    }
  }
  media.stream = micStream; media.display = disp; media.sys = sys; media.channels = disp || sys ? 'mic+system' : ''; media.mime = pickMime(); media.chunks = []; media.dirty = false;
  const opt: MediaRecorderOptions = { audioBitsPerSecond: QUALITY[c.quality].bps }; if (media.mime) opt.mimeType = media.mime;
  try { media.recorder = new MediaRecorder(recStream, opt); } catch (e) { media.recorder = new MediaRecorder(recStream); }
  media.mime = media.recorder.mimeType || media.mime || 'audio/webm';
  media.recorder.ondataavailable = e => { if (e.data && e.data.size) { media.chunks.push(e.data); media.dirty = true; } };
  // Lỗi encoder: MediaRecorder tự dừng, recStop lưu phần đã có
  media.recorder.onerror = () => { if (!rec.active || rec.mode !== 'real') return; recStop('recorder-error'); toast(t('recording.recorderError'), 'error', 6000); };
  // Lời thoại trực tiếp (#61, desktop + whisper.cpp): bắt đầu cùng lúc với recorder để mốc khớp file ghi.
  // Không tạo được thì ghi như cũ, phần sau dừng ghi chép cả file
  media.live = null;
  if (liveOn() && media.ctx && tapSrc) {
    const live = await startLiveTap(media.ctx, tapSrc, tapStereo, {
      // Ghi chú bị xoá (hay dữ liệu bị đặt lại) giữa chừng: không ghi vào object đã rời khỏi state
      onLine: (line, track, lang) => { if (noteById(n.id) === n) { noteVoice(line, track); appendLine(n, line); translateNew(n, line, track, lang); } },
      onBusy: holdTranslate,
      onDrop: line => { if (noteById(n.id) === n) dropLine(n, line); },
      onFix: (line, text, end) => { const was = line[1]; if (noteById(n.id) !== n || !fixLine(n, line, text, end)) return false; translateFixed(n, line, was); return true; },
      lang: (track, at) => (track ? trackLang(n, track, at) : noteLang(n)),
      auto: (track, at) => trackLangAuto(n, track, at),
      lock: (track, lang, from) => { if (noteById(n.id) === n) { lockTrackLang(n, track, lang, from); save(); } },
    });
    if (live && media.ctx) media.live = live;
  }
  if (lost) other = 'off';
  // Micro đã bị ngắt mà cũng không có người khác: không còn gì để ghi
  if (micOff && other !== 'on') { dropPrepared(); micProblemModal('nomic', n.id); return; }
  mics.forEach(tr => { tr.onended = micLost; }); media.micOff = micOff;
  sysAudioLive(sys);
  media.recorder.start(1000);
  media.lastVoice = Date.now(); rec.speaker = 'me';
  bridge()?.power?.onEvent(powerStop);
  media.other = other;
  levelLoop(); beginRec(n, 'real'); guardsOn(n);
  // Micro bị rút rồi cắm lại ngay trong lúc chuẩn bị
  if (micOff) void micRetry();
}
/** Trả mọi thứ capture() đã mở mà chưa ghi */
function dropPrepared() {
  stopLiveTap(media.live); media.live?.session.abort();
  stopStream(media.stream); stopStream(media.display); stopSysAudio(media.sys); media.ctx?.close().catch(() => {});
  Object.assign(media, { live: null, stream: null, display: null, sys: null, channels: '', recorder: null, chunks: [] }); dropAnalysers();
}
/** Đang ghi hai kênh và chép bằng whisper: mỗi track có ngôn ngữ riêng (#287) */
export const recHasTracks = (n: Note) => rec.active && rec.noteId === n.id && rec.mode === 'real' && media.channels === 'mic+system' && n.tsource === 'whisper-pending';
/** Đổi ngôn ngữ của một track trong lúc ghi, từ đầu câu đang nói. Không có lời thoại trực tiếp thì từ giây đang ghi, hay cả file nếu mới ghi. */
export function setRecLang(n: Note, track: Track, lang: LangSpan['lang']) {
  if (!recHasTracks(n)) return;
  const live = media.live; const from = live && live.session.ok ? live.session.turnStart(track) : rec.seconds < 30 ? 0 : rec.seconds;
  setTrackLang(n, track, lang, from); save();
  toast(t(track === 'me' ? 'editor.rec.langYouSet' : 'editor.rec.langOthersSet', { lang: t(`editor.lang.name.${lang}`) }), 'success', 2500);
}
/** Analyser chỉ nghe một kênh (analyser chung nghe cả hai): khung dài để phát hiện im lặng (#67, #285), khung ngắn cho thanh mức âm */
function listenChannel(ch: 'mic' | 'sys', src: AudioNode) {
  const an = (size: number) => { const a = media.ctx.createAnalyser(); a.fftSize = size; src.connect(a); return a; };
  media[`${ch}Analyser`] = an(MIC_WINDOW); media[`${ch}Level`] = an(512);
}
function dropAnalysers() { Object.assign(media, { ctx: null, analyser: null, micAnalyser: null, micLevel: null, sysAnalyser: null, sysLevel: null, micSrc: null, merger: null }); }
export function beginRec(n, mode) {
  keepDraft(n.id); stampLang(n); media.slot = freeSlot();
  // Lời thoại và file đã xoá từ trước nên không qua hộp Ghi đè: tên người nói của cuộc họp cũ cũng không áp cho bản ghi mới
  if (!n.audio && !n.transcript.length) replaceContent(n, { audio: null, lines: [] });
  // Phần còn chờ của bản ghi cũ (#330) không áp cho bản ghi mới: khoảng đã xoá, lượt chép lại và lựa chọn xoá file sau đó
  newLines(n); stageStart(n.id); delete n.tGone; delete n.trackLang; delete n.whisperQueue; dropTranslation(n);
  // other: có thu người khác không (recording/sources.ts); otherWarn: đang nhắc kênh người khác im lặng (#285)
  // micGone (#361): micro đã bị ngắt, chỉ còn ghi người khác. warn: thông báo đang mở; closed: người dùng đã đóng
  Object.assign(rec, { noteId: n.id, active: true, paused: false, seconds: 0, lineIdx: 0, mode, speaker: 'me', micWarn: '', other: mode === 'real' ? media.other || '' : '', otherWarn: false, micGone: mode === 'real' && media.micOff ? 'warn' : '' }); media.micOff = false; media.micSilence = micSilenceStart(); media.otherSilence = otherSilenceStart();
  rec.timer = setInterval(() => { if (rec.paused) return; rec.seconds++; $$('[data-rec-timer]').forEach(el => setText(el, fmtTimer(rec.seconds))); hearTick(); micTick(); otherTick(); recWatch(); }, 1000);
  fromLast(n);
  const sp = mode === 'real' ? media.speech : 'sample';
  n.tsource = sp === 'local' ? 'browser-local' : sp === 'cloud' ? 'browser' : (mode === 'real' ? (usesWhisper() ? 'whisper-pending' : 'model-sample') : 'sample'); save();
  if (sp === 'local' || sp === 'cloud') { if (!rec.micGone) speechStart(n, sp === 'local'); } else if (n.tsource !== 'whisper-pending') scheduleLine();
  toast(mode === 'real' ? recStartedText(rec.other === 'on' && !rec.micGone, rec.remind) : t('recording.sampleRunning'), 'info', rec.remind ? 5000 : 3200);
  rec.remind = false;
  startTranslateRec();
  render();
  if (mode === 'real') autoShotRecStarted(n.id);
}

/** Việc còn mở của buổi trước (#276): nối vào ghi chú tay một lần. Ô ghi chú đang mở nhận đúng phần nối, con trỏ và chữ đang gõ giữ nguyên. */
function fromLast(n) {
  const add = addFromLast(n); if (!add) return;
  const area = document.querySelector<HTMLTextAreaElement>(`#notes-area[data-note="${CSS.escape(n.id)}"]`); if (!area) return;
  if (area.value + add === n.raw) area.setRangeText(add, area.value.length, area.value.length, 'preserve'); else area.value = n.raw;
}

/* ---------- Bảo vệ trong lúc ghi ---------- */
/** Bản 0.3.4 trở về trước để thông tin bản ghi dở ở khoá localStorage này; giờ chỉ còn đọc (recovery.ts) và xoá */
export const PENDING_KEY = 'tawny-pending-rec';
/** Thông tin để ghép các mẩu, ghi cùng transaction với từng mẩu (#303): tắt ngang lúc nào thì số mẩu và secs cũng khớp nhau. */
export const PENDING_META = 'pending-meta';
/** Chỗ để mẩu của một bản ghi (#405). Bản ghi trước chưa lưu được thì mẩu của nó phải còn nguyên, nên bản ghi sau dùng chỗ khác:
    `pending-…`, `pending1-…`, `pending2-…`. Chỗ 0 giữ tên khoá của các bản Tawny trước. */
export const slotPrefix = (slot = 0) => `pending${slot || ''}-`;
export const pendingMeta = (slot = 0) => `${slotPrefix(slot)}meta`;
function freeSlot() { const used = busySlots(); let slot = 0; while (used.includes(slot)) slot++; return slot; }
/** secs[i]: số giây đã ghi tính tới hết mẩu i */
export interface PendingMeta { noteId: string; title: string; mime: string; channels: string; micOnly: boolean; secs: number[]; at: number }
/** Khoá IndexedDB của mẩu thứ i trong bản ghi dở. Mẩu 0 chứa header webm nên khôi phục phải ghép từ mẩu 0. */
export const pendingPart = (i: number, slot = 0) => slotPrefix(slot) + i;
/** Còn ít hơn chừng này thì cảnh báo (#405): đủ cho ba giờ ghi ở mức cao, gồm cả các mẩu lẫn file cuối */
export const LOW_BYTES = 500e6;
const SPACE_MS = 15_000;
async function checkSpace() {
  const free = await bridge()?.diskFree?.().catch(() => null);
  setLowSpace(rec.active && rec.mode === 'real' && typeof free === 'number' && free < LOW_BYTES);
}
async function wakeOn() { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') media.wake = await navigator.wakeLock.request('screen'); } catch (e) { media.wake = null; } }
function guardsOn(n) {
  wakeOn();
  clearInterval(media.persist); clearInterval(media.space);
  void checkSpace(); media.space = setInterval(() => void checkSpace(), SPACE_MS);
  // Mỗi lần chỉ lưu các chunk mới kể từ lần trước; lưu lỗi thì giữ nguyên để lần sau lưu lại đúng mẩu đó
  const slot = media.slot; let secs: number[] = []; let saved = 0; let busy = false;
  media.persistNow = (at = rec.seconds, micOnly = rec.other === 'off' || rec.other === 'wait') => {
    if (busy || !media.dirty || media.chunks.length <= saved) return; media.dirty = false; busy = true;
    const end = media.chunks.length; const next = [...secs, at];
    const meta: PendingMeta = { noteId: n.id, title: n.title, mime: media.mime, channels: media.channels, micOnly, secs: next, at: Date.now() };
    // recStop chờ lần lưu này xong rồi mới xoá pending-*, để không còn mẩu nào ghi sau khi đã xoá
    return media.persistJob = AudioDB.putAll([[pendingPart(secs.length, slot), new Blob(media.chunks.slice(saved, end), { type: media.mime })], [pendingMeta(slot), meta]])
      .then(() => { secs = next; saved = end; setPartsUnsaved(false); }).catch(() => { media.dirty = true; setPartsUnsaved(true); }).finally(() => { busy = false; });
  };
  media.persist = setInterval(() => media.persistNow(), 5000);
}
/** Ngừng lưu mẩu và nhả wake lock; pending-* còn nguyên để khôi phục được tới khi file cuối đã lưu */
function guardsPause() {
  clearInterval(media.persist); media.persist = null; clearInterval(media.space); media.space = null; setLowSpace(false);
  if (media.wake) { media.wake.release().catch(() => {}); media.wake = null; }
}
function guardsOff() { guardsPause(); clearPending(media.slot); }
/** Xoá mẩu khi ghi chú đã ở trên đĩa. Chưa được thì mẩu ở lại tới lần lưu sau, và chỗ đó chưa ai được dùng (#405) */
export async function clearWhenSaved(slot: number) {
  if (await savedToDisk()) { await clearPending(slot); return; }
  unsaved.slots.add(slot); whenSaved(() => { unsaved.slots.delete(slot); void clearPending(slot); });
}
/** Xoá mẩu của một chỗ, không đụng mẩu của bản ghi khác. Trả false khi kho không xoá được */
export async function clearPending(slot = 0): Promise<boolean> {
  if (!slot) localStorage.removeItem(PENDING_KEY);
  return Promise.all([...(slot ? [] : [AudioDB.del('pending')]), AudioDB.delPrefix(slotPrefix(slot))]).then(() => true, () => false);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && rec.active && rec.mode === 'real') wakeOn(); });
window.addEventListener('beforeunload', e => { if ((rec.active && rec.mode === 'real') || recSaving()) { e.preventDefault(); e.returnValue = ''; } });
function recWatch() {
  if (rec.mode !== 'real') return; const c = recCfg();
  if (c.maxMin && rec.seconds >= c.maxMin * 60) { toast(t('recording.maxReached', { hours: c.maxMin / 60 }), 'info', 6000); recStop('max-length'); return; }
  // Không có analyser thì không đo được tiếng: không coi là im lặng
  if (!media.analyser) return;
  const quiet = Date.now() - media.lastVoice;
  if (c.silenceMin && quiet > c.silenceMin * 60000) { recStop('silence'); toast(t('recording.silenceStop', { min: c.silenceMin }), 'info', 6000); return; }
  // Ghi chú gắn lịch: quá giờ kết thúc 5 phút mà 2 phút gần nhất không có tiếng
  const n = noteById(rec.noteId);
  if (n && quiet > 120000 && recPastCalendarEnd(n, rec.seconds)) { recStop('calendar'); toast(t('recording.calendarStop'), 'info', 6000); }
}
/* Máy ngủ hay vừa thức dậy (electron/main.ts gửi qua powerMonitor): dừng và lưu phần đã ghi */
function powerStop() {
  if (!rec.active || rec.mode !== 'real') return;
  recStop('sleep'); toast(t('recording.sleepStop'), 'info', 6000);
}
/** Micro đang ghi bị ngắt. Đang thu người khác thì ghi tiếp họ (#361): recorder và đồ thị giữ nguyên, kênh micro thành im lặng nên mốc giờ
    không đổi. Không thu được ai khác (kể cả kênh máy chưa có tiếng nào) thì dừng và lưu như GA-20. */
export function micLost() {
  if (!rec.active || rec.mode !== 'real' || rec.micGone) return;
  // Kênh máy có thể vừa có tiếng mà chưa tới lần đo của giây này
  if (rec.other === 'wait') otherTick();
  if (rec.other !== 'on') { stopLost('mic'); return; }
  rec.micGone = 'warn'; rec.micWarn = ''; if (media.srOn) speechStop();
  render(); void micRetry();
}
/** both: mất micro rồi mất nốt âm thanh của người khác */
function stopLost(lost: 'mic' | 'both') {
  const time = fmtTimer(rec.seconds); recStop(lost === 'both' ? 'both-lost' : 'mic-lost', { silentReview: true });
  openModal({ title: t(lost === 'both' ? 'recording.micLost.bothTitle' : 'recording.micLost.title'), body: t(lost === 'both' ? 'recording.micLost.bothBody' : 'recording.micLost.body', { time }), foot: `<button class="btn btn-primary" data-action="close-modal">${t('recording.gotIt')}</button>` });
}
/** Đóng thông báo mất micro; nhãn "Chỉ ghi giọng người khác" còn tới khi micro ghi lại được */
export function micGoneClose() { if (rec.micGone !== 'warn') return; rec.micGone = 'closed'; render(); }
/** Số lần danh sách thiết bị đổi: đổi trong lúc đang mở lại micro thì thử lại */
let micSeq = 0;
/** Danh sách thiết bị vừa đổi (detect/index.ts, sau listMics) */
export function micBack() { micSeq++; return micRejoin(); }
/** Luồng có thể kết thúc mà thiết bị vẫn còn (hệ thống đặt lại âm thanh), và không có devicechange nào báo. Thử mở lại một lần;
    micro mở được rồi lại ngắt thì chờ lần đổi thiết bị sau, không lặp. */
async function micRetry() { if (media.micTried === micSeq) return; media.micTried = micSeq; await listMics(); await micRejoin(); }
/** Đúng micro cũ đã cắm lại thì ghi tiếp vào kênh micro và ẩn thông báo. Không mở được thì giữ thông báo, chờ lần đổi thiết bị sau.
    Không bao giờ chuyển sang micro khác. */
async function micRejoin() {
  const ctx = media.ctx; const dev: MediaDeviceInfo | null = media.micDev;
  // Mỗi bản ghi có một AudioContext riêng: khác context là bản ghi khác
  const here = () => rec.active && !!rec.micGone && media.ctx === ctx;
  if (!ctx || !dev || !here() || media.micJoin === ctx) return;
  media.micJoin = ctx;
  try { let seq: number; do { seq = micSeq; if (await openLostMic(dev, here)) return; } while (seq !== micSeq && here()); } finally { if (media.micJoin === ctx) media.micJoin = null; }
}
async function openLostMic(dev: MediaDeviceInfo, here: () => boolean): Promise<boolean> {
  if (!micPlugged(dev)) return false;
  let s: MediaStream;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: { ...micConstraints().audio, deviceId: { exact: dev.deviceId } } }); } catch (e) { return false; }
  // Đã dừng ghi, hay micro lại bị rút, trong lúc chờ mở
  if (!here() || s.getAudioTracks().every(tr => tr.readyState === 'ended')) { stopStream(s); return false; }
  try {
    const src = media.ctx.createMediaStreamSource(s);
    for (const an of [media.analyser, media.micAnalyser, media.micLevel]) if (an) src.connect(an);
    src.connect(media.merger, 0, 0);
    try { media.micSrc?.disconnect(); } catch (e) { /* đã tháo */ }
    media.micSrc = src;
  } catch (e) { stopStream(s); return false; }
  stopStream(media.stream); media.stream = s; s.getAudioTracks().forEach(tr => { tr.onended = micLost; });
  rec.micGone = ''; media.micSilence = micSilenceStart();
  const n = noteById(rec.noteId); if (n && !rec.paused && /^browser/.test(n.tsource || '')) speechStart(n, n.tsource === 'browser-local');
  render();
  return true;
}

/* ---------- Trong lúc ghi: mức âm ---------- */
/** Mức âm hiện tại (0..1) của một analyser, mặc định là analyser nghe cả hai kênh; chưa có analyser thì 0 */
function readLevel(an = media.analyser) {
  if (!an) return 0;
  const buf = new Uint8Array(an.fftSize); an.getByteTimeDomainData(buf);
  let sum = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
  return Math.min(1, Math.sqrt(sum / buf.length) * 4);
}
/** Mức to nhất trong khoảng 125 ms vừa qua, chia khúc 512 mẫu như readLevel. Đo 8 lần mỗi giây mà mỗi lần chỉ nghe 10 ms thì sót tiếng. */
const PEAK_BUF = new Uint8Array(MIC_WINDOW);
function peakLevel(an: AnalyserNode | null): number {
  if (!an) return 0;
  an.getByteTimeDomainData(PEAK_BUF);
  let peak = 0; const from = Math.max(0, an.fftSize - Math.ceil((media.ctx?.sampleRate || 48000) / 8));
  for (let a = from; a < an.fftSize; a += 512) {
    let sum = 0; const b = Math.min(a + 512, an.fftSize);
    for (let i = a; i < b; i++) { const v = (PEAK_BUF[i] - 128) / 128; sum += v * v; }
    peak = Math.max(peak, sum / (b - a));
  }
  return Math.min(1, Math.sqrt(peak) * 4);
}
/** Mức âm hai kênh cho cửa sổ nổi (detect/companion.ts), đo được cả khi cửa sổ chính ẩn */
export function recLevels(): { mic: number; sys: number } {
  return rec.paused ? { mic: 0, sys: 0 } : { mic: peakLevel(media.micAnalyser || null), sys: peakLevel(media.sysAnalyser || null) };
}
/* Đo tiếng mỗi giây trong rec.timer, kể cả khi cửa sổ ẩn: lúc đó levelLoop đã dừng (meterVisible), chỉ còn hearTick cập nhật lastVoice */
function hearTick() { if (readLevel() > 0.08) media.lastVoice = Date.now(); }
/** Micro gửi im lặng (#67): đo khung mới nhất của analyser chỉ nghe micro. Không đo được (ghi mẫu, không có analyser,
    context không chạy) thì không báo và đếm lại từ đầu, như ensureLiveMic coi micro là ổn khi không đo được. */
export function micTick(now = Date.now()) {
  const an = media.micAnalyser;
  // Micro đã bị ngắt (#361): thông báo mất micro đã nói rồi, không báo thêm micro im lặng
  if (rec.micGone || rec.mode !== 'real' || !an || !media.ctx || media.ctx.state !== 'running') { media.micSilence = micSilenceStart(); setMicWarn(''); return; }
  if (!media.micSilence) media.micSilence = micSilenceStart();
  const l = frameLevel(an);
  setMicWarn(micSilenceStep(media.micSilence, l.peak, l.rms, now));
}
/** Kênh người khác (#284, #285): tiếng đầu tiên chứng tỏ macOS đã cho phép; im lặng quá 1 phút thì nhắc. Không đo được thì bỏ qua. */
export function otherTick(now = Date.now()) {
  const an = media.sysAnalyser;
  if (rec.mode !== 'real' || !an || !media.ctx || media.ctx.state !== 'running' || (rec.other !== 'on' && rec.other !== 'wait')) return;
  const { rms } = frameLevel(an);
  if (rec.other === 'wait') { if (rms < OTHER_RMS) return; rec.other = 'on'; render(); }
  setOtherWarn(otherSilenceStep(media.otherSilence ||= otherSilenceStart(), rms, now));
}
function setOtherWarn(on: boolean) { if (!!rec.otherWarn === on) return; rec.otherWarn = on; render(); }
/** Đóng dòng nhắc: không hiện lại trong bản ghi này */
export function otherWarnClose() { if (media.otherSilence) otherSilenceClose(media.otherSilence); setOtherWarn(false); }
/** Helper dừng hay tab thôi chia sẻ giữa chừng: ghi tiếp micro, thanh ghi giữ "Chỉ ghi giọng bạn" tới hết bản ghi. Phần đã ghi còn nguyên. */
function otherEnded() {
  if (rec.other !== 'on' && rec.other !== 'wait') return;
  if (rec.micGone) { stopLost('both'); return; }
  rec.other = rec.other === 'wait' ? 'off' : 'ended'; rec.otherEndedAt = rec.seconds; rec.otherWarn = false;
  toast(sysAudioEndedText(), 'info', 4000); render();
}
function setMicWarn(w: string) { if ((rec.micWarn || '') === w) return; rec.micWarn = w; render(); }
function stopLevels() { cancelAnimationFrame(media.raf); media.raf = null; clearTimeout(media.slow); media.slow = null; }
function levelLoop() {
  stopLevels();
  // Bản desktop đặt backgroundThrottling: false nên rAF vẫn chạy 60 khung/giây khi cửa sổ ẩn: không vẽ thanh mức âm không ai thấy (#140)
  if (!media.analyser || windowHidden()) return;
  const tick = () => {
    // Không có thanh mức âm nào trên trang (màn đang ghi #329 vẽ sóng bằng live-stage.ts): dừng, meterSync chạy lại khi có
    const meters = $$('.lvl'); if (!meters.length) { stopLevels(); return; }
    const mix = rec.paused ? 0 : readLevel();
    if (mix > 0.08) media.lastVoice = Date.now();
    const by = { mic: rec.paused ? 0 : readLevel(media.micLevel), sys: rec.paused ? 0 : readLevel(media.sysLevel) };
    meters.forEach(m => { const bars: any = m.children; const lvl = by[m.dataset.ch] ?? mix; for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${Math.max(0.15, Math.min(1, lvl * [0.6, 0.9, 1, 0.85, 0.65][i % 5] + 0.12))})`; });
    // Cửa sổ chính không ở trước: 8 lần mỗi giây là đủ, không vẽ theo nhịp màn hình suốt cuộc họp (#328)
    if (comp.front) media.raf = requestAnimationFrame(tick); else media.slow = setTimeout(tick, 125);
  };
  tick();
}
/** Cửa sổ ẩn thì dừng vẽ thanh mức âm; hiện lại trong lúc đang ghi thật thì vẽ tiếp (#140). Im lặng vẫn đo trong rec.timer. */
export function meterVisible(on: boolean) {
  if (!on) { stopLevels(); return; }
  if (rec.active && rec.mode === 'real') levelLoop();
}
onWindowShown(meterVisible);
/** Sau mỗi lần vẽ (router): thanh nổi ở màn khác vừa hiện thì vẽ mức âm */
export function meterSync() { if (rec.active && rec.mode === 'real' && !media.raf && !media.slow && document.querySelector('.lvl')) levelLoop(); }
export function recTogglePause() {
  rec.paused = !rec.paused; if (rec.paused) sysAudioHold(media.sys);
  if (media.recorder && media.recorder.state !== 'inactive') { try { rec.paused ? media.recorder.pause() : media.recorder.resume(); } catch (e) { /* không hỗ trợ tạm dừng */ } }
  // Recorder ghi lại rồi worklet mới phát phần giữ từ trước lúc tạm dừng
  if (!rec.paused) sysAudioLive(media.sys);
  const n = noteById(rec.noteId);
  // Tạm dừng: ẩn cảnh báo micro im lặng, tiếp tục thì đếm lại từ 0
  media.micSilence = micSilenceStart(); rec.micWarn = ''; if (media.otherSilence) otherSilencePause(media.otherSilence);
  if (media.live) { if (rec.paused) { media.live.sound?.end(); media.live.session.pause(); } else media.live.session.resume(); }
  if (rec.paused) { speechStop(); clearTimeout(rec.lineTimer); }
  else { media.lastVoice = Date.now(); if (n && /^browser/.test(n.tsource)) { if (!rec.micGone) speechStart(n, n.tsource === 'browser-local'); } else if (!n || n.tsource !== 'whisper-pending') scheduleLine(); }
  toast(rec.paused ? t('recording.paused') : t('recording.resumed'), 'info', 1800); render();
}

/* ---------- Lời thoại trực tiếp sau khi dừng (#61) ----------
   Chép xong mà không lỗi và có ít nhất một dòng: lời thoại đã xong, không chạy lại cả file. Cần tách người nói thì để bước đó
   (whisper.ts postLive, gọi từ autoProcess hay Xem lại) gộp dòng sau khi tách; không thì gộp ngay. Xong thì bỏ cờ chờ của recStop (#358).
   Có đoạn do model nhanh chép (r.redo, #330): lời thoại này dùng được ngay, whisperQueue.redo nhớ rằng còn chép lại cả file bằng
   model đang chọn (chưa gộp dòng, để chỗ người dùng sửa giữ đúng từng dòng). File ghi âm không lưu được (hasFile sai) thì bỏ bước đó.
   Lỗi giữa chừng hay không ra dòng nào: giữ whisper-pending và cờ chờ, phần sau dừng ghi chạy cả file như trước (thay các dòng đã có). */
export async function liveDone(n, tail: Promise<LiveResult>, hasFile = true) {
  const t0 = Date.now();
  procStart(n, t('transcript.whisper.stage'), t('transcript.live.tail'));
  let r: LiveResult = { ok: false, lines: 0 };
  try { r = await tail; } catch (e) { /* coi như lỗi */ }
  procEnd(); markLiveTail(n.id, false);
  if (noteById(n.id) !== n) return;
  if (r.ok && r.lines && n.transcript.length && n.tsource === 'whisper-pending') {
    const redo = !!r.redo && hasFile && !!n.audio;
    if (redo) n.whisperQueue = { ...n.whisperQueue, redo: n.audio.id, at: Date.now() }; else { delete n.whisperQueue; delete n.tGone; }
    n.tsource = 'whisper-local'; n.attendees = [...new Set(['me', ...n.attendees])];
    n.whisper = { at: Date.now(), model: '', seconds: Math.round((Date.now() - t0) / 1000), lang: mainLang(n), live: true };
    const post = redo || shouldDiarize(n); if (post) n.whisper.post = true;
    replaceContent(n, { lines: post ? n.transcript : mergeTurns(n.transcript) });
    // Sau replaceContent: chỗ đó bỏ tên của file cũ
    if (n.transcript.some(l => l[0] === OTHER_SPEAKER)) { n.speakers = n.speakers || {}; if (!n.speakers[OTHER_SPEAKER]) n.speakers[OTHER_SPEAKER] = OTHER_NAME; }
  }
  saveResult(); render();
}

/* ---------- Dừng ghi và lưu ----------
   reason (#366): cửa sổ nổi nói lý do của mọi lần app tự dừng (detect/companion.ts).
   toTrash (#316): ghi chú sắp vào thùng rác. Lưu file ghi âm như thường, nhưng không chép nốt, không tóm tắt, không mở Xem lại. */
export function recStop(reason: StopReason, opts: { silentReview?: boolean; discard?: boolean; toTrash?: boolean } = {}) {
  const n = noteById(rec.noteId); const seconds = rec.seconds; const mode = rec.mode; const slot = media.slot;
  const micOnly = rec.other === 'off' || rec.other === 'wait'; const paused = rec.paused; const recorder: MediaRecorder | null = mode === 'real' ? media.recorder : null;
  // Tiếng của người khác tới trễ, chưa vào file: chờ worklet phát nốt rồi mới dừng recorder. Máy sắp ngủ thì lưu ngay
  const wait = !!media.sys?.late && !opts.discard && reason !== 'sleep' && !!recorder && recorder.state !== 'inactive' && media.ctx?.state === 'running';
  // Mẩu lưu tạm phải theo kịp lúc bấm dừng, sau lần lưu đang dở nếu có
  if (wait) media.persistJob = Promise.resolve(media.persistJob).then(() => media.persistNow(seconds, micOnly));
  autoShotRecStopped(); if (reason === 'user' && !opts.discard && !opts.toTrash) stageStopped();
  clearInterval(rec.timer); clearTimeout(rec.lineTimer); speechStop(); stopLevels();
  Object.assign(rec, { active: false, paused: false, noteId: null, seconds: 0, lineIdx: 0, mode: null, micWarn: '', other: '', otherWarn: false, micGone: '' });
  companionStopped(mode === 'real' && !opts.discard && !opts.toTrash ? n : null, reason);
  // Sau companionStopped: huỷ câu đang dịch làm cửa sổ nổi vẽ lại, lúc đó nó phải biết đã sang bước viết biên bản
  syncTranslate();
  const was = stay();
  const next = () => {
    // Đã bị xoá trong lúc lưu: bản ghi nằm trong ghi chú ở thùng rác, không mở gì
    if (n && noteById(n.id) !== n) return;
    // Đã Hoàn tác trước khi file lưu xong: không còn ai gọi hàng chờ cho ghi chú này
    if (opts.toTrash) { void drainQueue(); return; }
    if (n && mode === 'real' && n.audio) {
      // Chép lại cả file bằng model đang chọn (#330), kể cả khi không mở Xem lại hay người dùng đóng nó mà không lưu
      // Lời thoại trực tiếp chưa đủ thì hàng chờ chép, với lựa chọn đã lưu trong whisperQueue (#358)
      const again = () => { if (noteById(n.id) !== n) return; if (needsRedo(n)) void whisperTranscribe(n.id, { confirmed: true, bg: true }); else void drainQueue(); };
      if (opts.silentReview) again(); else if (state.settings.autoEnhance) autoProcess(n); else if (!was.busy()) reviewModal(n, again);
      // Lưu xong sau vài giây, người dùng đang gõ hay đang mở hộp khác: chờ họ xong, không lấy focus giữa chừng
      else {
        // Hàng chờ chưa được chép ghi chú này, như lúc hộp đang mở (review.ts)
        const hold = { id: n.id, saved: false }; ui.reviewing ||= hold;
        void was.free().then(() => { if (ui.reviewing === hold) ui.reviewing = null; if (noteById(n.id) !== n) return; if (rec.active || rec.starting) again(); else reviewModal(n, again); });
      }
      return;
    }
    if (n && (n.raw.trim() || n.transcript.length) && state.settings.autoEnhance) enhance(n.id, { auto: true });
    else if (mode !== 'real') toast(t('recording.stopped'), 'info');
  };
  // Lời thoại trực tiếp: tháo worklet ngay, chép nốt đoạn cuối song song với lúc lưu file
  const live = media.live; media.live = null; const keepLive = live && n && !opts.discard && !opts.toTrash;
  let extra = 0; let drained: Promise<void> | null = null;
  if (wait) {
    // Nhả micro trước, recorder đang tạm dừng mới ghi tiếp: từ đây chỉ phần chờ vào file
    const from = performance.now(); clearInterval(media.persist); stopStream(media.stream);
    if (paused) { recorder!.resume(); if (keepLive) live.session.resume(); }
    drained = sysAudioDrain(media.sys).then(() => { extra = (performance.now() - from) / 1000; });
  }
  if (!drained || !keepLive) stopLiveTap(live);
  const tail = !keepLive ? null : drained ? drained.then(() => { stopLiveTap(live); return finishLive(live); }) : finishLive(live);
  if (live && !tail) live.session.abort();
  if (tail && n) markLiveTail(n.id, true);
  // File cuối không lưu được: các mẩu pending-* là bản duy nhất trong app, giữ lại để lần sau hỏi khôi phục
  let fileLost = false;
  const finish = () => {
    if (n) { n.duration = (n.duration || 0) + Math.max(1, Math.round(seconds / 60)); saveResult(); }
    // Ngay sau khi ghi chú (n.audio) đã lưu: bản ghi dở không còn cần, xoá trước khi xử lý nền (giải mã cho whisper) bắt đầu.
    // Lưu hỏng (#160): giữ bản ghi dở, lần mở sau hỏi khôi phục, vì ghi chú trong bộ nhớ chưa có n.audio trên đĩa
    // Bản desktop: chờ ghi chú tới file trên đĩa; lần ghi mới chờ bước này (saveStopped await) nên không xoá nhầm mẩu của lần sau
    // Ghi mẫu không có mẩu nào: mẩu trên đĩa là của bản ghi dở chưa khôi phục
    const cleared = fileLost || mode !== 'real' ? Promise.resolve() : clearWhenSaved(slot);
    if (n && (n.audio || n.transcript.length)) firstRunStep('record', n.id);
    render();
    // Chờ chép xong đoạn cuối rồi mới tóm tắt hay mở Xem lại; media.stopping không chờ phần này (khôi phục bản ghi dở chỉ
    // dựa vào file đã lưu và pending-* đã xoá ở trên)
    if (tail && n) liveDone(n, tail, !fileLost).then(next); else next();
    // Xử lý nền (procStart) đã ghép câu tiến độ vào câu của nó; còn lại thì đọc riêng
    announceFirstRun();
    return cleared;
  };
  if (recorder) {
    // Lần ghi mới chờ lần dừng này lưu xong (stopSettled)
    let settle!: () => void;
    const stopping = media.stopping = new Promise<void>(r => { settle = r; }); setRecSaving(opts.discard ? '' : n?.id || '');
    const savingDone = () => { if (media.stopping === stopping) setRecSaving(''); };
    const saveStopped = async () => {
      const blob = new Blob(media.chunks, { type: media.mime });
      stopStream(media.stream); stopStream(media.display); stopSysAudio(media.sys);
      if (media.ctx) { media.ctx.close().catch(() => {}); }
      // Không xoá pending-* ở đây: renderer crash trong lúc lưu file cuối (vài chục MB) thì đó là phần duy nhất còn lại.
      // finish() xoá ngay sau khi ghi chú trỏ tới file mới đã lưu
      guardsPause();
      const channels = media.channels;
      Object.assign(media, { stream: null, display: null, sys: null, channels: '', recorder: null, chunks: [], micSilence: null, otherSilence: null, other: '', micDev: null }); dropAnalysers();
      // Xoá toàn bộ dữ liệu: onstop chạy sau AudioDB.clear(), lưu lúc này sẽ để lại file không thuộc ghi chú nào
      if (opts.discard) { setPartsUnsaved(false); clearPending(slot); if (tail) live.session.abort(); return; }
      // Lần lưu mẩu đang dở phải xong trước, không thì nó ghi một mẩu sau khi finish() đã xoá
      await media.persistJob;
      // Ghi chú bị xoá hẳn (Xoá ngay) trong lúc đang lưu: không để lại file không thuộc ghi chú nào
      const gone = () => !!n && !allNotes().includes(n);
      if (n && blob.size) {
        const id = uid('a'); const audio: NoteAudio = { id, mime: blob.type || 'audio/webm', size: blob.size, duration: Math.round(seconds + extra), createdAt: Date.now(), ...(channels ? { channels } : {}), ...(micOnly ? { micOnly: true as const } : {}) };
        try { await AudioDB.putDurable(id, blob);
          // Ghi chú đã nhận file khác (nhập xong trong lúc chuẩn bị ghi): bản ghi sang ghi chú riêng, không thay file đó
          const to = n.audio ? ownNote(n.title) : n; replaceContent(to, { audio });
          // Cùng lần lưu với n.audio (finish): app tắt lúc nào sau đó thì lần mở sau cũng chép tiếp (#358)
          if (to.tsource === 'whisper-pending') to.whisperQueue = queueEntry();
          if (!privCfg().persistAsked) askPersist(true); }
        catch (e) { fileLost = true; holdStopped(n.id, { blob, audio, title: n.title, slot }); toast(isDesktop() ? t('recording.saveFailDesktop') : t('recording.saveFailWeb'), 'error', 5000);
          // Bản desktop giữ file và tự lưu lại (held.ts). Tải về mở hộp Save của macOS trên cửa sổ chính, làm cửa sổ nổi ẩn báo "chưa lưu được"
          if (!isDesktop()) downloadBlob(`${slug(n.title)}-${n.date}.${audioExt(blob.type)}`, blob); }
      }
      // Mẩu nào chưa lưu được cũng nằm trong file cuối: từ đây chỉ còn trạng thái của file đó
      setPartsUnsaved(false);
      if (gone()) { discardHeld(n!.id); whenSaved(() => dropGoneAudio(n)); }
      savingDone(); await finish();
    };
    const done = () => saveStopped().finally(() => { savingDone(); if (media.stopping === stopping) media.stopping = null; settle(); });
    // Recorder đã tự dừng (micro bị rút, lỗi encoder) thì không còn sự kiện stop: lưu ngay các chunk đã có
    const end = () => { if (recorder.state === 'inactive') { recorder.onstop = null; done(); } else { recorder.onstop = done; recorder.stop(); } };
    // Chờ phát nốt: vẽ ngay, giao diện báo đang lưu. Không chờ thì thường lưu xong ngay, và chuyển động dừng ghi (strip-motion.ts) cần lần vẽ đầu là màn cuối: chỉ vẽ khi lưu lâu
    if (drained) { void drained.then(end); render(); } else { end(); setTimeout(() => { if (recSaving()) render(); }, SAVING_MS); }
  } else { stopSysAudio(media.sys); media.sys = null; if (mode === 'real') guardsOff(); else guardsPause(); finish(); }
}
