import { bridge, type CuNotBridge, type SysAudioPort } from '../platform/bridge';
import workletUrl from './sysaudio-worklet.ts?worker&url';
import { SYSAUDIO_WORKLET, type SysAudioWorkletOptions } from './sysaudio-worklet';

/* =====================================================================
   Âm thanh của máy qua cunot-helper (bản desktop, electron/system-audio.ts): PCM qua MessagePort → AudioWorkletNode.
   ===================================================================== */
type SysAudioApi = NonNullable<CuNotBridge['sysAudio']>;
export interface SysAudioSession { api: SysAudioApi; port: SysAudioPort; sampleRate: number; node: AudioWorkletNode | null }

/** Chạy helper. null khi không có cầu nối, helper lỗi, hoặc port không tới trong `portWaitMs` sau khi start trả về. */
export async function startSysAudio(api: SysAudioApi | undefined = bridge()?.sysAudio, portWaitMs = 1000): Promise<SysAudioSession | null> {
  if (!api) return null;
  let port: SysAudioPort | null = null; let wake: (() => void) | null = null;
  let res;
  try { res = await api.start(p => { port = p; wake?.(); }); } catch (e) { res = { ok: false, kind: 'error' }; }
  if (!res || !res.ok) return null;
  // Port có thể tới ngay sau khi start trả về
  if (!port) await new Promise<void>(r => { wake = r; setTimeout(r, portWaitMs); });
  if (!port) { api.stop().catch(() => {}); return null; }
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
