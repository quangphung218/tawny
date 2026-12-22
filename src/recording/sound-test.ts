import { isDesktop, noSystemAudio } from '../config/platform';
import { $, esc, icon } from '../core/dom';
import { rec } from '../core/state';
import { toast } from '../core/toast';
import { t } from '../i18n';
import { bridge } from '../platform/bridge';
import { render, settingsHome } from '../router';
import { refreshPermUI } from '../screens/settings';
import { browserGuide, getMic, micErrKind, perm, stopStream } from './devices';
import { endAsk, refreshSysPerm, sysPermState } from './sys-perm';
import { openSystemSound, stopSysAudio, sysAudioNode, type SystemSound } from './sysaudio';

/* ---------- Ghi thử 10 giây trong Cài đặt › Ghi âm (#284) ----------
   Chỉ đo mức âm của từng kênh: không có MediaRecorder, không ghi file, nên không có âm thanh thử nào còn lại sau khi dừng.
   Dùng chung phiên helper của cửa sổ với bản ghi thật: recStart chờ micTestStop() xong rồi mới mở phiên của nó. */
export const TEST_MS = 10_000;
/** starting: đang xin micro và mở âm thanh của máy; stream: đang đo */
export const micTest: { starting: boolean; stream: any; ctx: any; raf: number; timer: number; sound: SystemSound | null } = { starting: false, stream: null, ctx: null, raf: 0, timer: 0, sound: null };
let run = 0;
let job: Promise<void> = Promise.resolve();

export const testOn = () => micTest.starting || !!micTest.stream;
const meter = (ch: 'mic' | 'sys') => `<span class="mic-meter" data-test-ch="${esc(ch)}" aria-hidden="true" data-keep><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>`;
export function soundTestHtml(): string {
  const on = testOn();
  // Bản web chỉ đo micro: âm thanh tab phải chọn tab mỗi lần
  const sys = isDesktop() ? `<span class="small">${t('recording.other.others')}</span>${meter('sys')}` : '';
  return `<span class="sound-test"><span class="sound-test-meters"><span class="small">${t('recording.other.you')}</span>${meter('mic')}${sys}</span><button class="btn btn-sm" data-action="mic-test" aria-pressed="${on ? 'true' : 'false'}">${icon(on ? 'stop' : 'mic', 'icon icon-sm')}${on ? t('settings.mic.stopTest') : t('settings.mic.testTitle')}</button></span>`;
}

export function micTestToggle(): Promise<void> {
  if (testOn()) return micTestStop();
  if (rec.active || rec.starting) { toast(t('recording.busyOther'), 'error'); return Promise.resolve(); }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.isSecureContext) { toast(isDesktop() ? t('settings.mic.unavailableDesktop') : t('settings.mic.unavailableWeb'), 'error', 4500); return Promise.resolve(); }
  micTest.starting = true; if (settingsHome()) render();
  job = start(++run).finally(() => { micTest.starting = false; if (settingsHome()) render(); });
  return job;
}
/** Dừng và nhả micro, helper. Gọi lúc đang mở dở thì chờ phần đang mở nhả xong. */
export function micTestStop(): Promise<void> {
  if (!testOn()) return job;
  run++;
  const asked = !!micTest.sound?.sys && sysPermState() !== 'on';
  release(micTest.stream, micTest.sound, micTest.ctx);
  cancelAnimationFrame(micTest.raf); clearTimeout(micTest.timer);
  Object.assign(micTest, { stream: null, ctx: null, raf: 0, timer: 0, sound: null });
  document.querySelectorAll<HTMLElement>('[data-test-ch] i').forEach(b => { b.style.transform = ''; });
  // Lần thử đầu làm macOS hiện hộp hỏi quyền: đọc lại quyền vừa trả lời
  if (asked) void refreshSysPerm(true);
  if (settingsHome()) render();
  return job;
}
function release(stream: any, sound: SystemSound | null, ctx: any) {
  stopStream(stream);
  if (sound) { stopStream(sound.disp); stopSysAudio(sound.sys); }
  if (ctx) ctx.close().catch(() => {});
}

async function start(id: number) {
  await endAsk();
  let stream: any;
  try { stream = await getMic(); perm.state = 'granted'; void refreshPermUI(); }
  catch (e) { toast(micErrKind(e) === 'busy' ? t('settings.mic.busy') : t('settings.mic.blocked', { guide: browserGuide() }), 'error', 6000); void refreshPermUI(); return; }
  let sound: SystemSound | null = null; let ctx: any = null;
  const gone = () => { if (id === run) return false; release(stream, sound, ctx); return true; };
  if (gone()) return;
  if (isDesktop() && !noSystemAudio()) sound = await openSystemSound(bridge()?.sysAudio, sysPermState() === 'prompt');
  if (gone()) return;
  const levels: Partial<Record<'mic' | 'sys', () => number>> = {};
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    try { ctx = sound?.sys ? new AC({ sampleRate: sound.sys.sampleRate }) : new AC(); } catch (e) { ctx = new AC(); }
    levels.mic = levelOf(ctx, ctx.createMediaStreamSource(stream));
    const node = sound?.sys ? await sysAudioNode(ctx, sound.sys, () => { delete levels.sys; }) : sound?.disp ? ctx.createMediaStreamSource(new MediaStream(sound.disp.getAudioTracks())) : null;
    if (node) levels.sys = levelOf(ctx, node);
  } catch (e) { /* kênh không đo được thì thanh của nó đứng yên */ }
  if (gone()) return;
  Object.assign(micTest, { stream, ctx, sound });
  const tick = () => {
    for (const ch of ['mic', 'sys'] as const) draw(ch, levels[ch]?.() || 0);
    micTest.raf = requestAnimationFrame(tick);
  };
  tick();
  micTest.timer = window.setTimeout(() => { void micTestStop(); }, TEST_MS);
}
function levelOf(ctx: AudioContext, src: AudioNode): () => number {
  const an = ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  return () => { an.getByteTimeDomainData(buf); let s = 0; for (const b of buf) { const v = (b - 128) / 128; s += v * v; } return Math.min(1, Math.sqrt(s / buf.length) * 4); };
}
function draw(ch: string, l: number) {
  const bars = $(`[data-test-ch="${CSS.escape(ch)}"]`)?.children || [];
  for (let i = 0; i < bars.length; i++) bars[i].style.transform = `scaleY(${Math.max(0.15, Math.min(1, l * (0.5 + (i % 4) * 0.18) + 0.1))})`;
}
