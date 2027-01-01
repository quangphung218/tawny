import { bridge, type TawnyBridge, type SysAudioKind, type SysAudioPort, type SysAudioResult } from '../platform/bridge';
import workletUrl from './sysaudio-worklet.ts?worker&url';
import { SYSAUDIO_WORKLET, type SysAudioCommand, type SysAudioNews, type SysAudioWorkletOptions } from './sysaudio-worklet';

/* =====================================================================
   Âm thanh của máy qua tawny-helper (bản desktop, electron/system-audio.ts): PCM qua MessagePort → AudioWorklet.
   Port được chuyển hẳn vào worklet: trang không đụng tới PCM, nên trang đứng (vẽ lại nặng, đọc file lớn) thì tiếng vẫn vào bản ghi.
   ===================================================================== */
type SysAudioApi = NonNullable<TawnyBridge['sysAudio']>;
export interface SysAudioSession { api: SysAudioApi; port: SysAudioPort; pcm: MessagePort; sampleRate: number; node: AudioWorkletNode | null;
  /** Worklet còn tiếng tới trễ chưa phát */
  late?: boolean; onDrained?: () => void;
  /** Đã dừng helper của phiên này */
  stopped?: boolean }

/** Port mang PCM mà preload vừa gửi sang, chờ startSysAudio lấy. Chỉ giữ cái mới nhất: mỗi cửa sổ có một phiên */
let arrived: { key: number; pcm: MessagePort } | null = null; let onArrive: (() => void) | null = null;
window.addEventListener('message', e => {
  const key = e.source === window && e.data ? e.data.tawnySysAudio : null; const pcm = e.ports[0];
  if (typeof key !== 'number' || !pcm) return;
  arrived?.pcm.close(); arrived = { key, pcm }; onArrive?.();
});
function takePcm(key: number): MessagePort | null { if (arrived?.key !== key) return null; const { pcm } = arrived; arrived = null; return pcm; }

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
  // Hai phần của phiên (onPort và port mang PCM) có thể tới ngay sau khi start trả về
  let pcm: MessagePort | null = null; const ready = () => !!port && !!(pcm ||= takePcm((port as SysAudioPort).key));
  if (!ready()) await new Promise<void>(r => { const timer = setTimeout(r, portWaitMs); wake = onArrive = () => { if (ready()) { clearTimeout(timer); r(); } }; });
  onArrive = null;
  if (!port || !pcm) { api.stop().catch(() => {}); return { ok: false, kind: 'error' }; }
  const p: SysAudioPort = port;
  return { api, port: p, pcm, sampleRate: res.sampleRate || p.sampleRate, node: null };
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
  node.port.postMessage({ pcm: s.pcm }, [s.pcm]);
  node.port.onmessage = (e: MessageEvent<SysAudioNews>) => { if ('late' in e.data) s.late = e.data.late; else s.onDrained?.(); };
  s.port.onEnded(onEnded);
  return node;
}

/** api.stop dừng helper hiện có của cửa sổ, nên mỗi phiên chỉ gọi một lần: lần sau có thể dừng nhầm helper của lần ghi thử vừa mở */
function stopHelper(s: SysAudioSession) { if (s.stopped) return; s.stopped = true; s.api.stop().catch(() => {}); }
const send = (s: SysAudioSession | null, what: SysAudioCommand['do']) => s?.node?.port.postMessage({ do: what, at: Date.now() } satisfies SysAudioCommand);
/** Bản ghi bắt đầu hay ghi tiếp: bỏ tiếng thu từ trước lúc bắt đầu, hay trong lúc tạm dừng; từ đây worklet giữ mọi mẫu */
export function sysAudioLive(s: SysAudioSession | null) { send(s, 'live'); }
/** Tạm dừng: worklet giữ tiếng thu trước lúc này mà chưa phát, tới khi ghi tiếp hay dừng */
export function sysAudioHold(s: SysAudioSession | null) { send(s, 'hold'); }
/** Chờ phát hết tối đa chừng này: hàng chờ dài nhất 5 giây, phát nhanh 5% */
export const DRAIN_MS = 6000;
/** Dừng ghi lúc đang trễ: dừng helper, phát nốt tiếng thu trước lúc này. Quá DRAIN_MS mà worklet không báo xong thì thôi chờ. */
export function sysAudioDrain(s: SysAudioSession): Promise<void> {
  stopHelper(s);
  return new Promise(resolve => { const timer = setTimeout(resolve, DRAIN_MS); s.onDrained = () => { clearTimeout(timer); resolve(); }; send(s, 'drain'); });
}

/** Dừng helper, đóng port, tháo worklet. Gọi nhiều lần không sao. */
export function stopSysAudio(s: SysAudioSession | null) {
  if (!s) return;
  s.port.close(); s.pcm.close();
  if (s.node) { try { s.node.port.postMessage('stop'); s.node.port.close(); s.node.disconnect(); } catch (e) { /* context đã đóng */ } s.node = null; }
  stopHelper(s);
}
