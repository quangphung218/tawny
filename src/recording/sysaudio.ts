import { bridge, type CuNotBridge, type SysAudioKind, type SysAudioPort, type SysAudioResult } from '../platform/bridge';
import workletUrl from './sysaudio-worklet.ts?worker&url';
import { SYSAUDIO_WORKLET, type SysAudioWorkletOptions } from './sysaudio-worklet';
import { onLocaleChange, t } from '../i18n';

/* =====================================================================
   Âm thanh của máy qua cunot-helper (bản desktop, electron/system-audio.ts): PCM qua MessagePort → AudioWorkletNode.
   ===================================================================== */
type SysAudioApi = NonNullable<CuNotBridge['sysAudio']>;
export interface SysAudioSession { api: SysAudioApi; port: SysAudioPort; sampleRate: number; node: AudioWorkletNode | null }

export type SysAudioFail = { ok: false; kind: SysAudioKind };
/** Cách mở quyền thu âm thanh hệ thống (TCC kTCCServiceAudioCapture), dùng ở toast lúc ghi và Cài đặt › Quyền của app */
/* `let` + onLocaleChange: nơi import đọc qua live binding của ES module nên luôn có chữ theo ngôn ngữ đang dùng */
export let SYSAUDIO_PERM_GUIDE = t('recording.sysPermGuide');
onLocaleChange(() => { SYSAUDIO_PERM_GUIDE = t('recording.sysPermGuide'); });

/** Helper không thu được thì có thử getDisplayMedia (loopback, electron/main.ts) như bản 0.1 không. Chỉ thiếu quyền thì không:
    quyền thu âm thanh hệ thống bị chặn thì loopback cũng không có tiếng (electron#52738), chỉ ghi micro và chỉ cách mở quyền. */
export function tryDisplayMedia(kind: SysAudioKind) { return kind !== 'permission'; }

/** Chạy helper. Không được thì trả lý do: missing khi không có cầu nối, kind của helper khi helper lỗi,
    error khi start ném lỗi hoặc port không tới trong `portWaitMs` sau khi start trả về. */
export async function startSysAudio(api: SysAudioApi | undefined = bridge()?.sysAudio, portWaitMs = 1000): Promise<SysAudioSession | SysAudioFail> {
  if (!api) return { ok: false, kind: 'missing' };
  let port: SysAudioPort | null = null; let wake: (() => void) | null = null;
  let res: SysAudioResult;
  try { res = await api.start(p => { port = p; wake?.(); }); } catch (e) { res = { ok: false, kind: 'error' }; }
  if (!res) return { ok: false, kind: 'error' };
  if ('kind' in res) return { ok: false, kind: res.kind || 'error' };
  // Port có thể tới ngay sau khi start trả về
  if (!port) await new Promise<void>(r => { wake = r; setTimeout(r, portWaitMs); });
  if (!port) { api.stop().catch(() => {}); return { ok: false, kind: 'error' }; }
  const p: SysAudioPort = port;
  return { api, port: p, sampleRate: res.sampleRate || p.sampleRate, node: null };
}

/** Tạo AudioWorkletNode phát âm thanh của máy trong `ctx`; `onEnded` khi helper chết giữa chừng (node tiếp tục phát im lặng). */
export async function sysAudioNode(ctx: AudioContext, s: SysAudioSession, onEnded: () => void) {
  await ctx.audioWorklet.addModule(workletUrl);
  const processorOptions: SysAudioWorkletOptions = { sourceRate: s.sampleRate, contextRate: ctx.sampleRate };
  const node = new AudioWorkletNode(ctx, SYSAUDIO_WORKLET, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1], processorOptions });
  s.node = node;
  s.port.onMessage(m => {
    if ('ended' in m) { onEnded(); return; }
    try { node.port.postMessage(m.pcm, [m.pcm]); } catch (e) { node.port.postMessage(m.pcm); }
  });
  return node;
}

/** Dừng helper, đóng port, tháo worklet. Gọi nhiều lần không sao. */
export function stopSysAudio(s: SysAudioSession | null) {
  if (!s) return;
  try { s.port.close(); } catch (e) { /* đã đóng */ }
  if (s.node) { try { s.node.port.postMessage('stop'); s.node.port.close(); s.node.disconnect(); } catch (e) { /* context đã đóng */ } s.node = null; }
  s.api.stop().catch(() => {});
}
