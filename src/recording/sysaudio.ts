import { bridge, type TawnyBridge, type SysAudioKind, type SysAudioPort, type SysAudioResult } from '../platform/bridge';
import workletUrl from './sysaudio-worklet.ts?worker&url';
import { SYSAUDIO_WORKLET, type SysAudioWorkletOptions } from './sysaudio-worklet';

/* =====================================================================
   Âm thanh của máy qua tawny-helper (bản desktop, electron/system-audio.ts): PCM qua MessagePort → AudioWorkletNode.
   ===================================================================== */
type SysAudioApi = NonNullable<TawnyBridge['sysAudio']>;
export interface SysAudioSession { api: SysAudioApi; port: SysAudioPort; sampleRate: number; node: AudioWorkletNode | null }

export type SysAudioFail = { ok: false; kind: SysAudioKind };
/** Helper không thu được thì có thử getDisplayMedia (loopback, electron/main.ts) như bản 0.1 không. Chỉ thiếu quyền thì không:
    quyền thu âm thanh hệ thống bị chặn thì loopback cũng không có tiếng (electron#52738), chỉ ghi micro và chỉ cách mở quyền. */
export function tryDisplayMedia(kind: SysAudioKind) { return kind !== 'permission'; }

/** Chạy helper. Không được thì trả lý do: missing khi không có cầu nối, kind của helper khi helper lỗi,
    error khi start ném lỗi hoặc port không tới trong `portWaitMs` sau khi start trả về. */
export async function startSysAudio(api: SysAudioApi | undefined = bridge()?.sysAudio, portWaitMs = 1000, ask = false): Promise<SysAudioSession | SysAudioFail> {
  if (!api) return { ok: false, kind: 'missing' };
  let port: SysAudioPort | null = null; let wake: (() => void) | null = null;
  let res: SysAudioResult;
  try { const onPort = (p: SysAudioPort) => { port = p; wake?.(); }; res = await (ask ? api.start(onPort, true) : api.start(onPort)); } catch (e) { res = { ok: false, kind: 'error' }; }
  if (!res) return { ok: false, kind: 'error' };
  if ('kind' in res) return { ok: false, kind: res.kind || 'error' };
  // Port có thể tới ngay sau khi start trả về
  if (!port) await new Promise<void>(r => { wake = r; setTimeout(r, portWaitMs); });
  if (!port) { api.stop().catch(() => {}); return { ok: false, kind: 'error' }; }
  const p: SysAudioPort = port;
  return { api, port: p, sampleRate: res.sampleRate || p.sampleRate, node: null };
}

/** Mở âm thanh của máy: tawny-helper trước, không được thì getDisplayMedia (loopback) trừ khi thiếu quyền. Bản web chỉ có getDisplayMedia.
    unsure: chưa biết macOS có cho phép không. Khi đó nodata là thiếu quyền: không thử getDisplayMedia (cần thêm quyền Ghi màn hình).
    miss: lý do không có tiếng (denied: người dùng không chọn hay hệ điều hành từ chối; silent: nguồn không có track âm thanh). */
export interface SystemSound { sys: SysAudioSession | null; disp: MediaStream | null; miss: '' | 'permission' | 'denied' | 'silent' }
export async function openSystemSound(sysApi: SysAudioApi | undefined, unsure = false): Promise<SystemSound> {
  let fail: SysAudioKind | '' = '';
  if (sysApi) { const r = await startSysAudio(sysApi); if ('kind' in r) fail = r.kind; else return { sys: r, disp: null, miss: '' }; }
  if (fail === 'permission' || (fail === 'nodata' && unsure)) return { sys: null, disp: null, miss: 'permission' };
  if ((fail && !tryDisplayMedia(fail)) || !navigator.mediaDevices.getDisplayMedia) return { sys: null, disp: null, miss: 'denied' };
  try {
    const disp = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    if (disp.getAudioTracks().length) return { sys: null, disp, miss: '' };
    disp.getTracks().forEach(tr => tr.stop());
    return { sys: null, disp: null, miss: 'silent' };
  } catch (e) { return { sys: null, disp: null, miss: 'denied' }; }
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
